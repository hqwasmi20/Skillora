using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Data;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Controllers.Api;

[ApiController]
[Route("api/skills")]
public class SkillsController(SkilloraDbContext db) : ControllerBase
{
    // Public catalogue: active skills only. Administrators may pass includeInactive=true.
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] string? category, [FromQuery] string? search, [FromQuery] bool includeInactive = false)
    {
        var query = db.Skills.AsNoTracking();
        if (!(includeInactive && User.IsInRole(Roles.Admin)))
            query = query.Where(skill => skill.IsActive);
        if (!string.IsNullOrWhiteSpace(category))
            query = query.Where(skill => skill.Category == category);
        if (!string.IsNullOrWhiteSpace(search))
            query = query.Where(skill => skill.SkillName.Contains(search));
        return Ok(await query.OrderBy(skill => skill.Category).ThenBy(skill => skill.SkillName).ToListAsync());
    }

    [Authorize(Policy = "AdminOnly")]
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateSkillRequest request)
    {
        var name = request.SkillName?.Trim() ?? string.Empty;
        var category = request.Category?.Trim() ?? string.Empty;
        if (name.Length is < 2 or > 100)
            return BadRequest(new { message = "اسم المهارة مطلوب (2 إلى 100 حرف)" });
        if (category.Length is < 2 or > 50)
            return BadRequest(new { message = "التصنيف مطلوب (2 إلى 50 حرف)" });

        var lowered = name.ToLower();
        if (await db.Skills.AnyAsync(skill => skill.SkillName.ToLower() == lowered))
            return Conflict(new { message = "المهارة موجودة مسبقاً" });

        var skill = new Skill { SkillName = name, Category = category, IsActive = true };
        db.Skills.Add(skill);
        db.ActivityLogs.Add(new ActivityLog
        {
            UserId = CurrentUserId(),
            Action = "SkillCreated",
            Details = $"إضافة مهارة {name} ({category})"
        });
        await db.SaveChangesAsync();
        return Created($"/api/skills/{skill.Id}", skill);
    }

    // Skills are deactivated rather than deleted because user skills and requests reference them.
    [Authorize(Policy = "AdminOnly")]
    [HttpPatch("{id:int}/status")]
    public async Task<IActionResult> SetStatus(int id, [FromBody] StatusRequest request)
    {
        var skill = await db.Skills.FindAsync(id);
        if (skill is null) return NotFound(new { message = "المهارة غير موجودة" });
        skill.IsActive = request.IsActive;
        db.ActivityLogs.Add(new ActivityLog
        {
            UserId = CurrentUserId(),
            Action = request.IsActive ? "SkillActivated" : "SkillDeactivated",
            Details = $"{(request.IsActive ? "تفعيل" : "إيقاف")} المهارة {skill.SkillName}"
        });
        await db.SaveChangesAsync();
        return Ok(skill);
    }

    private int? CurrentUserId() =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}

public record CreateSkillRequest(string? SkillName, string? Category);
