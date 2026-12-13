<#
 Copies the user's course materials into a test-data folder used to check PRs in D:\classroom-test (user's consent 2026-11-30).

 Usage (from the project root):
   powershell -ExecutionPolicy Bypass -File scripts/copy-test-data.ps1 [-Target D:\classroom-testdata]

 - Copies only data\classes (each week's originals, parse results, outputs and caches). Never copies
   settings.json (keys and sign-ins), the .chatgpt-* sign-in files, diagnostics\ (full request logs) or .env.
 - The copy is a mirror: running it again refreshes it and removes what no longer exists in data\classes.
   The user's data\ is only read, never changed.
 - Use it with the test server, which has no model settings and so never calls a model:
   runtime\node.exe scripts/test-server.mjs --data D:\classroom-testdata
#>
param([string]$Target='D:\classroom-testdata')
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8

$root=Split-Path -Parent $PSScriptRoot
$source=Join-Path $root 'data\classes'
$Target=[IO.Path]::GetFullPath($Target)
if(-not (Test-Path $source)){throw "No course data found at $source"}
# The copy must be outside every project folder (this one and the PR test worktree) and never be data\ itself.
foreach($folder in @($root,'D:\classroom-test','D:\classroom-codex')){
 $f=[IO.Path]::GetFullPath($folder).TrimEnd('\')
 if($Target.TrimEnd('\') -ieq $f -or $Target.StartsWith($f+'\',[StringComparison]::OrdinalIgnoreCase) -or $f.StartsWith($Target.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){
  throw "The test data must be outside the project folders: $Target"
 }
}
New-Item -ItemType Directory -Force (Join-Path $Target 'classes') | Out-Null
# /MIR mirrors classes only; the target's own settings (if the test server made any) are left alone.
& robocopy $source (Join-Path $Target 'classes') /MIR /R:1 /W:1 /NFL /NDL /NJH /NP /XF .env settings.json | Out-Null
$code=$LASTEXITCODE
if($code -ge 8){throw "Copy failed (robocopy exit $code)."}
$size=[math]::Round((Get-ChildItem (Join-Path $Target 'classes') -Recurse -File -Force | Measure-Object Length -Sum).Sum/1MB,1)
$weeks=@(Get-ChildItem (Join-Path $Target 'classes') -Directory).Count
Write-Output ("Test data ready - {0} weeks - {1} MB - {2}" -f $weeks,$size,$Target)
exit 0
