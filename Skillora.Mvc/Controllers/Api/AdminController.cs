using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Data;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Controllers.Api;

/// <summary>Read-only overview endpoints for the administrator dashboard.</summary>
[ApiController]
[Route("api/admin")]
[Authorize(Policy = "AdminOnly")]
public class AdminController(SkilloraDbContext db) : ControllerBase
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
}
