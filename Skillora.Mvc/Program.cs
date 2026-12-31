using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Npgsql;
using Skillora.Mvc.Data;
using Skillora.Mvc.Models;

var builder = WebApplication.CreateBuilder(args);

var onRender = builder.Configuration.GetValue<bool>("SKILLORA_RENDER")
    || builder.Configuration.GetValue<bool>("RENDER");
if (onRender)
{
    builder.WebHost.UseUrls($"http://0.0.0.0:{builder.Configuration["PORT"] ?? "8080"}");
}

// Add services to the container.
builder.Services.AddControllersWithViews();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "Skillora.Session";
        options.LoginPath = "/api/auth/me";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        options.Cookie.SecurePolicy = onRender ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
        options.ExpireTimeSpan = TimeSpan.FromDays(7);
        options.SlidingExpiration = true;
        options.Events = new CookieAuthenticationEvents
        {
            // The frontend talks to a JSON API, so answer with status codes instead of redirects.
            OnRedirectToLogin = context =>
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return Task.CompletedTask;
            },
            OnRedirectToAccessDenied = context =>
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return Task.CompletedTask;
            },
            // Re-check the account on every request so a deactivated user or a changed
            // role takes effect immediately instead of when the 7-day cookie expires.
            OnValidatePrincipal = async context =>
            {
                var idClaim = context.Principal?.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                var db = context.HttpContext.RequestServices.GetRequiredService<SkilloraDbContext>();
                var account = int.TryParse(idClaim, out var userId)
                    ? await db.Users.AsNoTracking()
                        .Where(user => user.Id == userId)
                        .Select(user => new { user.IsActive, user.Role })
                        .FirstOrDefaultAsync()
                    : null;
                var cookieRole = context.Principal?.FindFirst(ClaimTypes.Role)?.Value;
                if (account is null || !account.IsActive || account.Role != cookieRole)
                {
                    context.RejectPrincipal();
                    await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                }
            }
        };
    });
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("AdminOnly", policy => policy.RequireRole(Roles.Admin));
var supabaseConnection = builder.Configuration.GetConnectionString("SupabaseDatabase");
var connectionString = string.IsNullOrWhiteSpace(supabaseConnection)
    ? builder.Configuration.GetConnectionString("SkilloraDatabase") ?? "Data Source=skillora.db"
    : supabaseConnection;
if (onRender && string.IsNullOrWhiteSpace(supabaseConnection) &&
    (string.IsNullOrWhiteSpace(connectionString) || connectionString.Contains("(localdb)", StringComparison.OrdinalIgnoreCase)))
    throw new InvalidOperationException("Configure ConnectionStrings__SkilloraDatabase with a hosted SQL Server connection.");

var usePostgres = IsPostgresConnectionString(connectionString);
if (usePostgres)
    connectionString = NormalizePostgresConnectionString(connectionString);

builder.Services.AddDbContext<SkilloraDbContext>(options =>
{
    if (usePostgres)
        options.UseNpgsql(connectionString);
    else if (!onRender && connectionString.Contains("Data Source=", StringComparison.OrdinalIgnoreCase))
        options.UseSqlite(connectionString);
    else
        options.UseSqlServer(connectionString);
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<SkilloraDbContext>();
    try
    {
        if (db.Database.IsNpgsql())
            await EnsurePostgresSchemaAsync(db);
        else
            db.Database.EnsureCreated();

        await EnsureExtraTablesAsync(db);
        if (onRender)
        {
            if (!await db.Skills.AnyAsync()) await DemoData.SeedSkillsAsync(db);
        }
        else
            await DemoData.SeedAsync(db, app.Logger, app.Configuration);
    }
    catch (Exception exception) when (!onRender)
    {
        app.Logger.LogWarning(exception, "تعذر تهيئة قاعدة البيانات. تم تشغيل الموقع دون بيانات أولية.");
    }
}

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
    // The default HSTS value is 30 days. You may want to change this for production scenarios, see https://aka.ms/aspnetcore-hsts.
    app.UseHsts();
}

if (!onRender) app.UseHttpsRedirection();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();

app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/healthz", async (SkilloraDbContext db, CancellationToken token) =>
    await db.Database.CanConnectAsync(token) ? Results.Ok() : Results.StatusCode(503));
app.MapStaticAssets();

app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}")
    .WithStaticAssets();


app.Run();

static bool IsPostgresConnectionString(string connectionString) =>
    connectionString.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) ||
    connectionString.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase) ||
    (connectionString.Contains("Host=", StringComparison.OrdinalIgnoreCase) &&
     !connectionString.Contains("Data Source=", StringComparison.OrdinalIgnoreCase));

static string NormalizePostgresConnectionString(string connectionString)
{
    if (!connectionString.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) &&
        !connectionString.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
    {
        return connectionString;
    }

    var uri = new Uri(connectionString);
    var credentials = uri.UserInfo.Split(':', 2);
    var builder = new NpgsqlConnectionStringBuilder
    {
        Host = uri.Host,
        Port = uri.Port > 0 ? uri.Port : 5432,
        Database = Uri.UnescapeDataString(uri.AbsolutePath.Trim('/')),
        Username = Uri.UnescapeDataString(credentials[0]),
        Password = credentials.Length > 1 ? Uri.UnescapeDataString(credentials[1]) : string.Empty,
        SslMode = SslMode.Require
    };

    return builder.ConnectionString;
}

static async Task EnsurePostgresSchemaAsync(SkilloraDbContext db)
{
    var usersTableExists = await db.Database
        .SqlQueryRaw<int>("SELECT COUNT(*)::int AS \"Value\" FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'Users'")
        .SingleAsync();

    if (usersTableExists > 0)
        return;

    var createScript = db.Database.GenerateCreateScript();
    await db.Database.ExecuteSqlRawAsync(createScript);
}

static async Task EnsureExtraTablesAsync(SkilloraDbContext db)
{
    if (db.Database.IsNpgsql())
    {
        await db.Database.ExecuteSqlRawAsync(@"
CREATE TABLE IF NOT EXISTS ""Messages"" (
    ""Id"" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ""RequestId"" integer NOT NULL REFERENCES ""ExchangeRequests"" (""Id"") ON DELETE CASCADE,
    ""SenderId"" integer NOT NULL REFERENCES ""Users"" (""Id"") ON DELETE RESTRICT,
    ""Text"" text NOT NULL,
    ""CreatedAt"" timestamp with time zone NOT NULL
);
CREATE INDEX IF NOT EXISTS ""IX_Messages_RequestId"" ON ""Messages"" (""RequestId"");
CREATE TABLE IF NOT EXISTS ""Notifications"" (
    ""Id"" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ""UserId"" integer NOT NULL REFERENCES ""Users"" (""Id"") ON DELETE CASCADE,
    ""Type"" text NOT NULL,
    ""Message"" text NOT NULL,
    ""Link"" text NULL,
    ""IsRead"" boolean NOT NULL DEFAULT FALSE,
    ""CreatedAt"" timestamp with time zone NOT NULL
);
CREATE INDEX IF NOT EXISTS ""IX_Notifications_UserId_IsRead"" ON ""Notifications"" (""UserId"", ""IsRead"");
");
        return;
    }

    if (db.Database.IsSqlServer())
    {
        await db.Database.ExecuteSqlRawAsync(@"
IF OBJECT_ID(N'[Messages]', N'U') IS NULL
BEGIN
    CREATE TABLE [Messages] (
        [Id] int IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Messages] PRIMARY KEY,
        [RequestId] int NOT NULL CONSTRAINT [FK_Messages_ExchangeRequests_RequestId] REFERENCES [ExchangeRequests] ([Id]) ON DELETE CASCADE,
        [SenderId] int NOT NULL CONSTRAINT [FK_Messages_Users_SenderId] REFERENCES [Users] ([Id]) ON DELETE NO ACTION,
        [Text] nvarchar(max) NOT NULL,
        [CreatedAt] datetime2 NOT NULL
    );
    CREATE INDEX [IX_Messages_RequestId] ON [Messages] ([RequestId]);
END
IF OBJECT_ID(N'[Notifications]', N'U') IS NULL
BEGIN
    CREATE TABLE [Notifications] (
        [Id] int IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Notifications] PRIMARY KEY,
        [UserId] int NOT NULL CONSTRAINT [FK_Notifications_Users_UserId] REFERENCES [Users] ([Id]) ON DELETE CASCADE,
        [Type] nvarchar(max) NOT NULL,
        [Message] nvarchar(max) NOT NULL,
        [Link] nvarchar(max) NULL,
        [IsRead] bit NOT NULL DEFAULT 0,
        [CreatedAt] datetime2 NOT NULL
    );
    CREATE INDEX [IX_Notifications_UserId_IsRead] ON [Notifications] ([UserId], [IsRead]);
END
");
    }
}
