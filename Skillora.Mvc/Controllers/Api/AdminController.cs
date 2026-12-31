using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Data;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Controllers.Api;

/// <summary>Management endpoints for the administrator dashboard.</summary>
[ApiController]
[Route("api/admin")]
[Authorize(Policy = "AdminOnly")]
public class AdminController(SkilloraDbContext db, IConfiguration configuration) : ControllerBase
{
    [HttpGet("stats")]
    public async Task<IActionResult> Stats()
    {
        var requestsByStatus = await db.ExchangeRequests.AsNoTracking()
            .GroupBy(request => request.Status)
            .Select(group => new { Status = group.Key, Count = group.Count() })
            .ToDictionaryAsync(item => item.Status, item => item.Count);

        return Ok(new
        {
            Owner = IsOwner,
            Users = await db.Users.CountAsync(),
            Students = await db.Users.CountAsync(user => user.Role == Roles.Student),
            ActiveStudents = await db.Users.CountAsync(user => user.Role == Roles.Student && user.IsActive),
            Skills = await db.Skills.CountAsync(),
            ActiveSkills = await db.Skills.CountAsync(skill => skill.IsActive),
            Reviews = await db.Reviews.CountAsync(),
            Requests = requestsByStatus
        });
    }

    [HttpGet("activity")]
    public async Task<IActionResult> Activity([FromQuery] int take = 30)
    {
        take = Math.Clamp(take, 1, 100);
        var logs = await db.ActivityLogs.AsNoTracking()
            .OrderByDescending(log => log.CreatedAt)
            .ThenByDescending(log => log.Id)
            .Take(take)
            .Select(log => new
            {
                log.Id,
                log.Action,
                log.Details,
                log.CreatedAt,
                UserName = db.Users.Where(user => user.Id == log.UserId).Select(user => user.Name).FirstOrDefault()
            })
            .ToListAsync();
        return Ok(logs.Select(log => new
        {
            log.Id, log.Action, log.Details, log.UserName,
            CreatedAt = DateTime.SpecifyKind(log.CreatedAt, DateTimeKind.Utc)
        }));
    }

    private int Actor => int.Parse(User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)!.Value);
    private bool IsOwner => !string.IsNullOrWhiteSpace(configuration["Admin:OwnerEmail"]) &&
        string.Equals(User.FindFirst(System.Security.Claims.ClaimTypes.Email)?.Value,
            configuration["Admin:OwnerEmail"]?.Trim(), StringComparison.OrdinalIgnoreCase);

    private async Task<IActionResult> Save(string action, string details)
    {
        db.ActivityLogs.Add(new ActivityLog { UserId = Actor, Action = action, Details = details });
        await db.SaveChangesAsync();
        return Ok(new { success = true });
    }

    public record Edit(string Name, string? Extra);
    [HttpPatch("users/{id:int}")]
    public async Task<IActionResult> EditStudent(int id, Edit input)
    {
        var user = await db.Users.FindAsync(id);
        if (user is null) return NotFound();
        if (user.Role != Roles.Student) return Forbid();
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 80 || input.Extra?.Length > 120)
            return BadRequest(new { message = "تحقق من الاسم والجامعة." });
        user.Name = input.Name.Trim();
        user.University = input.Extra?.Trim();
        return await Save("ProfileEdited", $"تعديل بيانات الطالب #{id}");
    }

    public record Access(bool Admin);
    [HttpPatch("users/{id:int}/access")]
    public async Task<IActionResult> SetAccess(int id, Access input)
    {
        if (!IsOwner || Actor == id) return Forbid();
        var user = await db.Users.FindAsync(id);
        if (user is null) return NotFound();
        if (input.Admin && (!user.IsActive || !await db.ActivityLogs.AnyAsync(a => a.UserId == id && a.Action == "GoogleLogin")))
            return BadRequest(new { message = "يلزم حساب نشط سبق له الدخول عبر Google." });
        user.Role = input.Admin ? Roles.Admin : Roles.Student;
        return await Save("RoleChanged", $"تغيير صلاحيات الحساب #{id} إلى {(input.Admin ? "مشرف" : "طالب")}");
    }

    [HttpPatch("skills/{id:int}")]
    public async Task<IActionResult> EditSkill(int id, Edit input)
    {
        var skill = await db.Skills.FindAsync(id);
        if (skill is null) return NotFound();
        var name = input.Name?.Trim() ?? "";
        var category = input.Extra?.Trim() ?? "";
        if (name.Length is < 2 or > 100 || category.Length is < 2 or > 50)
            return BadRequest(new { message = "أدخل اسم المهارة والتصنيف بحرفين على الأقل." });
        if (await db.Skills.AnyAsync(s => s.Id != id && s.SkillName.ToLower() == name.ToLower()))
            return Conflict(new { message = "اسم المهارة مستخدم." });
        skill.SkillName = name;
        skill.Category = category;
        return await Save("SkillEdited", $"تعديل المهارة #{id} إلى {name}");
    }

    [HttpDelete("skills/{id:int}")]
    public async Task<IActionResult> DeleteSkill(int id)
    {
        var skill = await db.Skills.FindAsync(id);
        if (skill is null) return NotFound();
        if (await db.UserSkills.AnyAsync(s => s.SkillId == id) ||
            await db.ExchangeRequests.AnyAsync(r => r.OfferedSkillId == id || r.RequestedSkillId == id))
            return Conflict(new { message = "المهارة مرتبطة بحساب أو طلب. يمكنك إيقافها لحفظ السجل." });
        db.Skills.Remove(skill);
        return await Save("SkillDeleted", $"حذف المهارة {skill.SkillName}");
    }

    [HttpGet("reviews")]
    public async Task<IActionResult> Reviews() => Ok(await db.Reviews.AsNoTracking()
        .OrderByDescending(r => r.Id).Select(r => new {
            r.Id, r.RequestId, r.Rating, r.Comment,
            Author = db.Users.Where(u => u.Id == r.ReviewerId).Select(u => u.Name).FirstOrDefault(),
            Recipient = db.Users.Where(u => u.Id == r.ReviewedUserId).Select(u => u.Name).FirstOrDefault()
        }).ToListAsync());

    [HttpDelete("reviews/{id:int}/comment")]
    public async Task<IActionResult> RemoveComment(int id)
    {
        var review = await db.Reviews.FindAsync(id);
        if (review is null) return NotFound();
        review.Comment = null;
        return await Save("CommentRemoved", $"إزالة تعليق التقييم #{id} للطلب #{review.RequestId}");
    }
}
