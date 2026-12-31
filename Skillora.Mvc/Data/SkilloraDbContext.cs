using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Data;

public class SkilloraDbContext(DbContextOptions<SkilloraDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Skill> Skills => Set<Skill>();
    public DbSet<UserSkill> UserSkills => Set<UserSkill>();
    public DbSet<ExchangeRequest> ExchangeRequests => Set<ExchangeRequest>();
    public DbSet<Review> Reviews => Set<Review>();
    public DbSet<ActivityLog> ActivityLogs => Set<ActivityLog>();
    public DbSet<Message> Messages => Set<Message>();
    public DbSet<Notification> Notifications => Set<Notification>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>().HasIndex(user => user.Email).IsUnique();
        modelBuilder.Entity<Skill>().HasIndex(skill => skill.SkillName).IsUnique();
        modelBuilder.Entity<UserSkill>().HasIndex(userSkill => new { userSkill.UserId, userSkill.SkillId, userSkill.SkillType }).IsUnique();

        modelBuilder.Entity<ExchangeRequest>()
            .HasOne(request => request.Sender)
            .WithMany()
            .HasForeignKey(request => request.SenderId)
            .OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<ExchangeRequest>()
            .HasOne(request => request.Receiver)
            .WithMany()
            .HasForeignKey(request => request.ReceiverId)
            .OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<ExchangeRequest>()
            .HasOne(request => request.OfferedSkill)
            .WithMany()
            .HasForeignKey(request => request.OfferedSkillId)
            .OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<ExchangeRequest>()
            .HasOne(request => request.RequestedSkill)
            .WithMany()
            .HasForeignKey(request => request.RequestedSkillId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<Message>()
            .HasOne(message => message.Request)
            .WithMany()
            .HasForeignKey(message => message.RequestId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<Message>()
            .HasOne(message => message.Sender)
            .WithMany()
            .HasForeignKey(message => message.SenderId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<Notification>()
            .HasOne(notification => notification.User)
            .WithMany()
            .HasForeignKey(notification => notification.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        var ratingColumn = Database.IsNpgsql() ? "\"Rating\"" : "[Rating]";
        var statusColumn = Database.IsNpgsql() ? "\"Status\"" : "[Status]";
        modelBuilder.Entity<Review>().ToTable(table => table.HasCheckConstraint("CK_Reviews_Rating", $"{ratingColumn} >= 1 AND {ratingColumn} <= 5"));
        modelBuilder.Entity<ExchangeRequest>().ToTable(table => table.HasCheckConstraint("CK_Requests_Status", $"{statusColumn} IN ('Pending','Accepted','Rejected','Cancelled','Completed')"));
    }
}
