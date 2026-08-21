[CmdletBinding()]
param(
    [string]$TargetRoot,
    [string]$DataRoot,
    [switch]$StartWatcher,
    [switch]$StartApi,
    [ValidateSet('Prompt', 'Keep', 'Merge', 'Replace')]
    [string]$AgentsMdMode = 'Prompt'
)

$ErrorActionPreference = 'Stop'
$sourceRoot = $PSScriptRoot
if (-not $TargetRoot) { $TargetRoot = Read-Host 'Target project root (blank = current directory)'; if (-not $TargetRoot) { $TargetRoot = (Get-Location).Path } }
$target = [System.IO.Path]::GetFullPath($TargetRoot)
if (-not (Test-Path -LiteralPath $target -PathType Container)) { throw "Target directory does not exist: $target" }
$defaultDataRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'AgentCollabHarness'
if (-not $DataRoot) { $DataRoot = Read-Host "Harness data directory (blank = $defaultDataRoot)"; if (-not $DataRoot) { $DataRoot = $defaultDataRoot } }
$DataRoot = [System.IO.Path]::GetFullPath($DataRoot)
New-Item -ItemType Directory -Force -Path $DataRoot | Out-Null
$runtime = Join-Path $target '.agent-harness'
New-Item -ItemType Directory -Force -Path $runtime | Out-Null
Copy-Item (Join-Path $sourceRoot 'runtime\harness.py') (Join-Path $runtime 'harness.py') -Force
Copy-Item (Join-Path $sourceRoot 'templates\AGENT_HARNESS.md') (Join-Path $runtime 'AGENT_HARNESS.md') -Force
Set-Content -LiteralPath (Join-Path $runtime 'data-root.txt') -Value $DataRoot -NoNewline

$agentsFile = Join-Path $target 'AGENTS.md'; $template = Get-Content (Join-Path $sourceRoot 'templates\AGENTS.md') -Raw
$start='<!-- agent-harness:begin -->'; $end='<!-- agent-harness:end -->'; $block="$start`n$template`n$end`n"; $ignoreAgents=$false
if (Test-Path $agentsFile) {
    if ($AgentsMdMode -eq 'Prompt') { switch -Regex (Read-Host 'Existing AGENTS.md: [K]eep (default), [M]erge, or [R]eplace with backup') { '^m' {$AgentsMdMode='Merge'} '^r' {$AgentsMdMode='Replace'} default {$AgentsMdMode='Keep'} } }
    if ($AgentsMdMode -eq 'Merge') { $current=Get-Content $agentsFile -Raw; $pattern='(?s)<!-- agent-harness:begin -->.*?<!-- agent-harness:end -->\s*'; if ($current -match $pattern) {$current=[regex]::Replace($current,$pattern,$block)} else {$current=$current.TrimEnd()+"`n`n"+$block}; Set-Content $agentsFile -Value $current -NoNewline }
    elseif ($AgentsMdMode -eq 'Replace') { Copy-Item $agentsFile "$agentsFile.agent-harness-backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"; Set-Content $agentsFile -Value $template -NoNewline; $ignoreAgents=$true }
} else { Set-Content $agentsFile -Value $template -NoNewline; $ignoreAgents=$true }

$ignore = Join-Path $target '.gitignore'; $entries=@('.agent-harness/','temp-agents/'); if($ignoreAgents){$entries+=@('AGENTS.md','AGENTS.md.agent-harness-backup-*')}; $existing=if(Test-Path $ignore){Get-Content $ignore -Raw}else{''}; $missing=$entries|Where-Object{$existing -notmatch [regex]::Escape($_)}; if($missing){Add-Content $ignore -Value (("`n# Agent Collaboration Harness runtime`n")+($missing -join "`n")+"`n")}

Push-Location $target
try {
    $saved=$ErrorActionPreference; $ErrorActionPreference='Continue'; & git rev-parse --is-inside-work-tree 2>$null|Out-Null; $hasGit=$LASTEXITCODE -eq 0; $ErrorActionPreference=$saved
    if(-not $hasGit){& git init; if($LASTEXITCODE -ne 0){throw 'Could not initialize Git.'}}
    python .agent-harness/harness.py init
    $watch=$StartWatcher.IsPresent; $api=$StartApi.IsPresent
    if(-not $PSBoundParameters.ContainsKey('StartWatcher')){$watch=[bool]((Read-Host 'Start watcher now? (y/N)') -match '^(y|yes)$')}
    if(-not $PSBoundParameters.ContainsKey('StartApi')){$api=[bool]((Read-Host 'Start status API now? (y/N)') -match '^(y|yes)$')}
    if($watch){Start-Process -WindowStyle Hidden python -ArgumentList '.agent-harness/harness.py','watch' -WorkingDirectory $target}
    if($api){Start-Process -WindowStyle Hidden python -ArgumentList '.agent-harness/harness.py','serve','--port','8742' -WorkingDirectory $target}
} finally {Pop-Location}
Write-Host "Installed Agent Collaboration Harness in $target with live data in $DataRoot"
