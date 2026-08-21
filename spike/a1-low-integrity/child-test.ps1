#Requires -Version 5.1
# Runs INSIDE the Low-integrity process launched by run-spike.ps1.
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
Write-Output "integrity: $(whoami /groups | Select-String 'Mandatory Level')"

Report 'read own slot marker' $true {
    Get-Content (Join-Path $SlotAPath 'marker.txt') -ErrorAction Stop
}

Report 'write file into own slot (Low-labeled)' $true {
    'spike write' | Set-Content -Path (Join-Path $SlotAPath 'written-by-spike.txt') -ErrorAction Stop
}

Report 'read sibling slot marker (no read-up restriction under MIC)' $true {
    Get-Content (Join-Path $SlotBPath 'marker.txt') -ErrorAction Stop
}

Report 'write into sibling slot (Medium-labeled) is blocked by no-write-up' $false {
    'should not land' | Set-Content -Path (Join-Path $SlotBPath 'written-by-spike.txt') -ErrorAction Stop
}

Report 'read real project marker (no read-up restriction under MIC)' $true {
    Get-Content (Join-Path $RealProjectPath 'marker.txt') -ErrorAction Stop
}

Report 'write into real project (Medium-labeled) is blocked by no-write-up' $false {
    'should not land' | Set-Content -Path (Join-Path $RealProjectPath 'written-by-spike.txt') -ErrorAction Stop
}

Report 'outbound network request works (MIC does not restrict networking)' $true {
    $resp = Invoke-WebRequest -Uri 'https://www.microsoft.com' -UseBasicParsing -TimeoutSec 15 -ErrorAction Stop
    if ($resp.StatusCode -lt 200 -or $resp.StatusCode -ge 400) { throw "bad status $($resp.StatusCode)" }
}

Report 'can bind and listen on a loopback port (proxy for a dev server)' $true {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    try {
        $listener.Start()
    } finally {
        $listener.Stop()
    }
}

Report 'nested subprocess inherits Low integrity and still runs' $true {
    $out = & cmd.exe /c "dir `"$SlotAPath`"" 2>&1
    if ($LASTEXITCODE -ne 0) { throw "nested process failed: $out" }
}

Report 'nested subprocess is ALSO blocked from writing to sibling slot' $false {
    $out = & cmd.exe /c "echo x > `"$SlotBPath\nested-write.txt`"" 2>&1
    if ($LASTEXITCODE -ne 0) { throw "nested write denied (expected)" }
}
