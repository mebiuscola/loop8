<#
 Runs Codex once for a task of the "Claude plans and reviews, Codex builds" workflow (docs/tasks/README.md).

 Usage (from the project root):
   powershell -ExecutionPolicy Bypass -File scripts/codex-run.ps1 -Prompt <prompt file> [-Resume <session id>] [-ReadOnly] [-Worktree D:\classroom-codex] [-Job <folder>] [-Model gpt-6.2-sol] [-Effort high] [-TestData D:\classroom-testdata]

 - The prompt is passed through standard input (resume has a command-line parsing bug otherwise).
 - Codex works only inside its own working folder (a git worktree without data/), with its sandbox on:
   workspace-write, or read-only with -ReadOnly (for plans and reviews).
 - Each run keeps, in the job folder (default: the system temp folder, codex-jobs\<time>):
   prompt.md, events.jsonl (Codex's event log), stderr.log, last-run.md (Codex's final report) and
   job.json (session id for -Resume, exit code, times, files changed in the working folder).
#>
param(
 [Parameter(Mandatory=$true)][string]$Prompt,
 [string]$Resume='',
 [switch]$ReadOnly,
 [string]$Worktree='D:\classroom-codex',
 [string]$Job='',
 [string]$Model='',
 [string]$Effort='',
 [string]$TestData=''
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8

$Prompt=(Resolve-Path $Prompt).Path
if(-not (Test-Path (Join-Path $Worktree '.git'))){throw "Codex working folder not found: $Worktree"}
if(-not $Job){$Job=Join-Path ([IO.Path]::GetTempPath()) ('codex-jobs\'+(Get-Date -Format 'yyyyMMdd-HHmmss'))}
New-Item -ItemType Directory -Force $Job | Out-Null
Copy-Item $Prompt (Join-Path $Job 'prompt.md')

$sandbox=if($ReadOnly){'read-only'}else{'workspace-write'}
# The npm launcher by full path: a child process may not have the npm folder on its PATH.
$codex=(Get-Command 'codex.cmd' -ErrorAction SilentlyContinue).Source
if(-not $codex){$codex=Join-Path $env:APPDATA 'npm\codex.cmd'}
if(-not (Test-Path $codex)){throw "Codex CLI not found (npm install -g @openai/codex)."}
# The launcher runs the system Node.js, which the child process may not find either.
$node=(Get-Command 'node.exe' -ErrorAction SilentlyContinue).Source
if(-not $node){$node=Join-Path $env:ProgramFiles 'nodejs\node.exe'}
if(-not (Test-Path $node)){throw "Node.js not found (needed by the Codex CLI)."}
$env:Path=(Split-Path $node)+';'+(Split-Path $codex)+';'+$env:Path
$codexArgs=@('exec')
if($Resume){$codexArgs+=@('resume',$Resume)}
# Model and reasoning level go through -c, which both a new run and resume accept.
if($Model){$codexArgs+=@('-c',"model=$Model")}
if($Effort){$codexArgs+=@('-c',"model_reasoning_effort=$Effort")}
# The copy of the course materials (scripts/copy-test-data.ps1): writable for the test server, outside the worktree.
if($TestData){
 $TestData=[IO.Path]::GetFullPath($TestData)
 if(-not (Test-Path (Join-Path $TestData 'classes'))){throw "Test data not found: $TestData (run scripts/copy-test-data.ps1 first)."}
 if($TestData -ieq [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $PSScriptRoot) 'data'))){throw 'Codex may use the copy, never data\ itself.'}
 $codexArgs+=@('-c',("sandbox_workspace_write.writable_roots=['"+($TestData -replace '\\','/')+"']"))
}
$codexArgs+=@('-c',"sandbox_mode=$sandbox",'--json','-o',('"'+(Join-Path $Job 'last-run.md')+'"'),'-')

$started=Get-Date
$process=Start-Process -FilePath $codex -ArgumentList $codexArgs -WorkingDirectory $Worktree -NoNewWindow -Wait -PassThru `
 -RedirectStandardInput $Prompt -RedirectStandardOutput (Join-Path $Job 'events.jsonl') -RedirectStandardError (Join-Path $Job 'stderr.log')
$finished=Get-Date

$events=Get-Content -Raw -Encoding UTF8 (Join-Path $Job 'events.jsonl') -ErrorAction SilentlyContinue
$session=$Resume
if($events -and $events -match '"thread_id"\s*:\s*"([^"]+)"'){$session=$Matches[1]}
$changed=@(& git -C $Worktree status --porcelain | ForEach-Object { $_.Substring(3) })
$branch=[string](& git -C $Worktree branch --show-current)
if(-not $branch){$branch='(detached)'}

$summary=[ordered]@{
 session=$session; exitCode=$process.ExitCode; sandbox=$sandbox; resumed=[bool]$Resume
 worktree=$Worktree; branch=$branch; started=$started.ToString('o'); finished=$finished.ToString('o')
 minutes=[math]::Round(($finished-$started).TotalMinutes,1); changedFiles=$changed
}
$summary | ConvertTo-Json -Depth 3 | Set-Content -Encoding UTF8 (Join-Path $Job 'job.json')
Write-Output ("Codex finished - exit {0} - {1} min - session {2} - {3} files changed - job {4}" -f $process.ExitCode,$summary.minutes,$session,$changed.Count,$Job)
exit $process.ExitCode
