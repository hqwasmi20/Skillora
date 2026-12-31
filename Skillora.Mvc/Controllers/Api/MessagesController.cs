using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Data;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Controllers.Api;

[ApiController]
[Route("api/messages")]
public class MessagesController(SkilloraDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] int requestId)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();

        var request = await db.ExchangeRequests.AsNoTracking().FirstOrDefaultAsync(r => r.Id == requestId);
        if (request is null) return NotFound(new { message = "الطلب غير موجود" });
        if (request.SenderId != userId && request.ReceiverId != userId)
            return Forbid();

        var messages = await db.Messages.AsNoTracking()
            .Where(m => m.RequestId == requestId)
            .OrderBy(m => m.CreatedAt).ThenBy(m => m.Id)
            .Select(m => new
            {
                m.Id,
                m.RequestId,
                m.SenderId,
                SenderName = m.Sender != null ? m.Sender.Name : "",
                m.Text,
                m.CreatedAt
            })
            .ToListAsync();

        return Ok(messages);
    }

    [HttpPost]
    public async Task<IActionResult> Send([FromBody] SendMessageRequest body)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        if (string.IsNullOrWhiteSpace(body.Text))
            return BadRequest(new { message = "اكتب رسالة" });

        var request = await db.ExchangeRequests
            .Include(r => r.Sender)
            .Include(r => r.Receiver)
            .FirstOrDefaultAsync(r => r.Id == body.RequestId);
        if (request is null) return NotFound(new { message = "الطلب غير موجود" });
        if (request.SenderId != userId && request.ReceiverId != userId)
            return Forbid();

        var sender = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId.Value);
        var text = body.Text.Trim();
        if (text.Length > 1000) text = text[..1000];

        var message = new Message
        {
            RequestId = request.Id,
            SenderId = userId.Value,
            Text = text,
            CreatedAt = DateTime.UtcNow
        };
        db.Messages.Add(message);

        var recipientId = request.SenderId == userId.Value ? request.ReceiverId : request.SenderId;
        var senderName = sender?.Name ?? "مستخدم";
        db.Notifications.Add(new Notification
        {
            UserId = recipientId,
            Type = "message",
            Message = $"رسالة جديدة من {senderName}",
            Link = "#/exchanges",
            CreatedAt = DateTime.UtcNow
        });

        await db.SaveChangesAsync();

        return Ok(new
        {
            message.Id,
            message.RequestId,
            message.SenderId,
            SenderName = senderName,
            message.Text,
            message.CreatedAt
        });
    }

    private int? CurrentUserId()
    {
        var claim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(claim, out var id) ? id : null;
    }
}

public record SendMessageRequest(int RequestId, string Text);
