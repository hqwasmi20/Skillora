using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Skillora.Mvc.Models;

namespace Skillora.Mvc.Data;

public static class DemoData
{
    private static readonly (string Name, string Category)[] Skills =
    [
        ("تصميم الواجهات", "التصميم"),
        ("Figma", "التصميم"),
        ("React", "البرمجة"),
        ("Python", "البرمجة"),
        ("قواعد البيانات", "البرمجة"),
        ("محادثة إنجليزي", "اللغات"),
        ("الفرنسي", "اللغات"),
        ("الجيتار", "الموسيقى"),
        ("العود", "الموسيقى"),
        ("Excel", "البيانات"),
        ("التصوير", "التصوير"),
        ("الأمن السيبراني", "الأمن السيبراني"),
        ("UI/UX", "التصميم"),
        ("English", "اللغات")
    ];

    private static readonly DemoStudent[] Students =
    [
        new(
            "yousef@demo.skillora.sa", "يوسف العجارمة", "تصميم جرافيك", "بصمّم واجهات على Figma وحاب أتعلّم Python عشان أرتّب ملفات مشاريعي.",
            ["تصميم الواجهات", "Figma"], ["Python", "React"]),
        new(
            "lina@demo.skillora.sa", "لينا حنا", "اللغات والترجمة", "متاحة مساءً طول الأسبوع، وأحب الجلسات القصيرة والمركزة.",
            ["محادثة إنجليزي", "الفرنسي"], ["قواعد البيانات", "Excel"]),
        new(
            "faris@demo.skillora.sa", "فارس ناصر", "هندسة البرمجيات", "أفضل الجلسات في المكتبة، وأشرح بالكود مباشرة.",
            ["React", "Python"], ["Figma", "تصميم الواجهات"]),
        new(
            "maggie@demo.skillora.sa", "ماجي الحوراني", "الموسيقى", "جلسة ساعة كل أسبوع، والتركيز على الأساسيات أولاً.",
            ["الجيتار", "العود"], ["Excel", "التصوير"]),
        new(
            "karim@demo.skillora.sa", "كريم زيدان", "نظم المعلومات", "أحب أشرح بالخطوات وأراجع معك قبل ما ننهي الجلسة.",
            ["Excel", "قواعد البيانات"], ["Python", "محادثة إنجليزي"]),
        new(
            "noor@demo.skillora.sa", "نور فهد", "علم الحاسوب", "نرتب الجلسات أونلاين، ونقسّم المهارة على أربع جلسات.",
            ["Python", "التصوير"], ["تصميم الواجهات", "الجيتار"])
    ];

    public const string AdminEmail = "admin.demo@skillora.edu";
    private const string DefaultAdminPassword = "Admin@123456";

    public static async Task SeedAsync(SkilloraDbContext db, ILogger logger, IConfiguration configuration)
    {
        await SeedSkillsAsync(db);
        await SeedStudentsAsync(db, logger);
        await SeedTestAccountsAsync(db, logger);
        await SeedAdminAsync(db, logger, configuration);
    }

    // Synthetic administrator for the demo. Override the password with the
    // Seed:AdminPassword setting (user-secrets / environment variable Seed__AdminPassword).
    private static async Task SeedAdminAsync(SkilloraDbContext db, ILogger logger, IConfiguration configuration)
    {
        var admin = await db.Users.FirstOrDefaultAsync(user => user.Email == AdminEmail);
        if (admin is not null)
        {
            if (admin.Role != Roles.Admin)
            {
                admin.Role = Roles.Admin;
                await db.SaveChangesAsync();
            }
            return;
        }

        var password = configuration["Seed:AdminPassword"];
        if (string.IsNullOrWhiteSpace(password)) password = DefaultAdminPassword;

        admin = new User
        {
            Name = "مشرف سكيلورا",
            Email = AdminEmail,
            Role = Roles.Admin,
            University = "إدارة المنصة"
        };
        admin.PasswordHash = new PasswordHasher<User>().HashPassword(admin, password);
        db.Users.Add(admin);
        await db.SaveChangesAsync();
        logger.LogInformation("Seeded administrator account {Email}", AdminEmail);
    }

    internal static async Task SeedSkillsAsync(SkilloraDbContext db)
    {
        var existing = await db.Skills.ToListAsync();
        foreach (var (name, category) in Skills)
        {
            var skill = existing.FirstOrDefault(candidate =>
                string.Equals(candidate.SkillName, name, StringComparison.OrdinalIgnoreCase));
            if (skill is null)
            {
                skill = new Skill { SkillName = name, Category = category };
                db.Skills.Add(skill);
                existing.Add(skill);
            }
            else if (skill.Category != category)
            {
                skill.Category = category;
            }
        }
        await db.SaveChangesAsync();
    }

    private static async Task SeedStudentsAsync(SkilloraDbContext db, ILogger logger)
    {
        var demoEmails = Students.Select(student => student.Email).ToList();
        if (await db.Users.AnyAsync(user => demoEmails.Contains(user.Email)))
            return;

        var passwordHasher = new PasswordHasher<User>();
        var users = new List<User>();
        foreach (var student in Students)
        {
            var user = new User
            {
                Name = student.Name,
                Email = student.Email,
                Role = Roles.Student,
                University = student.University,
                Bio = student.Bio
            };
            user.PasswordHash = passwordHasher.HashPassword(user, Guid.NewGuid().ToString("N"));
            users.Add(user);
        }
        db.Users.AddRange(users);
        await db.SaveChangesAsync();

        var skillIds = await db.Skills.AsNoTracking()
            .ToDictionaryAsync(skill => skill.SkillName, skill => skill.Id, StringComparer.OrdinalIgnoreCase);
        var usersByEmail = users.ToDictionary(user => user.Email, StringComparer.OrdinalIgnoreCase);

        foreach (var student in Students)
        {
            var user = usersByEmail[student.Email];
            foreach (var skillName in student.Teach)
            {
                if (skillIds.TryGetValue(skillName, out var skillId))
                    db.UserSkills.Add(new UserSkill { UserId = user.Id, SkillId = skillId, SkillType = "Teach" });
            }
            foreach (var skillName in student.Learn)
            {
                if (skillIds.TryGetValue(skillName, out var skillId))
                    db.UserSkills.Add(new UserSkill { UserId = user.Id, SkillId = skillId, SkillType = "Learn" });
            }
        }
        await db.SaveChangesAsync();

        var now = DateTime.UtcNow;
        var exchanges = new[]
        {
            new DemoExchange("yousef@demo.skillora.sa", "noor@demo.skillora.sa", "تصميم الواجهات", "Python", 12),
            new DemoExchange("lina@demo.skillora.sa", "karim@demo.skillora.sa", "محادثة إنجليزي", "Excel", 9),
            new DemoExchange("faris@demo.skillora.sa", "maggie@demo.skillora.sa", "React", "الجيتار", 6),
            new DemoExchange("noor@demo.skillora.sa", "yousef@demo.skillora.sa", "Python", "تصميم الواجهات", 3)
        };

        var createdExchanges = new List<ExchangeRequest>();
        foreach (var exchange in exchanges)
        {
            if (!usersByEmail.TryGetValue(exchange.FromEmail, out var sender) ||
                !usersByEmail.TryGetValue(exchange.ToEmail, out var receiver) ||
                !skillIds.TryGetValue(exchange.OfferedSkill, out var offeredId) ||
                !skillIds.TryGetValue(exchange.RequestedSkill, out var requestedId))
                continue;

            var createdAt = now.AddDays(-exchange.DaysAgo);
            var request = new ExchangeRequest
            {
                SenderId = sender.Id,
                ReceiverId = receiver.Id,
                OfferedSkillId = offeredId,
                RequestedSkillId = requestedId,
                Status = "Completed",
                CreatedAt = createdAt,
                UpdatedAt = createdAt.AddDays(1)
            };
            createdExchanges.Add(request);
            db.ExchangeRequests.Add(request);
        }
        await db.SaveChangesAsync();

        var reviews = new[]
        {
            new DemoReview(0, "noor@demo.skillora.sa", "yousef@demo.skillora.sa", 5, "شرح مرتب وأمثلة عملية، استفدت من أول جلسة."),
            new DemoReview(0, "yousef@demo.skillora.sa", "noor@demo.skillora.sa", 5, "صبر وما استعجل، وكمل معي للآخر."),
            new DemoReview(1, "karim@demo.skillora.sa", "lina@demo.skillora.sa", 5, "أسلوبها ممتاز في المحادثة وكسرت رهبة الإنجليزي."),
            new DemoReview(1, "lina@demo.skillora.sa", "karim@demo.skillora.sa", 4, "شرح Excel واضح، وملفات جاهزة للمراجعة."),
            new DemoReview(2, "maggie@demo.skillora.sa", "faris@demo.skillora.sa", 4, "ملتزم وشرحه سهل، وأعطاني تمارين بعد الجلسة."),
            new DemoReview(2, "faris@demo.skillora.sa", "maggie@demo.skillora.sa", 5, "حسّستني إني أقدر أتعلم الجيتار بسرعة."),
            new DemoReview(3, "yousef@demo.skillora.sa", "noor@demo.skillora.sa", 5, "قدّمت لي ملاحظات مفيدة على التصميم."),
            new DemoReview(3, "noor@demo.skillora.sa", "yousef@demo.skillora.sa", 4, "تعلمت أساسيات ممتازة في التصميم.")
        };

        foreach (var review in reviews)
        {
            if (review.ExchangeIndex >= createdExchanges.Count) continue;
            if (!usersByEmail.TryGetValue(review.ReviewerEmail, out var reviewer) ||
                !usersByEmail.TryGetValue(review.ReviewedEmail, out var reviewed)) continue;
            var exchange = createdExchanges[review.ExchangeIndex];
            db.Reviews.Add(new Review
            {
                RequestId = exchange.Id,
                ReviewerId = reviewer.Id,
                ReviewedUserId = reviewed.Id,
                Rating = review.Rating,
                Comment = review.Comment,
                CreatedAt = exchange.UpdatedAt.AddHours(2)
            });
        }
        await db.SaveChangesAsync();

        logger.LogInformation("Seeded {StudentCount} demo students, {ExchangeCount} completed exchanges",
            users.Count, createdExchanges.Count);
    }

    private static async Task SeedTestAccountsAsync(SkilloraDbContext db, ILogger logger)
    {
        var accounts = new[]
        {
            new DemoAccount(
                "sara.demo@skillora.edu", "سارة الخطيب", "الجامعة الأردنية",
                "أحب البايثون وتصميم الواجهات، وأتعلم من كل تجربة.",
                ["Python", "React"], ["تصميم الواجهات", "Excel"]),
            new DemoAccount(
                "omar.demo@skillora.edu", "عمر الرواشدة", "جامعة العلوم والتكنولوجيا الأردنية",
                "أهتم بالبرمجة وتجربة المستخدم، وأحب أشارك اللي أعرفه.",
                ["تصميم الواجهات", "React"], ["Python", "Excel"])
        };

        var emails = accounts.Select(account => account.Email).ToList();
        var usersByEmail = await db.Users
            .Where(user => emails.Contains(user.Email))
            .ToDictionaryAsync(user => user.Email, StringComparer.OrdinalIgnoreCase);

        var passwordHasher = new PasswordHasher<User>();
        var created = 0;
        foreach (var account in accounts)
        {
            if (usersByEmail.ContainsKey(account.Email))
                continue;

            var user = new User
            {
                Name = account.Name,
                Email = account.Email,
                Role = Roles.Student,
                University = account.University,
                Bio = account.Bio
            };
            user.PasswordHash = passwordHasher.HashPassword(user, "123456");
            db.Users.Add(user);
            usersByEmail[account.Email] = user;
            created++;
        }

        if (created > 0)
            await db.SaveChangesAsync();

        var skillIds = await db.Skills.AsNoTracking()
            .ToDictionaryAsync(skill => skill.SkillName, skill => skill.Id, StringComparer.OrdinalIgnoreCase);
        var userIds = usersByEmail.Values.Select(user => user.Id).ToList();
        var existingSkills = await db.UserSkills
            .Where(userSkill => userIds.Contains(userSkill.UserId))
            .ToListAsync();

        foreach (var account in accounts)
        {
            var user = usersByEmail[account.Email];
            foreach (var skillName in account.Teach)
            {
                if (skillIds.TryGetValue(skillName, out var skillId) &&
                    !existingSkills.Any(userSkill =>
                        userSkill.UserId == user.Id && userSkill.SkillId == skillId && userSkill.SkillType == "Teach"))
                {
                    db.UserSkills.Add(new UserSkill { UserId = user.Id, SkillId = skillId, SkillType = "Teach" });
                }
            }

            foreach (var skillName in account.Learn)
            {
                if (skillIds.TryGetValue(skillName, out var skillId) &&
                    !existingSkills.Any(userSkill =>
                        userSkill.UserId == user.Id && userSkill.SkillId == skillId && userSkill.SkillType == "Learn"))
                {
                    db.UserSkills.Add(new UserSkill { UserId = user.Id, SkillId = skillId, SkillType = "Learn" });
                }
            }
        }

        await db.SaveChangesAsync();

        if (created > 0)
            logger.LogInformation("Seeded {Count} test accounts", created);
    }

    private sealed record DemoStudent(
        string Email, string Name, string University, string Bio,
        string[] Teach, string[] Learn);

    private sealed record DemoAccount(
        string Email, string Name, string University, string Bio,
        string[] Teach, string[] Learn);

    private sealed record DemoExchange(
        string FromEmail, string ToEmail, string OfferedSkill, string RequestedSkill, int DaysAgo);

    private sealed record DemoReview(
        int ExchangeIndex, string ReviewerEmail, string ReviewedEmail, int Rating, string Comment);
}
