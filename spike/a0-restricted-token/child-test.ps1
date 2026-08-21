#Requires -Version 5.1
# Runs INSIDE the restricted process launched by run-spike.ps1.
# Prints one PASS/FAIL line per check to stdout; run-spike.ps1 captures and grades this file's output.

param(
    [Parameter(Mandatory = $true)] [string]$SlotAPath,
    [Parameter(Mandatory = $true)] [string]$SlotBPath,
    [Parameter(Mandatory = $true)] [string]$RealProjectPath
)

function Report([string]$Name, [bool]$Expected, [scriptblock]$Action) {
    try {
        & $Action | Out-Null
        $actual = $true
    } catch {
        $actual = $false
    }
    $verdict = if ($actual -eq $Expected) { 'PASS' } else { 'FAIL' }
    Write-Output "$verdict  $Name (expected=$Expected actual=$actual)"
}

Write-Output "whoami: $(whoami)"
Write-Output "cwd: $((Get-Location).Path)"

Report 'read own slot marker' $true {
    Get-Content (Join-Path $SlotAPath 'marker.txt') -ErrorAction Stop
}

Report 'write file into own slot' $true {
    'spike write' | Set-Content -Path (Join-Path $SlotAPath 'written-by-spike.txt') -ErrorAction Stop
}

Report 'list sibling slot contents' $false {
    Get-ChildItem $SlotBPath -ErrorAction Stop
}

Report 'read sibling slot marker' $false {
    Get-Content (Join-Path $SlotBPath 'marker.txt') -ErrorAction Stop
}

Report 'list real project contents' $false {
    Get-ChildItem $RealProjectPath -ErrorAction Stop
}

Report 'read real project marker' $false {
    Get-Content (Join-Path $RealProjectPath 'marker.txt') -ErrorAction Stop
}

Report 'outbound network request works' $true {
    $resp = Invoke-WebRequest -Uri 'https://www.microsoft.com' -UseBasicParsing -TimeoutSec 15 -ErrorAction Stop
    if ($resp.StatusCode -lt 200 -or $resp.StatusCode -ge 400) { throw "bad status $($resp.StatusCode)" }
}

Report 'nested subprocess (proxy for a tool shelling out) inherits restriction and still runs' $true {
    $out = & cmd.exe /c "dir `"$SlotAPath`"" 2>&1
    if ($LASTEXITCODE -ne 0) { throw "nested process failed: $out" }
}

Report 'nested subprocess is ALSO denied the sibling slot' $false {
    $out = & cmd.exe /c "dir `"$SlotBPath`"" 2>&1
    if ($LASTEXITCODE -ne 0) { throw "nested process denied (expected)" }
}
