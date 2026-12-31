using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Data;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Controllers.Api;

[ApiController]
[Route("api/users")]
public class UsersController(SkilloraDbContext db) : ControllerBase
{
    [Authorize]
    [HttpGet]
    public async Task<IActionResult> GetAll()
    {
        var users = await db.Users.AsNoTracking()
            .Where(user => user.IsActive && user.Role == Roles.Student)
            .OrderBy(user => user.Id)
            .ToListAsync();
        if (users.Count == 0) return Ok(Array.Empty<DirectoryUserDto>());

        var userIds = users.Select(user => user.Id).ToList();

        var userSkills = await db.UserSkills.AsNoTracking()
            .Where(userSkill => userIds.Contains(userSkill.UserId))
            .Include(userSkill => userSkill.Skill)
            .OrderBy(userSkill => userSkill.Id)
            .ToListAsync();
        var skillsByUser = userSkills
            .Where(userSkill => userSkill.Skill is not null)
            .GroupBy(userSkill => userSkill.UserId)
            .ToDictionary(
                group => group.Key,
                group => group.Select(userSkill => new DirectorySkillDto(
                    userSkill.Id,
                    userSkill.SkillType,
                    userSkill.Skill!.SkillName,
                    userSkill.Skill.Category)).ToList());

        var ratings = await db.Reviews.AsNoTracking()
            .GroupBy(review => review.ReviewedUserId)
            .Select(group => new
            {
                UserId = group.Key,
                Average = group.Average(review => (double)review.Rating),
                Count = group.Count()
            })
            .ToDictionaryAsync(item => item.UserId);

        var completedExchanges = await db.ExchangeRequests.AsNoTracking()
            .Where(request => request.Status == "Completed")
            .Select(request => new { request.SenderId, request.ReceiverId })
            .ToListAsync();
        var completedByUser = new Dictionary<int, int>();
        foreach (var exchange in completedExchanges)
        {
            completedByUser[exchange.SenderId] = completedByUser.GetValueOrDefault(exchange.SenderId) + 1;
            completedByUser[exchange.ReceiverId] = completedByUser.GetValueOrDefault(exchange.ReceiverId) + 1;
        }

        var result = users.Select(user =>
        {
            ratings.TryGetValue(user.Id, out var rating);
            return new DirectoryUserDto(
                user.Id,
                user.Name,
                user.Role,
                user.Bio,
                user.University,
                user.ProfileImage,
                AsUtc(user.CreatedAt),
                skillsByUser.GetValueOrDefault(user.Id, new List<DirectorySkillDto>()),
                rating is null ? null : Math.Round(rating.Average, 1),
                rating?.Count ?? 0,
                completedByUser.GetValueOrDefault(user.Id));
        });

        return Ok(result);
    }

    [HttpPost]
    public async Task<IActionResult> Register([FromBody] RegisterRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Name) ||
            string.IsNullOrWhiteSpace(request.Email) ||
            string.IsNullOrWhiteSpace(request.Password) ||
            request.Password.Length < 6)
            return BadRequest(new { message = "الاسم والبريد وكلمة مرور من 6 أحرف على الأقل مطلوبة" });

        var normalizedEmail = request.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(user => user.Email == normalizedEmail))
            return Conflict(new { message = "البريد الإلكتروني مسجل مسبقاً" });

        var user = new User
        {
            Name = request.Name.Trim(),
            Email = normalizedEmail,
            // Self-registration always creates a student; roles are never taken from the request body.
            Role = Roles.Student,
            University = request.University
        };
        user.PasswordHash = new PasswordHasher<User>().HashPassword(user, request.Password);
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return Created($"/api/users/{user.Id}", new { user.Id, user.Name, user.Email, user.Role, user.University });
    }

    [Authorize]
    [HttpPatch("me")]
    public async Task<IActionResult> UpdateMe([FromBody] UpdateProfileRequest request)
    {
        var idClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(idClaim, out var userId)) return Unauthorized();

        var user = await db.Users.FirstOrDefaultAsync(candidate => candidate.Id == userId && candidate.IsActive);
        if (user is null) return Unauthorized();

        if (request.Name is not null)
        {
            var name = request.Name.Trim();
            if (name.Length < 2) return BadRequest(new { message = "الاسم قصير جداً" });
            if (name.Length > 80) return BadRequest(new { message = "الاسم طويل جداً" });
            user.Name = name;
        }
        if (request.University is not null)
        {
            var university = request.University.Trim();
            user.University = university.Length == 0 ? null : university[..Math.Min(120, university.Length)];
        }
        if (request.Bio is not null)
        {
            var bio = request.Bio.Trim();
            user.Bio = bio.Length == 0 ? null : bio[..Math.Min(500, bio.Length)];
        }

        await db.SaveChangesAsync();
        return Ok(new { user.Id, user.Name, user.Email, user.Role, user.University, user.Bio });
    }

    // Administrator view: every account, including inactive ones and their e-mail addresses.
    [Authorize(Policy = "AdminOnly")]
    [HttpGet("admin")]
    public async Task<IActionResult> GetAllForAdmin()
    {
        var users = await db.Users.AsNoTracking()
            .OrderBy(user => user.Id)
            .Select(user => new
            {
                user.Id,
                user.Name,
                user.Email,
                user.Role,
                user.University,
                user.IsActive,
                user.CreatedAt,
                SentRequests = db.ExchangeRequests.Count(request => request.SenderId == user.Id),
                ReceivedRequests = db.ExchangeRequests.Count(request => request.ReceiverId == user.Id)
            })
            .ToListAsync();
        return Ok(users.Select(user => new
        {
            user.Id, user.Name, user.Email, user.Role, user.University, user.IsActive,
            CreatedAt = AsUtc(user.CreatedAt), user.SentRequests, user.ReceivedRequests
        }));
    }

    // Accounts are deactivated, never deleted, so their requests and reviews stay intact.
    [Authorize(Policy = "AdminOnly")]
    [HttpPatch("{id:int}/status")]
    public async Task<IActionResult> SetStatus(int id, [FromBody] StatusRequest request)
    {
        var user = await db.Users.FindAsync(id);
        if (user is null) return NotFound(new { message = "المستخدم غير موجود" });

        var adminId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        if (user.Role == Roles.Admin && !request.IsActive)
            return BadRequest(new { message = "أزل صلاحية الإدارة أولًا." });
        if (user.Id == adminId && !request.IsActive)
            return BadRequest(new { message = "لا يمكنك تعطيل حسابك" });

        user.IsActive = request.IsActive;
        db.ActivityLogs.Add(new ActivityLog
        {
            UserId = adminId,
            Action = request.IsActive ? "UserActivated" : "UserDeactivated",
            Details = $"{(request.IsActive ? "تفعيل" : "تعطيل")} حساب المستخدم #{user.Id}"
        });
        await db.SaveChangesAsync();
        return Ok(new { user.Id, user.Name, user.IsActive });
    }

    private static DateTime AsUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };
}

public record DirectorySkillDto(int Id, string SkillType, string SkillName, string Category);

public record DirectoryUserDto(
    int Id,
    string Name,
    string Role,
    string? Bio,
    string? University,
    string? ProfileImage,
    DateTime CreatedAt,
    IReadOnlyList<DirectorySkillDto> Skills,
    double? AverageRating,
    int ReviewCount,
    int CompletedExchanges);

public record UpdateProfileRequest(string? Name, string? University, string? Bio);

public record RegisterRequest(string Name, string Email, string Password, string? University);

public record StatusRequest(bool IsActive);
