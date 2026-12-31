using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Data;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Controllers.Api;

[ApiController]
[Route("api/reviews")]
[Authorize]
public class ReviewsController(SkilloraDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int? userId, [FromQuery] int? requestId, [FromQuery] int? reviewerId)
    {
        var query = db.Reviews.AsNoTracking().AsQueryable();

        if (userId.HasValue)
            query = query.Where(review => review.ReviewedUserId == userId);
        if (requestId.HasValue)
            query = query.Where(review => review.RequestId == requestId);
        if (reviewerId.HasValue)
            query = query.Where(review => review.ReviewerId == reviewerId);

        var reviews = await query
            .OrderByDescending(review => review.CreatedAt)
            .ToListAsync();

        var reviewerIds = reviews.Select(review => review.ReviewerId).Distinct().ToList();
        var reviewerNames = await db.Users.AsNoTracking()
            .Where(user => reviewerIds.Contains(user.Id))
            .ToDictionaryAsync(user => user.Id, user => user.Name);

        return Ok(reviews.Select(review => new ReviewDto(
            review.Id,
            review.RequestId,
            review.ReviewerId,
            reviewerNames.GetValueOrDefault(review.ReviewerId, "طالب"),
            review.ReviewedUserId,
            review.Rating,
            review.Comment,
            AsUtc(review.CreatedAt))));
    }

    private static DateTime AsUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateReviewRequest request)
    {
        if (request.Rating is < 1 or > 5)
            return BadRequest(new { message = "التقييم يجب أن يكون من 1 إلى 5" });

        var reviewerId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var exchange = await db.ExchangeRequests.AsNoTracking()
            .FirstOrDefaultAsync(item => item.Id == request.RequestId);
        if (exchange is null)
            return NotFound(new { message = "طلب التبادل غير موجود" });
        if (exchange.Status != "Completed")
            return BadRequest(new { message = "التقييم متاح بعد إكمال التبادل فقط" });

        var isParticipant = exchange.SenderId == reviewerId || exchange.ReceiverId == reviewerId;
        if (!isParticipant)
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "ما عندك صلاحية تقييم هذا التبادل" });

        var otherUserId = exchange.SenderId == reviewerId ? exchange.ReceiverId : exchange.SenderId;
        if (request.ReviewedUserId != otherUserId)
            return BadRequest(new { message = "التقييم يكون لطرف التبادل الآخر" });

        var alreadyReviewed = await db.Reviews.AnyAsync(review =>
            review.RequestId == exchange.Id && review.ReviewerId == reviewerId);
        if (alreadyReviewed)
            return Conflict(new { message = "قيّمت هذا التبادل من قبل" });

        var comment = string.IsNullOrWhiteSpace(request.Comment)
            ? null
            : request.Comment.Trim()[..Math.Min(500, request.Comment.Trim().Length)];

        var review = new Review
        {
            RequestId = exchange.Id,
            ReviewerId = reviewerId,
            ReviewedUserId = otherUserId,
            Rating = request.Rating,
            Comment = comment
        };
        db.Reviews.Add(review);
        await db.SaveChangesAsync();
        return Ok(new { message = "تم حفظ التقييم", review.Id });
    }
}

public record ReviewDto(
    int Id,
    int RequestId,
    int ReviewerId,
    string ReviewerName,
    int ReviewedUserId,
    int Rating,
    string? Comment,
    DateTime CreatedAt);

public record CreateReviewRequest(int RequestId, int ReviewedUserId, int Rating, string? Comment);
