using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Data;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Controllers.Api;

[ApiController]
[Route("api/requests")]
[Authorize]
public class RequestsController(SkilloraDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int? userId, [FromQuery] string? status)
    {
        var query = db.ExchangeRequests.AsNoTracking()
            .Include(request => request.Sender)
            .Include(request => request.Receiver)
            .Include(request => request.OfferedSkill)
            .Include(request => request.RequestedSkill)
            .AsQueryable();

        // Students only ever see their own requests, whatever userId they pass.
        // Administrators see everything, optionally filtered by userId.
        if (!User.IsInRole(Roles.Admin))
            userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        if (userId.HasValue)
            query = query.Where(request => request.SenderId == userId || request.ReceiverId == userId);

        if (!string.IsNullOrWhiteSpace(status))
        {
            var normalizedStatus = NormalizeStatus(status);
            if (normalizedStatus is not null)
                query = query.Where(request => request.Status == normalizedStatus);
        }

        var requests = await query
            .OrderByDescending(request => request.UpdatedAt)
            .ThenByDescending(request => request.Id)
            .ToListAsync();

        return Ok(requests.Select(ToDto));
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateExchangeRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.ReceiverName) ||
            string.IsNullOrWhiteSpace(request.OfferedSkillName) ||
            string.IsNullOrWhiteSpace(request.RequestedSkillName))
            return BadRequest(new { message = "اسم المستلم والمهارتين مطلوبة" });

        if (User.IsInRole(Roles.Admin))
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "حساب الإدارة ما يرسل طلبات تبادل" });

        var senderId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var receiverName = request.ReceiverName.Trim().ToLower();
        var receiver = await db.Users.FirstOrDefaultAsync(user =>
            user.IsActive && user.Role == Roles.Student && user.Name.ToLower() == receiverName);
        if (receiver is null)
            return BadRequest(new { message = "المستخدم المستلم غير موجود" });
        if (receiver.Id == senderId)
            return BadRequest(new { message = "لا يمكنك إرسال طلب تبادل لنفسك" });

        var alreadyPending = await db.ExchangeRequests.AnyAsync(exchange =>
            exchange.Status == "Pending" &&
            ((exchange.SenderId == senderId && exchange.ReceiverId == receiver.Id) ||
             (exchange.SenderId == receiver.Id && exchange.ReceiverId == senderId)));
        if (alreadyPending)
            return Conflict(new { message = "عندك طلب معلّق مع هذا الطالب بالفعل" });

        var offered = await GetOrCreateSkill(request.OfferedSkillName, "عام");
        var requested = await GetOrCreateSkill(request.RequestedSkillName, "عام");
        if (!offered.IsActive || !requested.IsActive)
            return BadRequest(new { message = "إحدى المهارتين موقوفة من الإدارة" });
        var exchange = new ExchangeRequest
        {
            SenderId = senderId,
            ReceiverId = receiver.Id,
            OfferedSkillId = offered.Id,
            RequestedSkillId = requested.Id,
            Status = "Pending"
        };
                db.ExchangeRequests.Add(exchange);
        await db.SaveChangesAsync();
        var senderName = (await db.Users.AsNoTracking().Where(u => u.Id == senderId).Select(u => u.Name).FirstOrDefaultAsync()) ?? "مستخدم";
        db.ActivityLogs.Add(new ActivityLog
        {
            UserId = senderId,
            Action = "RequestCreated",
            Details = $"تم إرسال طلب تبادل إلى {receiver.Name}"
        });
        db.Notifications.Add(new Notification
        {
            UserId = receiver.Id,
            Type = "request",
            Message = $"وصلك طلب تبادل جديد من {senderName}",
            Link = "#/requests",
            CreatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        var created = await db.ExchangeRequests.AsNoTracking()
            .Include(item => item.Sender)
            .Include(item => item.Receiver)
            .Include(item => item.OfferedSkill)
            .Include(item => item.RequestedSkill)
            .FirstAsync(item => item.Id == exchange.Id);
        return Created($"/api/requests/{exchange.Id}", ToDto(created));
    }

    private async Task<Skill> GetOrCreateSkill(string skillName, string category)
    {
        var normalized = skillName.Trim();
        var skill = await db.Skills.FirstOrDefaultAsync(candidate =>
            candidate.SkillName.ToLower() == normalized.ToLower());
        if (skill is not null) return skill;
        skill = new Skill { SkillName = normalized, Category = category };
        db.Skills.Add(skill);
        await db.SaveChangesAsync();
        return skill;
    }

    [HttpPatch("{id:int}/{status}")]
    public async Task<IActionResult> UpdateStatus(int id, string status)
    {
        var request = await db.ExchangeRequests
            .Include(item => item.Sender)
            .Include(item => item.Receiver)
            .Include(item => item.OfferedSkill)
            .Include(item => item.RequestedSkill)
            .FirstOrDefaultAsync(item => item.Id == id);
        if (request is null) return NotFound(new { message = "الطلب غير موجود" });

        var currentUserId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var isSender = request.SenderId == currentUserId;
        var isReceiver = request.ReceiverId == currentUserId;
        var normalized = status.ToLowerInvariant();
        if (!isSender && !isReceiver)
        {
            // Administrators may only moderate: cancel an open request they are not part of.
            if (User.IsInRole(Roles.Admin) && normalized == "cancel")
                return await AdminCancelAsync(request, currentUserId);
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "ما عندك صلاحية على هذا الطلب" });
        }

        var allowed = normalized switch
        {
            "accept" => "Accepted",
            "reject" => "Rejected",
            "cancel" => "Cancelled",
            "complete" => "Completed",
            _ => null
        };
        if (allowed is null) return BadRequest(new { message = "حالة طلب غير صالحة" });

        var permitted = normalized switch
        {
            "accept" or "reject" => isReceiver && request.Status == "Pending",
            "cancel" => request.Status is "Pending" or "Accepted",
            "complete" => request.Status == "Accepted",
            _ => false
        };
        if (!permitted)
            return BadRequest(new { message = "لا يمكنك تنفيذ هذا الإجراء على الطلب في حالته الحالية" });

        request.Status = allowed;
        request.UpdatedAt = DateTime.UtcNow;
        var actorName = (await db.Users.AsNoTracking().Where(u => u.Id == currentUserId).Select(u => u.Name).FirstOrDefaultAsync()) ?? "مستخدم";
        var recipientId = request.SenderId == currentUserId ? request.ReceiverId : request.SenderId;
        var (notifType, notifMsg, notifLink) = allowed switch
        {
            "Accepted" => ("request_accepted", $"قبل {actorName} طلب التبادل", "#/exchanges"),
            "Rejected" => ("request_rejected", $"اعتذر {actorName} عن طلب التبادل", "#/requests"),
            "Cancelled" => ("request_cancelled", $"ألغى {actorName} طلب التبادل", "#/requests"),
            "Completed" => ("exchange_completed", $"تم إكمال التبادل مع {actorName}", "#/exchanges"),
            _ => ("request", "تم تحديث حالة الطلب", "#/requests")
        };
        db.ActivityLogs.Add(new ActivityLog
        {
            UserId = currentUserId,
            Action = "RequestStatusChanged",
            Details = $"تم تغيير حالة الطلب #{request.Id} إلى {allowed}"
        });
        db.Notifications.Add(new Notification
        {
            UserId = recipientId,
            Type = notifType,
            Message = notifMsg,
            Link = notifLink,
            CreatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();
        return Ok(ToDto(request));
    }

    private async Task<IActionResult> AdminCancelAsync(ExchangeRequest request, int adminId)
    {
        if (request.Status is not ("Pending" or "Accepted"))
            return BadRequest(new { message = "لا يمكنك تنفيذ هذا الإجراء على الطلب في حالته الحالية" });

        request.Status = "Cancelled";
        request.UpdatedAt = DateTime.UtcNow;
        db.ActivityLogs.Add(new ActivityLog
        {
            UserId = adminId,
            Action = "RequestCancelledByAdmin",
            Details = $"ألغت الإدارة الطلب #{request.Id}"
        });
        foreach (var participantId in new[] { request.SenderId, request.ReceiverId })
        {
            db.Notifications.Add(new Notification
            {
                UserId = participantId,
                Type = "request_cancelled",
                Message = "ألغت إدارة المنصة طلب التبادل",
                Link = "#/requests",
                CreatedAt = DateTime.UtcNow
            });
        }
        await db.SaveChangesAsync();
        return Ok(ToDto(request));
    }

    private static string? NormalizeStatus(string status) => status.Trim().ToLowerInvariant() switch
    {
        "pending" => "Pending",
        "accepted" => "Accepted",
        "rejected" => "Rejected",
        "cancelled" => "Cancelled",
        "completed" => "Completed",
        _ => null
    };

    private static DateTime AsUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };

    private static ExchangeRequestDto ToDto(ExchangeRequest request) => new(
        request.Id,
        request.Status,
        AsUtc(request.CreatedAt),
        AsUtc(request.UpdatedAt),
        request.SenderId,
        request.Sender?.Name ?? "طالب",
        request.ReceiverId,
        request.Receiver?.Name ?? "طالب",
        request.OfferedSkillId,
        request.OfferedSkill?.SkillName ?? "—",
        request.RequestedSkillId,
        request.RequestedSkill?.SkillName ?? "—");

    public record CreateExchangeRequest(string ReceiverName, string OfferedSkillName, string RequestedSkillName);
}

public record ExchangeRequestDto(
    int Id,
    string Status,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    int SenderId,
    string SenderName,
    int ReceiverId,
    string ReceiverName,
    int OfferedSkillId,
    string OfferedSkill,
    int RequestedSkillId,
    string RequestedSkill);
