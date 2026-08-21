[CmdletBinding()]
param()
$ErrorActionPreference='Stop'; $root=Split-Path -Parent $PSScriptRoot; $out=Join-Path (Split-Path -Parent (Split-Path -Parent $root)) 'dist\agent-harness'
Push-Location $root
try {
  & python -m PyInstaller --noconfirm --clean --onefile --name AgentCollabInstaller --add-data "$(Join-Path $root 'deploy.ps1');." --add-data "$(Join-Path $root 'runtime');runtime" --add-data "$(Join-Path $root 'templates');templates" --distpath $out --workpath (Join-Path $root 'build') --specpath (Join-Path $root 'build') packaging\portable_installer.py
  if($LASTEXITCODE -ne 0){throw 'PyInstaller failed.'}
} finally {Pop-Location}
Write-Host "Built $out\AgentCollabInstaller.exe"
