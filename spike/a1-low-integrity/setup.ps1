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

# This environment only grants Modify (not Full Control/WRITE_DAC) by default,
# even to the creating user, so setting a mandatory label (which lives in the
# SACL, not the DACL) needs Full Control granted to ourselves first - this is
# an environment quirk, not part of the Low IL mechanism itself.
$me = "$env:USERDOMAIN\$env:USERNAME"
icacls $slotA /grant "${me}:(OI)(CI)F" | Out-Null

# This is the whole mechanism for candidate: label slotA (and only slotA) Low
# integrity. Mandatory Integrity Control's default rule is "no write-up" - a
# Low-integrity process can still READ slotB/real-project normally (no read
# restriction), but cannot WRITE to them, because they stay at the default
# Medium label. Only slotA, explicitly labeled Low here, accepts writes from
# a Low-integrity process.
icacls $slotA /setintegritylevel '(OI)(CI)L' | Out-Null

Write-Host "Spike workspace created at $root"
Write-Host "  slotA:        $slotA (labeled Low integrity)"
Write-Host "  slotB:        $slotB (default Medium integrity)"
Write-Host "  real-project: $realProject (default Medium integrity)"
