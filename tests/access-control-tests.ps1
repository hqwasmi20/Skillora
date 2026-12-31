<#
  Skillora API access-control and business-rule tests.

  Runs against a running Skillora server and prints PASS/FAIL per check.
  It changes data (creates a skill, a user, a request), so point it at a
  local or throwaway database, never at the live one.

  Usage:
    powershell -ExecutionPolicy Bypass -File tests\access-control-tests.ps1 -BaseUrl http://localhost:5019
#>
param(
    [string]$BaseUrl = "http://localhost:5019",
    [string]$AdminPassword = "Admin@123456"
)

$ErrorActionPreference = "Stop"
$script:passed = 0
$script:failed = 0
$stamp = Get-Date -Format "yyyyMMddHHmmss"

function Invoke-Api {
    param([string]$Method, [string]$Path, $Body = $null, $Session = $null)
    $params = @{ Uri = "$BaseUrl$Path"; Method = $Method; UseBasicParsing = $true }
    if ($Session) { $params.WebSession = $Session }
    if ($null -ne $Body) {
        $params.ContentType = "application/json; charset=utf-8"
        $params.Body = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Compress))
    }
    try {
        $response = Invoke-WebRequest @params
        $text = [Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray())
        $json = if ($text) { $text | ConvertFrom-Json } else { $null }
        return [pscustomobject]@{ Status = [int]$response.StatusCode; Json = $json }
    } catch [System.Net.WebException] {
        $status = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
        return [pscustomobject]@{ Status = $status; Json = $null }
    }
}

function New-Session {
    param([string]$Email, [string]$Password)
    $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $result = Invoke-Api POST "/api/auth/login" @{ email = $Email; password = $Password } $session
    if ($result.Status -ne 200) { throw "Login failed for $Email (HTTP $($result.Status))" }
    return @{ Session = $session; User = $result.Json }
}

function Check {
    param([string]$Id, [string]$Name, [bool]$Condition, [string]$Detail)
    if ($Condition) { $script:passed++; Write-Host "PASS  $Id  $Name  ($Detail)" -ForegroundColor Green }
    else { $script:failed++; Write-Host "FAIL  $Id  $Name  ($Detail)" -ForegroundColor Red }
}

Write-Host "Skillora access-control tests against $BaseUrl`n"

# --- Anonymous ---------------------------------------------------------------
$r = Invoke-Api POST "/api/skills" @{ skillName = "Anon$stamp"; category = "General" }
Check "AC-01" "Anonymous cannot create a skill" ($r.Status -eq 401) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/users/1/status" @{ isActive = $false }
Check "AC-02" "Anonymous cannot change a user's status" ($r.Status -eq 401) "HTTP $($r.Status)"

$r = Invoke-Api GET "/api/requests"
Check "AC-03" "Anonymous cannot list requests" ($r.Status -eq 401) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/users" @{ name = "Mallory $stamp"; email = "mallory$stamp@test.local"; password = "secret123"; role = "Admin" }
Check "AC-04" "Self-registration ignores role=Admin" ($r.Status -eq 201 -and $r.Json.role -eq "Student") "HTTP $($r.Status), role=$($r.Json.role)"

$r = Invoke-Api GET "/api/users"
Check "AC-10" "Anonymous cannot read the student directory" ($r.Status -eq 401) "HTTP $($r.Status)"

# --- Students ----------------------------------------------------------------
$sara = New-Session "sara.demo@skillora.edu" "123456"
$omar = New-Session "omar.demo@skillora.edu" "123456"
Check "AC-05" "Student session has Student role" ($sara.User.role -eq "Student") "role=$($sara.User.role)"

$r = Invoke-Api GET "/api/admin/stats" $null $sara.Session
Check "AC-06" "Student cannot open admin stats" ($r.Status -eq 403) "HTTP $($r.Status)"

$r = Invoke-Api GET "/api/users/admin" $null $sara.Session
Check "AC-07" "Student cannot list all accounts" ($r.Status -eq 403) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/users/$($omar.User.id)/status" @{ isActive = $false } $sara.Session
Check "AC-08" "Student cannot deactivate another user" ($r.Status -eq 403) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/skills" @{ skillName = "Student$stamp"; category = "General" } $sara.Session
Check "AC-09" "Student cannot create catalogue skills" ($r.Status -eq 403) "HTTP $($r.Status)"

# Clear any open request between the two demo students so the run is repeatable.
$existing = (Invoke-Api GET "/api/requests" $null $sara.Session).Json
foreach ($req in @($existing)) {
    if ($req -and $req.status -in @("Pending", "Accepted") -and ($req.senderId -eq $omar.User.id -or $req.receiverId -eq $omar.User.id)) {
        Invoke-Api PATCH "/api/requests/$($req.id)/cancel" $null $sara.Session | Out-Null
    }
}

$r = Invoke-Api POST "/api/requests" @{ receiverName = $omar.User.name; offeredSkillName = "Python"; requestedSkillName = "React" } $sara.Session
$requestId = $r.Json.id
Check "BR-01" "Student creates a Pending exchange request" ($r.Status -eq 201 -and $r.Json.status -eq "Pending") "HTTP $($r.Status), status=$($r.Json.status)"

$r = Invoke-Api POST "/api/requests" @{ receiverName = $omar.User.name; offeredSkillName = "Python"; requestedSkillName = "React" } $sara.Session
Check "BR-02" "Duplicate pending request is rejected" ($r.Status -eq 409) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/requests/$requestId/accept" $null $sara.Session
Check "BR-03" "Sender cannot accept own request" ($r.Status -eq 400) "HTTP $($r.Status)"

$saraList = (Invoke-Api GET "/api/requests?userId=$($omar.User.id)" $null $sara.Session).Json
$foreign = @($saraList) | Where-Object { $_ -and $_.senderId -ne $sara.User.id -and $_.receiverId -ne $sara.User.id }
Check "OW-01" "Student only sees own requests even with another userId" (@($foreign).Count -eq 0) "foreign rows=$(@($foreign).Count)"

# --- Administrator -----------------------------------------------------------
$admin = New-Session "admin.demo@skillora.edu" $AdminPassword
Check "AD-01" "Admin session has Admin role" ($admin.User.role -eq "Admin") "role=$($admin.User.role)"

$r = Invoke-Api GET "/api/admin/stats" $null $admin.Session
Check "AD-02" "Admin reads platform stats" ($r.Status -eq 200 -and $r.Json.students -gt 0) "HTTP $($r.Status), students=$($r.Json.students)"

$directory = (Invoke-Api GET "/api/users" $null $sara.Session).Json
Check "AD-03" "Admin account is hidden from the student directory" (-not (@($directory) | Where-Object { $_.role -eq "Admin" })) "directory size=$(@($directory).Count)"

$r = Invoke-Api POST "/api/skills" @{ skillName = " "; category = "General" } $admin.Session
Check "AD-04" "Admin skill with empty name is rejected" ($r.Status -eq 400) "HTTP $($r.Status)"

$skillName = "TestSkill$stamp"
$r = Invoke-Api POST "/api/skills" @{ skillName = $skillName; category = "General" } $admin.Session
$skillId = $r.Json.id
Check "AD-05" "Admin creates a skill" ($r.Status -eq 201) "HTTP $($r.Status), id=$skillId"

$r = Invoke-Api POST "/api/skills" @{ skillName = $skillName.ToLower(); category = "General" } $admin.Session
Check "AD-06" "Duplicate skill name is rejected" ($r.Status -eq 409) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/skills/$skillId/status" @{ isActive = $false } $admin.Session
Check "AD-07" "Admin deactivates a skill" ($r.Status -eq 200 -and -not $r.Json.isActive) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/user-skills" @{ skillName = $skillName; skillType = "Learn"; category = "General" } $sara.Session
Check "AD-08" "Student cannot add a deactivated skill" ($r.Status -eq 400) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/requests" @{ receiverName = $omar.User.name; offeredSkillName = "Python"; requestedSkillName = "Excel" } $admin.Session
Check "AD-09" "Admin cannot send exchange requests" ($r.Status -eq 403) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/requests/$requestId/accept" $null $admin.Session
Check "AD-10" "Admin cannot accept on a student's behalf" ($r.Status -eq 403) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/requests/$requestId/cancel" $null $admin.Session
Check "AD-11" "Admin cancels an open request" ($r.Status -eq 200 -and $r.Json.status -eq "Cancelled") "HTTP $($r.Status), status=$($r.Json.status)"

$notes = (Invoke-Api GET "/api/notifications" $null $omar.Session).Json
Check "AD-12" "Participants are notified of the admin cancellation" ([bool](@($notes.items) | Where-Object { $_.type -eq "request_cancelled" })) "notifications=$(@($notes.items).Count)"

$r = Invoke-Api PATCH "/api/users/$($admin.User.id)/status" @{ isActive = $false } $admin.Session
Check "AD-13" "Admin cannot deactivate own account" ($r.Status -eq 400) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/users/$($omar.User.id)/status" @{ isActive = $false } $admin.Session
Check "AD-14" "Admin deactivates a student" ($r.Status -eq 200) "HTTP $($r.Status)"

$r = Invoke-Api GET "/api/auth/me" $null $omar.Session
Check "AD-15" "Deactivated student's existing session is rejected" ($r.Status -eq 401) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/auth/login" @{ email = "omar.demo@skillora.edu"; password = "123456" }
Check "AD-16" "Deactivated student cannot sign in" ($r.Status -eq 401) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/users/$($omar.User.id)/status" @{ isActive = $true } $admin.Session
Check "AD-17" "Admin reactivates the student" ($r.Status -eq 200) "HTTP $($r.Status)"

Write-Host "`n$script:passed passed, $script:failed failed"
if ($script:failed -gt 0) { exit 1 }
