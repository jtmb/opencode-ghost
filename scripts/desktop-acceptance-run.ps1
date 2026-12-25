<#
  Final-build Desktop acceptance run for Ghost (G1, G2, G4a) in an isolated
  OpenCode Desktop testing instance. Windows-only acceptance helper.

    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/desktop-acceptance-run.ps1 -Scratch <dir>

  Isolation: scripts/desktop-test-instance.mjs (own userData, config, data,
  service port, home) and the loopback provider scripts/desktop-fixture-provider.mjs.
  Interaction: real clicks and keystrokes through scripts/desktop-uia.ps1.
  Output: <Scratch>/transcript.md, screenshots and copies of the logs.
#>
param(
  [Parameter(Mandatory = $true)][string]$Scratch,
  [int]$ServicePort = 28994,
  [int]$FixturePort = 47811
)
# Helper processes write diagnostics to stderr; Windows PowerShell 5 would turn
# those into terminating errors under "Stop", so failures are judged by checks.
$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo
New-Item -ItemType Directory -Force $Scratch | Out-Null
$transcript = Join-Path $Scratch "transcript.md"
Set-Content $transcript "# Ghost Desktop acceptance transcript`n" -Encoding utf8
$failures = New-Object System.Collections.Generic.List[string]

function Note([string]$text) { $line = "$(Get-Date -Format 'HH:mm:ss.fff') $text"; Add-Content $transcript $line -Encoding utf8; Write-Output $line }
function Check([string]$id, [bool]$ok, [string]$detail) {
  $state = if ($ok) { "PASS" } else { "FAIL" }
  if (-not $ok) { $failures.Add("$id $detail") }
  Note "**$state** $id - $detail"
}
function Sha([string]$path) { if (Test-Path $path) { (Get-FileHash $path -Algorithm SHA256).Hash } else { "absent" } }

$script:procId = 0
function Ui { param([Parameter(ValueFromRemainingArguments = $true)]$rest)
  $out = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "desktop-uia.ps1") -ProcessId $script:procId @rest 2>&1 | ForEach-Object { "$_" }
  return ($out | Select-Object -First 1)
}
function Tree { powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "desktop-uia.ps1") -ProcessId $script:procId -Action tree -Depth 36 2>&1 | ForEach-Object { "$_" } }
function Value([string]$name, [string]$type) {
  # Values can contain newlines (an emptied composer keeps one), so read every line.
  $v = (powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "desktop-uia.ps1") -ProcessId $script:procId -Action value -Name $name -Type $type 2>&1 | ForEach-Object { "$_" }) -join "`n"
  if ($v -match "(?s)^value='(.*)'$") { return $Matches[1] }
  return $v
}
function Shot([string]$name) { Ui -Action shot -Path (Join-Path $Scratch $name) | Out-Null; Note "screenshot $name" }
$script:Inst = $Scratch
$fixtureLog = Join-Path $Scratch "fixture-calls.jsonl"
function Store { (node scripts/desktop-test-instance.mjs store $script:Inst | ConvertFrom-Json)[0].value }

function RendererLog { $dir = Get-ChildItem (Join-Path $script:Inst "desktop\logs") -Directory | Sort-Object Name -Descending | Select-Object -First 1; Join-Path $dir.FullName "renderer.log" }
function GhostLines { @(Get-Content (RendererLog) -Encoding UTF8 -ErrorAction SilentlyContinue | Where-Object { $_ -match "\[ghost\]" }) }
function FixtureLines { @(Get-Content $fixtureLog -ErrorAction SilentlyContinue | Where-Object { $_ -match '"model"' }) }
function WaitGhost([int]$from, [string]$pattern, [int]$seconds = 15) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    $hit = (GhostLines) | Select-Object -Skip $from | Where-Object { $_ -match $pattern } | Select-Object -First 1
    if ($hit) { return $hit }
    Start-Sleep -Milliseconds 300
  }
  return $null
}
function Since([int]$from) { (GhostLines) | Select-Object -Skip $from }
function Send([string]$text) { Ui -Action click -Name "Prompt" -Type Edit | Out-Null; Ui -Action keys -Keys "$text{ENTER}" | Out-Null; Note "sent '$text'" }
function OpenSettings {
  # Keyboard first (Ctrl+,); the OpenCode menu is the fallback when the
  # foreground lock drops the keystroke. The path used is recorded.
  Ui -Action keys -Keys "^," | Out-Null
  for ($i = 0; $i -lt 6; $i++) { if (Tree | Where-Object { $_ -match "TabItem 'Ghost'" }) { Note "settings opened with Ctrl+,"; return "keyboard" }; Start-Sleep -Milliseconds 500 }
  Ui -Action invoke -Name "OpenCode menu" | Out-Null
  Ui -Action invoke -Name "File" -Type MenuItem | Out-Null
  Ui -Action invoke -Name "Settings Ctrl+," -Type MenuItem | Out-Null
  Start-Sleep -Milliseconds 800
  Note "settings opened from the OpenCode menu"
  return "menu"
}
function OpenGhostSettings { OpenSettings | Out-Null; Ui -Action click -Name "Ghost" -Type TabItem | Out-Null; Start-Sleep -Milliseconds 600 }
function BackToApp { Ui -Action click -Name "Back to app" -Type Button | Out-Null; Start-Sleep -Milliseconds 600 }
function LastResult { $t = Tree; $i = ($t | Select-String "Text 'Last result'").LineNumber; if ($i) { ($t[$i + 1].Trim() -replace "^Text '(.*)'$", '$1') } }
function Effective { $t = Tree; $i = ($t | Select-String "Text 'Effective model'").LineNumber; if ($i) { ($t[$i + 1].Trim() -replace "^Text '(.*)'$", '$1') } }

function StartInstance {
  node scripts/desktop-test-instance.mjs start $script:Inst $ServicePort | Out-Null
  $script:procId = (Get-Content (Join-Path $script:Inst "instance.json") | ConvertFrom-Json).pid
  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline) {
    $logs = Join-Path $script:Inst "desktop\logs"
    if (Test-Path $logs) { $ready = (GhostLines) | Where-Object { $_ -match "desktop ready" }; if ($ready) { break } }
    Start-Sleep -Seconds 1
  }
  Ui -Action tree -Depth 3 | Out-Null
  Start-Sleep -Seconds 3
}
function StopInstance {
  Ui -Action click -Name "Close" -Type Button | Out-Null
  Start-Sleep -Seconds 4
  node scripts/desktop-test-instance.mjs stop $script:Inst | Out-Null
  $svc = Join-Path $script:Inst "home\.local\state\opencode\service.json"
  if (Test-Path $svc) { Stop-Process -Id (Get-Content $svc | ConvertFrom-Json).pid -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
}

# ---------------------------------------------------------------- baseline
$host_version = (Get-Item "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\OpenCode.exe").VersionInfo.ProductVersion
$bundle = Sha (Join-Path $repo "gui\lib\core.js")
$sharedFiles = @("opencode.jsonc", "cli.json", "tui.json", "tui.jsonc") | ForEach-Object { Join-Path $env:USERPROFILE ".config\opencode\$_" } | Where-Object { Test-Path $_ }
$sharedBefore = @{}; foreach ($f in $sharedFiles) { $sharedBefore[$f] = Sha $f }
Note "host OpenCode Desktop $host_version; bundle gui/lib/core.js SHA-256 $bundle"
foreach ($f in $sharedFiles) { Note "shared config before: $(Split-Path $f -Leaf) $($sharedBefore[$f])" }

Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match "desktop-fixture-provider" } | ForEach-Object { Stop-Process -Id $_.ProcessId }
Start-Process node -ArgumentList "scripts/desktop-fixture-provider.mjs", "$FixturePort", $fixtureLog -WindowStyle Hidden | Out-Null
Start-Sleep -Seconds 1

# ---------------------------------------------------------------- G1 cold start
StartInstance
$cfg = Join-Path $Scratch "config\opencode\opencode.jsonc"
$cfgBefore = Sha $cfg
Note "scratch config before: $cfgBefore"
$svc = Get-Content (Join-Path $Scratch "home\.local\state\opencode\service.json") | ConvertFrom-Json
$ownerSvc = Get-Content (Join-Path $env:USERPROFILE ".local\state\opencode\service.json") -ErrorAction SilentlyContinue | ConvertFrom-Json
Check "G1.isolation" ($svc.url -ne $ownerSvc.url -and $svc.pid -ne $ownerSvc.pid) "testing service $($svc.url) pid $($svc.pid); owner service $($ownerSvc.url) pid $($ownerSvc.pid)"
$pair = "opencode:$($svc.password)"
$sources = (curl.exe -s -u $pair "$($svc.url)/api/config" | ConvertFrom-Json) | ForEach-Object { $_.path }
Check "G1.config-sources" (@($sources | Where-Object { $_ -notlike "$Scratch*" }).Count -eq 0) "server config sources: $($sources -join '; ')"
$ready = @((GhostLines) | Where-Object { $_ -match "desktop ready" })
Check "G1.cold-start" ($ready.Count -eq 1) ($ready -join " | ")
$mainLog = Join-Path (Split-Path (RendererLog)) "main.log"
$bundleErrors = @(Select-String $mainLog -Pattern "plugin bundle read failed" -ErrorAction SilentlyContinue | Where-Object { $_.Line -match "ghost" }).Count
Check "G1.no-bundle-error" ($bundleErrors -eq 0) "Ghost 'plugin bundle read failed' lines in main.log: $bundleErrors"

# ---------------------------------------------------------------- G2 keyboard + search
$path = OpenSettings
Ui -Action click -Name "Search" -Type ComboBox | Out-Null
Ui -Action keys -Keys "ghost" | Out-Null
Start-Sleep -Milliseconds 800
$hits = @(Tree | Where-Object { $_ -match "Ghost (suggestions|suggestion model|status)" } | ForEach-Object { $_.Trim() })
Shot "g2-search-ghost.png"
Check "G2.search" ($hits.Count -gt 0) "Settings opened by $path; search typed with the keyboard: $($hits -join ' | ')"
Ui -Action keys -Keys "^a{BACKSPACE}" | Out-Null
Ui -Action click -Name "Ghost" -Type TabItem | Out-Null
Start-Sleep -Milliseconds 600
$ghostPages = @(Tree | Where-Object { $_ -match "Pane 'Ghost'" }).Count
Check "G2.one-page" ($ghostPages -eq 1) "Ghost settings panes: $ghostPages"
BackToApp

# ---------------------------------------------------------------- G4a balance error, no fallback
$g = (GhostLines).Count; $f = (FixtureLines).Count
Send "hello fixture one"
$done = WaitGhost $g "request done|request failed" 20
Note "renderer: $((Since $g) -join ' | ')"
$ghostCalls = @(FixtureLines | Select-Object -Skip $f | Where-Object { $_ -match '"kind":"ghost"' })
Check "G4.balance-error" ($done -match "Insufficient balance") "$done"
Check "G4.no-fallback" ($ghostCalls.Count -eq 1 -and $ghostCalls[0] -match '"model":"broke"') "ghost fixture calls: $($ghostCalls -join ' | ')"
OpenGhostSettings
$status = LastResult
Shot "g4-settings-balance-status.png"
Check "G4.actionable-status" ($status -match "Top up") "Settings 'Last result': $status"

# ---------------------------------------------------------------- G2 invalid value, explicit model, nondefault values
$storeBefore = Store
Ui -Action click -Name "Suggestion model*" -Type Button | Out-Null
Ui -Action click -Name "Explicit model" -Type ListItem | Out-Null
Ui -Action click -Name "Explicit model" -Type Edit | Out-Null
Ui -Action keys -Keys "not a model{ENTER}" | Out-Null
Start-Sleep -Milliseconds 600
$t = Tree; $i = ($t | Select-String "Edit 'Explicit model'").LineNumber; $err = $t[$i].Trim()
Shot "g2-invalid-rejected.png"
Check "G2.reject-invalid" (($err -match "provider/model") -and ((Store) -eq $storeBefore)) "message: $err; store unchanged: $((Store) -eq $storeBefore)"
Ui -Action click -Name "Explicit model" -Type Edit | Out-Null
Ui -Action keys -Keys "^a{BACKSPACE}fixture/ok{ENTER}" | Out-Null
Ui -Action click -Name "Minimum interval*" -Type Button | Out-Null
Ui -Action click -Name "10 seconds" -Type ListItem | Out-Null
Ui -Action click -Name "Maximum length*" -Type Button | Out-Null
Ui -Action click -Name "160 characters" -Type ListItem | Out-Null
Start-Sleep -Milliseconds 600
$saved = Store | ConvertFrom-Json
Shot "g2-saved-explicit-10s.png"
Check "G2.save" ($saved.modelMode -eq "explicit" -and $saved.model -eq "fixture/ok" -and $saved.intervalSeconds -eq 10 -and $saved.maxChars -eq 160 -and $saved.enabled) "store: $(Store); effective: $(Effective)"
Check "G2.config-unchanged-after-save" ((Sha $cfg) -eq $cfgBefore) "scratch config $(Sha $cfg)"
BackToApp

# ---------------------------------------------------------------- G4a recovery, accept with Tab and Right
$g = (GhostLines).Count; $f = (FixtureLines).Count
Ui -Action click -Name "Prompt" -Type Edit | Out-Null
Ui -Action keys -Keys "^+g" | Out-Null
$done = WaitGhost $g "request done|request failed" 15
Shot "g4-ghost-visible.png"
Check "G4.recovered" ($done -match "outcome=ok .*model=fixture/ok") "$done"
$chat = @(FixtureLines | Where-Object { $_ -match '"kind":"chat"' }).Count
Ui -Action keys -Keys "{TAB}" | Out-Null
Start-Sleep -Milliseconds 700
$v = Value "Prompt" "Edit"
Shot "g4-tab-inserted.png"
Check "G4.tab-inserts" ($v -eq "run the fixture tests again") "composer after Tab: '$v'"
Ui -Action keys -Keys " now" | Out-Null
Start-Sleep -Milliseconds 400
$v = Value "Prompt" "Edit"
Check "G4.editable-not-sent" ($v -eq "run the fixture tests again now" -and @(FixtureLines | Where-Object { $_ -match '"kind":"chat"' }).Count -eq $chat) "composer after typing: '$v'; chat calls unchanged at $chat"
Ui -Action keys -Keys "^a{BACKSPACE}" | Out-Null
$g = (GhostLines).Count
Ui -Action keys -Keys "^+g" | Out-Null
WaitGhost $g "request done" 15 | Out-Null
Ui -Action keys -Keys "{RIGHT}" | Out-Null
Start-Sleep -Milliseconds 700
$v = Value "Prompt" "Edit"
Check "G4.right-inserts" ($v -eq "run the fixture tests again") "composer after Right: '$v'"
Ui -Action keys -Keys "^a{BACKSPACE}" | Out-Null
$g = (GhostLines).Count
Ui -Action keys -Keys "^+g" | Out-Null
WaitGhost $g "request done" 15 | Out-Null
$accepts = @(GhostLines | Where-Object { $_ -match "\] accept" }).Count
Ui -Action keys -Keys "x" | Out-Null
Ui -Action keys -Keys "{TAB}" | Out-Null
Ui -Action click -Name "Prompt" -Type Edit | Out-Null
Ui -Action keys -Keys "{END}{RIGHT}" | Out-Null
Start-Sleep -Milliseconds 500
$v = Value "Prompt" "Edit"
Check "G4.nonempty-not-consumed" ($v -eq "x" -and @(GhostLines | Where-Object { $_ -match "\] accept" }).Count -eq $accepts) "composer '$v', accepts $accepts"
Ui -Action keys -Keys "^a{BACKSPACE}" | Out-Null
Start-Sleep -Milliseconds 500
Shot "g4-retained-after-clear.png"
Ui -Action click -Name "Search sessions" -Type Button | Out-Null
Ui -Action click -Name "Search sessions" -Type ComboBox | Out-Null
Ui -Action keys -Keys "fx" | Out-Null
Ui -Action keys -Keys "{TAB}" | Out-Null
Ui -Action keys -Keys "{RIGHT}" | Out-Null
Start-Sleep -Milliseconds 500
$field = Value "Search sessions" "ComboBox"
Shot "g4-unrelated-field.png"
Ui -Action keys -Keys "{ESC}" | Out-Null
Start-Sleep -Milliseconds 500
$v = Value "Prompt" "Edit"
Check "G4.unrelated-not-consumed" ($field -eq "fx" -and $v.Trim() -eq "" -and @(GhostLines | Where-Object { $_ -match "\] accept" }).Count -eq $accepts) "search field '$field', composer '$v', accepts $accepts"

# ---------------------------------------------------------------- G4a 10 s interval
Start-Sleep -Seconds 11
$g = (GhostLines).Count; $f = (FixtureLines).Count
$t0 = Get-Date
Send "reply two"
Start-Sleep -Seconds 3
Send "reply three"
Start-Sleep -Seconds 3
Ui -Action click -Name "Home" -Type Button | Out-Null; Note "navigated Home"
Start-Sleep -Seconds 1
Ui -Action click -Name "Fixture session*" | Out-Null; Note "navigated back to the session"
$wait = 12 - ((Get-Date) - $t0).TotalSeconds
if ($wait -gt 0) { Start-Sleep -Milliseconds ([int]($wait * 1000)) }
Send "reply four"
Start-Sleep -Seconds 4
$seq = Since $g
Note "renderer: $($seq -join ' | ')"
$starts = @($seq | Where-Object { $_ -match "request start reason=automatic" })
$skips = @($seq | Where-Object { $_ -match "skip reason=interval" })
$ghostCalls = @(FixtureLines | Select-Object -Skip $f | Where-Object { $_ -match '"kind":"ghost"' })
Check "G4.interval" ($starts.Count -eq 2 -and $skips.Count -ge 1 -and $ghostCalls.Count -eq 2) "automatic starts $($starts.Count), interval skips $($skips.Count), ghost fixture calls $($ghostCalls.Count)"
Shot "g4-interval.png"

# ---------------------------------------------------------------- G4a no session mutation
$sessions = (curl.exe -s -u $pair "$($svc.url)/api/session" | ConvertFrom-Json).data
Check "G4.no-hidden-session" ($sessions.Count -eq 1 -and $sessions[0].model.id -eq "chat" -and $sessions[0].model.providerID -eq "fixture") "sessions $($sessions.Count): $($sessions | ForEach-Object { "$($_.title) model=$($_.model.providerID)/$($_.model.id)" })"

# ---------------------------------------------------------------- G4a completions in a session opened after Ghost subscribed
# Ghost subscribes once per server; a reply in a different session on that server must still count.
Start-Sleep -Seconds 11
Ui -Action click -Name "New session" -Type Button | Out-Null
Note "opened a second session"
Start-Sleep -Seconds 1
$g = (GhostLines).Count; $f = (FixtureLines).Count
Send "reply in a second session"
$done = WaitGhost $g "request done|request failed" 15
$ghostCalls = @(FixtureLines | Select-Object -Skip $f | Where-Object { $_ -match '"kind":"ghost"' })
Note "renderer: $((Since $g) -join ' | ')"
Shot "g4-second-session.png"
Check "G4.session-switch" (($done -match "outcome=ok") -and $ghostCalls.Count -eq 1) "$done; ghost fixture calls $($ghostCalls.Count)"
Ui -Action keys -Keys "^a{BACKSPACE}" | Out-Null
# ---------------------------------------------------------------- G4a disabled means no calls
OpenGhostSettings
Ui -Action click -Name "Enable Ghost" -Type Button | Out-Null
Start-Sleep -Milliseconds 600
Check "G4.disable-saved" (-not (Store | ConvertFrom-Json).enabled) "store: $(Store)"
BackToApp
Start-Sleep -Seconds 11
$g = (GhostLines).Count; $f = (FixtureLines).Count
$accepts = @(GhostLines | Where-Object { $_ -match "\] accept" }).Count
Shot "g4-disabled-composer.png"
Send "reply five while disabled"
Start-Sleep -Seconds 4
Ui -Action click -Name "Prompt" -Type Edit | Out-Null
Ui -Action keys -Keys "^+g" | Out-Null
Ui -Action keys -Keys "{TAB}" | Out-Null
Start-Sleep -Seconds 2
$v = Value "Prompt" "Edit"
$ghostCalls = @(FixtureLines | Select-Object -Skip $f | Where-Object { $_ -match '"kind":"ghost"' })
Note "renderer: $((Since $g) -join ' | ')"
Check "G4.disabled-no-call" ($ghostCalls.Count -eq 0 -and @(GhostLines | Where-Object { $_ -match "\] accept" }).Count -eq $accepts -and $v -notmatch "fixture tests") "ghost fixture calls $($ghostCalls.Count); composer '$v'"
Ui -Action keys -Keys "^a{BACKSPACE}" | Out-Null
OpenGhostSettings
Ui -Action click -Name "Enable Ghost" -Type Button | Out-Null
Start-Sleep -Milliseconds 600
Check "G4.re-enabled" ((Store | ConvertFrom-Json).enabled) "store: $(Store)"

# ---------------------------------------------------------------- G1 reload and disable/re-enable
Ui -Action click -Name "Extensions" -Type TabItem | Out-Null
Ui -Action click -Name "Plugins" -Type TabItem | Out-Null
Start-Sleep -Milliseconds 800
$g = (GhostLines).Count
Ui -Action click -Name "Reload" -Type Button | Out-Null; Note "clicked Extensions > Plugins > Reload"
Start-Sleep -Seconds 6
$seq = @(Since $g)
Note "renderer: $($seq -join ' | ')"
Check "G1.reload" (@($seq | Where-Object { $_ -match "desktop ready" }).Count -eq 1) "after Reload: stopped $(@($seq | Where-Object { $_ -match 'desktop stopped' }).Count), ready $(@($seq | Where-Object { $_ -match 'desktop ready' }).Count)"
OpenSettings | Out-Null
Ui -Action click -Name "Extensions" -Type TabItem | Out-Null
Ui -Action click -Name "Plugins" -Type TabItem | Out-Null
Start-Sleep -Milliseconds 800
$g = (GhostLines).Count
Ui -Action click -Name "opencode-ghost" -Type Button | Out-Null; Note "switched opencode-ghost desktop UI off"
Start-Sleep -Seconds 4
$off = @(Since $g)
$ghostTab = @(Tree | Where-Object { $_ -match "TabItem 'Ghost'" }).Count
Shot "g1-plugin-off.png"
$g2 = (GhostLines).Count
Ui -Action click -Name "opencode-ghost" -Type Button | Out-Null; Note "switched opencode-ghost desktop UI on"
Start-Sleep -Seconds 6
$on = @(Since $g2)
$ghostTabOn = @(Tree | Where-Object { $_ -match "TabItem 'Ghost'" }).Count
Note "renderer off: $($off -join ' | ') ; on: $($on -join ' | ')"
Check "G1.disable" ((@($off | Where-Object { $_ -match "desktop stopped" }).Count -eq 1) -and (@($off | Where-Object { $_ -match "desktop ready" }).Count -eq 0) -and $ghostTab -eq 0) "off: stopped $(@($off | Where-Object { $_ -match 'desktop stopped' }).Count), ready $(@($off | Where-Object { $_ -match 'desktop ready' }).Count), Ghost tab $ghostTab"
Check "G1.re-enable" ((@($on | Where-Object { $_ -match "desktop ready" }).Count -eq 1) -and (@($on | Where-Object { $_ -match "desktop stopped" }).Count -eq 0) -and $ghostTabOn -eq 1) "on: ready $(@($on | Where-Object { $_ -match 'desktop ready' }).Count), stopped $(@($on | Where-Object { $_ -match 'desktop stopped' }).Count), Ghost tab $ghostTabOn"

# ---------------------------------------------------------------- G2 Automatic keeps the inherited override
Ui -Action click -Name "Ghost" -Type TabItem | Out-Null
Start-Sleep -Milliseconds 600
Ui -Action click -Name "Suggestion model*" -Type Button | Out-Null
Ui -Action click -Name "Automatic free model" -Type ListItem | Out-Null
Start-Sleep -Milliseconds 600
$auto = Store | ConvertFrom-Json
$configText = Get-Content $cfg -Raw
Check "G2.automatic" ($auto.modelMode -eq "auto" -and $configText -match '"model": "fixture/broke"' -and (Sha $cfg) -eq $cfgBefore) "store: $(Store); effective: $(Effective); config still has fixture/broke and hash $(Sha $cfg)"

# ---------------------------------------------------------------- G4 Automatic resolution (controlled catalog: small_model fixture/ok)
BackToApp
$g = (GhostLines).Count; $f = (FixtureLines).Count
Ui -Action click -Name "Prompt" -Type Edit | Out-Null
Ui -Action keys -Keys "^a{BACKSPACE}" | Out-Null
Ui -Action keys -Keys "^+g" | Out-Null
$done = WaitGhost $g "request done|request failed" 15
$ghostCalls = @(FixtureLines | Select-Object -Skip $f | Where-Object { $_ -match '"kind":"ghost"' })
Note "renderer: $((Since $g) -join ' | ')"
Check "G4.automatic-resolves" (($done -match "outcome=ok .*model=fixture/ok") -and $ghostCalls.Count -eq 1 -and $ghostCalls[0] -match '"model":"ok"') "$done; ghost fixture calls: $($ghostCalls -join ' | ')"
Ui -Action keys -Keys "^a{BACKSPACE}" | Out-Null
OpenSettings | Out-Null

# ---------------------------------------------------------------- G2 light/dark
$trigger = "System"
foreach ($scheme in "Light", "Dark") {
  Ui -Action click -Name "Appearance" -Type TabItem | Out-Null
  # The colour-scheme select is the first Appearance select; its label is the current scheme.
  Ui -Action click -Name $trigger -Type Button | Out-Null
  Ui -Action click -Name $scheme -Type ListItem | Out-Null
  $trigger = $scheme
  Ui -Action click -Name "Ghost" -Type TabItem | Out-Null
  Start-Sleep -Milliseconds 800
  Shot "g2-ghost-$($scheme.ToLower()).png"
}
Check "G2.light-dark" ((Test-Path (Join-Path $Scratch "g2-ghost-light.png")) -and (Test-Path (Join-Path $Scratch "g2-ghost-dark.png"))) "screenshots g2-ghost-light.png and g2-ghost-dark.png"

# ---------------------------------------------------------------- G2 reopen Desktop
$beforeClose = Store
StopInstance
Note "closed the testing instance; relaunching the same profile"
StartInstance
$afterOpen = Store
OpenGhostSettings
$t = Tree
$ui = @($t | Where-Object { $_ -match "Button '(Minimum interval|Maximum length|Suggestion model)" } | ForEach-Object { $_.Trim() })
Shot "g2-reopened.png"
Check "G2.reopen" ($afterOpen -eq $beforeClose -and ($ui -join " ") -match "10 seconds" -and ($ui -join " ") -match "160 characters" -and ($ui -join " ") -match "Automatic free model") "store after reopen: $afterOpen; page: $($ui -join ' | ')"
$ready = @((GhostLines) | Where-Object { $_ -match "desktop ready" })
Check "G1.cold-start-reopen" ($ready.Count -eq 1) ($ready -join " | ")
Check "G2.config-unchanged" ((Sha $cfg) -eq $cfgBefore) "scratch config before $cfgBefore after $(Sha $cfg)"
StopInstance

# ---------------------------------------------------------------- shared/TUI config untouched
foreach ($f in $sharedFiles) { Check "G4.shared-config $(Split-Path $f -Leaf)" ((Sha $f) -eq $sharedBefore[$f]) "before $($sharedBefore[$f]) after $(Sha $f)" }

# ---------------------------------------------------------------- G4 no compatible automatic model
$script:Inst = "$Scratch-nosmall"
$env:GHOST_FIXTURE_SMALL = "none"; $env:GHOST_FIXTURE_MODEL = "none"
StartInstance
Remove-Item Env:GHOST_FIXTURE_SMALL, Env:GHOST_FIXTURE_MODEL
Note "second profile $(Split-Path $script:Inst -Leaf): no small_model, no inherited Ghost model"
$g = (GhostLines).Count; $f = (FixtureLines).Count
Send "hello fixture without a small model"
$done = WaitGhost $g "request done|request failed" 20
$ghostCalls = @(FixtureLines | Select-Object -Skip $f | Where-Object { $_ -match '"kind":"ghost"' })
Note "renderer: $((Since $g) -join ' | ')"
OpenGhostSettings
$status = LastResult
Shot "g4-no-automatic-model.png"
Check "G4.no-automatic-model" (($done -match "Settings → Ghost") -and $ghostCalls.Count -eq 0 -and $status -match "explicit model") "$done; ghost fixture calls $($ghostCalls.Count); Last result: $status"
StopInstance
$script:Inst = $Scratch

Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match "desktop-fixture-provider" } | ForEach-Object { Stop-Process -Id $_.ProcessId }
Get-ChildItem (Join-Path $Scratch "desktop\logs") -Directory | ForEach-Object { Copy-Item (Join-Path $_.FullName "renderer.log") (Join-Path $Scratch "renderer-$($_.Name).log") -ErrorAction SilentlyContinue }
Note "failures: $($failures.Count)"
foreach ($x in $failures) { Note "  - $x" }
if ($failures.Count -gt 0) { exit 1 }
exit 0
