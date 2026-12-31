using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Data;

namespace Skillora.Mvc.Controllers.Api;

[ApiController]
[Route("api/notifications")]
public class NotificationsController(SkilloraDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List()
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();

        var items = await db.Notifications.AsNoTracking()
            .Where(n => n.UserId == userId.Value)
            .OrderByDescending(n => n.CreatedAt).ThenByDescending(n => n.Id)
            .Take(30)
            .Select(n => new { n.Id, n.Type, n.Message, n.Link, n.IsRead, n.CreatedAt })
            .ToListAsync();

        var unread = await db.Notifications.CountAsync(n => n.UserId == userId.Value && !n.IsRead);
        return Ok(new { unread, items });
    }

    [HttpPatch("{id:int}/read")]
    public async Task<IActionResult> MarkRead(int id)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        var n = await db.Notifications.FirstOrDefaultAsync(x => x.Id == id && x.UserId == userId.Value);
        if (n is null) return NotFound();
        n.IsRead = true;
        await db.SaveChangesAsync();
        return Ok(new { ok = true });
    }

    [HttpPost("read-all")]
    public async Task<IActionResult> ReadAll()
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        var unread = await db.Notifications.Where(n => n.UserId == userId.Value && !n.IsRead).ToListAsync();
        foreach (var n in unread) n.IsRead = true;
        await db.SaveChangesAsync();
        return Ok(new { ok = true });
    }

    private int? CurrentUserId()
    {
        var claim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(claim, out var id) ? id : null;
    }
}
