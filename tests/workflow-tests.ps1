<#
  Skillora core-workflow and validation tests.

  Walks the full exchange journey (request -> accept -> chat -> complete -> review)
  and the main failure paths, checking the stored state through the API.
  It changes data, so run it against a local or throwaway database only.

  Usage:
    powershell -ExecutionPolicy Bypass -File tests\workflow-tests.ps1 -BaseUrl http://localhost:5019
#>
param([string]$BaseUrl = "http://localhost:5019")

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

Write-Host "Skillora workflow tests against $BaseUrl`n"

$r = Invoke-Api POST "/api/auth/login" @{ email = "sara.demo@skillora.edu"; password = "wrong-password" }
Check "WF-01" "Wrong password is rejected" ($r.Status -eq 401) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/users" @{ name = "A"; email = "short$stamp@test.local"; password = "123" }
Check "WF-02" "Registration with short name/password is rejected" ($r.Status -eq 400) "HTTP $($r.Status)"

$sara = New-Session "sara.demo@skillora.edu" "123456"
$omar = New-Session "omar.demo@skillora.edu" "123456"

# A third student who takes no part in the exchange.
$outsiderEmail = "outsider$stamp@test.local"
Invoke-Api POST "/api/users" @{ name = "Outsider $stamp"; email = $outsiderEmail; password = "secret123" } | Out-Null
$outsider = New-Session $outsiderEmail "secret123"

# Close any open request between the two demo students so the run is repeatable.
foreach ($req in @((Invoke-Api GET "/api/requests" $null $sara.Session).Json)) {
    if ($req -and $req.status -in @("Pending", "Accepted") -and ($req.senderId -eq $omar.User.id -or $req.receiverId -eq $omar.User.id)) {
        Invoke-Api PATCH "/api/requests/$($req.id)/cancel" $null $sara.Session | Out-Null
    }
}

$r = Invoke-Api POST "/api/user-skills" @{ skillName = "Excel"; skillType = "Learn"; category = "General" } $sara.Session
$dup = Invoke-Api POST "/api/user-skills" @{ skillName = "Excel"; skillType = "Learn"; category = "General" } $sara.Session
Check "WF-03" "Duplicate wallet skill is rejected" ($dup.Status -eq 409) "first HTTP $($r.Status), duplicate HTTP $($dup.Status)"

$r = Invoke-Api POST "/api/requests" @{ receiverName = $sara.User.name; offeredSkillName = "Python"; requestedSkillName = "React" } $sara.Session
Check "WF-04" "Request to self is rejected" ($r.Status -eq 400) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/requests" @{ receiverName = ""; offeredSkillName = "Python"; requestedSkillName = "React" } $sara.Session
Check "WF-05" "Request with missing receiver is rejected" ($r.Status -eq 400) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/requests" @{ receiverName = $omar.User.name; offeredSkillName = "Python"; requestedSkillName = "React" } $sara.Session
$id = $r.Json.id
Check "WF-06" "Sara sends Omar a request, stored as Pending" ($r.Status -eq 201 -and $r.Json.status -eq "Pending") "HTTP $($r.Status), id=$id"

$r = Invoke-Api PATCH "/api/requests/$id/complete" $null $sara.Session
Check "WF-07" "Pending request cannot be completed" ($r.Status -eq 400) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/requests/$id/accept" $null $outsider.Session
Check "WF-08" "Outsider cannot accept someone else's request" ($r.Status -eq 403) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/requests/$id/accept" $null $omar.Session
Check "WF-09" "Receiver accepts the request" ($r.Status -eq 200 -and $r.Json.status -eq "Accepted") "HTTP $($r.Status), status=$($r.Json.status)"

$r = Invoke-Api POST "/api/messages" @{ requestId = $id; text = "   " } $sara.Session
Check "WF-10" "Empty chat message is rejected" ($r.Status -eq 400) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/messages" @{ requestId = $id; text = "Hi Omar, Sunday 6 pm at the library?" } $sara.Session
Check "WF-11" "Participant sends a chat message" ($r.Status -eq 200) "HTTP $($r.Status)"

$r = Invoke-Api GET "/api/messages?requestId=$id" $null $omar.Session
Check "WF-12" "Other participant reads the message" ($r.Status -eq 200 -and @($r.Json).Count -ge 1) "HTTP $($r.Status), messages=$(@($r.Json).Count)"

$r = Invoke-Api GET "/api/messages?requestId=$id" $null $outsider.Session
Check "WF-13" "Outsider cannot read the chat" ($r.Status -eq 403) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/reviews" @{ requestId = $id; reviewedUserId = $omar.User.id; rating = 5 } $sara.Session
Check "WF-14" "Review before completion is rejected" ($r.Status -eq 400) "HTTP $($r.Status)"

$r = Invoke-Api PATCH "/api/requests/$id/complete" $null $omar.Session
Check "WF-15" "Participant completes the accepted exchange" ($r.Status -eq 200 -and $r.Json.status -eq "Completed") "HTTP $($r.Status), status=$($r.Json.status)"

$r = Invoke-Api POST "/api/reviews" @{ requestId = $id; reviewedUserId = $omar.User.id; rating = 6 } $sara.Session
Check "WF-16" "Rating outside 1-5 is rejected" ($r.Status -eq 400) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/reviews" @{ requestId = $id; reviewedUserId = $omar.User.id; rating = 5; comment = "Clear React explanations." } $sara.Session
Check "WF-17" "Sara reviews Omar after completion" ($r.Status -eq 200) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/reviews" @{ requestId = $id; reviewedUserId = $omar.User.id; rating = 4 } $sara.Session
Check "WF-18" "Second review of the same exchange is rejected" ($r.Status -eq 409) "HTTP $($r.Status)"

$r = Invoke-Api POST "/api/reviews" @{ requestId = $id; reviewedUserId = $sara.User.id; rating = 5 } $outsider.Session
Check "WF-19" "Outsider cannot review the exchange" ($r.Status -eq 403) "HTTP $($r.Status)"

$stored = @((Invoke-Api GET "/api/requests" $null $omar.Session).Json) | Where-Object { $_.id -eq $id }
$reviews = @((Invoke-Api GET "/api/reviews?requestId=$id" $null $omar.Session).Json)
Check "WF-20" "Stored state: request Completed with one review" ($stored.status -eq "Completed" -and $reviews.Count -eq 1 -and $reviews[0].rating -eq 5) "status=$($stored.status), reviews=$($reviews.Count)"

$r = Invoke-Api PATCH "/api/requests/$id/cancel" $null $sara.Session
Check "WF-21" "Completed exchange cannot be cancelled" ($r.Status -eq 400) "HTTP $($r.Status)"

$notes = (Invoke-Api GET "/api/notifications" $null $sara.Session).Json
Check "WF-22" "Sender was notified of accept and completion" ([bool](@($notes.items) | Where-Object { $_.type -eq "request_accepted" }) -and [bool](@($notes.items) | Where-Object { $_.type -eq "exchange_completed" })) "unread=$($notes.unread)"

$r = Invoke-Api POST "/api/auth/logout" $null $sara.Session
$after = Invoke-Api GET "/api/auth/me" $null $sara.Session
Check "WF-23" "Logout ends the session" ($r.Status -eq 200 -and $after.Status -eq 401) "logout HTTP $($r.Status), me HTTP $($after.Status)"

Write-Host "`n$script:passed passed, $script:failed failed"
if ($script:failed -gt 0) { exit 1 }
