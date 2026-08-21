#Requires -Version 5.1
# Builds the throwaway directory layout the spike runs its checks against.
# Nothing here touches the real Nexus repo or product code.

$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot 'work'

if (Test-Path $root) {
    Remove-Item -Recurse -Force $root
}

$slotA = Join-Path $root 'slotA'
$slotB = Join-Path $root 'slotB'
$realProject = Join-Path $root 'real-project'

New-Item -ItemType Directory -Force -Path $slotA, $slotB, $realProject | Out-Null

'slotA marker'        | Set-Content -Path (Join-Path $slotA 'marker.txt')
'slotB marker'        | Set-Content -Path (Join-Path $slotB 'marker.txt')
'real project marker' | Set-Content -Path (Join-Path $realProject 'marker.txt')

Write-Host "Spike workspace created at $root"
Write-Host "  slotA:        $slotA"
Write-Host "  slotB:        $slotB"
Write-Host "  real-project: $realProject"
