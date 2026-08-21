#Requires -Version 5.1
# Regression check for electron/services/sandbox-service.ts's embedded
# LAUNCH_SCRIPT: extracts the CURRENT template literal's real runtime value
# (via extract-launch-script.cjs - a naive substring cut mishandles the `"
# escape sequences inside it and silently produces a broken script, which is
# exactly what happened the first time this was written) and confirms the
# result actually opens a real terminal running at genuine Low integrity -
# not just that the bootstrapper exits 0. Re-run this after ANY edit to
# LAUNCH_SCRIPT in sandbox-service.ts.

$ErrorActionPreference = 'Stop'
$cwd = Join-Path $PSScriptRoot 'verify-cwd'
$scriptUnderTest = Join-Path $PSScriptRoot 'verify-launch-script.ps1'
New-Item -ItemType Directory -Force -Path $cwd | Out-Null

Write-Host "Extracting the current LAUNCH_SCRIPT from sandbox-service.ts..."
node (Join-Path $PSScriptRoot 'extract-launch-script.cjs')
if ($LASTEXITCODE -ne 0) { throw "Extraction failed" }

Add-Type -Namespace Verify -Name Native -MemberDefinition @'
[DllImport("kernel32.dll")]
public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

[DllImport("advapi32.dll", SetLastError = true)]
public static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

[DllImport("advapi32.dll", SetLastError = true)]
public static extern bool GetTokenInformation(
    IntPtr TokenHandle, int TokenInformationClass, IntPtr TokenInformation, uint TokenInformationLength, out uint ReturnLength);

[DllImport("kernel32.dll")]
public static extern bool CloseHandle(IntPtr hObject);
'@

$before = @(Get-Process -Name cmd -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)

Write-Host "Launching via the real product script (powershell.exe -File $scriptUnderTest -WorkingDirectory $cwd)..."
# NOT Start-Process -Wait: the bootstrapper launches a NEW CONSOLE child and
# exits immediately itself, but Start-Process -Wait was observed to hang
# waiting on the child console too (likely a job-object association some
# Windows builds apply to newly created consoles) - a direct call returns as
# soon as the quick bootstrapper itself is done, which is what we want here.
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $scriptUnderTest -WorkingDirectory $cwd
if ($LASTEXITCODE -ne 0) {
    Write-Host "FAIL: the bootstrapper script itself exited non-zero ($LASTEXITCODE) - see its output above." -ForegroundColor Red
    exit 1
}

Start-Sleep -Milliseconds 800
$after = @(Get-Process -Name cmd -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
$newPids = $after | Where-Object { $before -notcontains $_ }

if ($newPids.Count -eq 0) {
    Write-Host "FAIL: no new cmd.exe process appeared - the terminal did not launch (or exited immediately, like the DETACHED_PROCESS bug did in the earlier spike)." -ForegroundColor Red
    exit 1
}

$targetPid = $newPids[0]
Write-Host "New cmd.exe process found: PID $targetPid"

$PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
$TOKEN_QUERY = 0x0008
$TokenIntegrityLevel = 25

$hProcess = [Verify.Native]::OpenProcess($PROCESS_QUERY_LIMITED_INFORMATION, $false, $targetPid)
if ($hProcess -eq [IntPtr]::Zero) { throw "OpenProcess failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())" }

[IntPtr]$hToken = [IntPtr]::Zero
if (-not [Verify.Native]::OpenProcessToken($hProcess, $TOKEN_QUERY, [ref]$hToken)) {
    throw "OpenProcessToken failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

[uint32]$needed = 0
[Verify.Native]::GetTokenInformation($hToken, $TokenIntegrityLevel, [IntPtr]::Zero, 0, [ref]$needed) | Out-Null
$buf = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($needed)
try {
    if (-not [Verify.Native]::GetTokenInformation($hToken, $TokenIntegrityLevel, $buf, $needed, [ref]$needed)) {
        throw "GetTokenInformation failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
    }
    $sidPtr = [System.Runtime.InteropServices.Marshal]::ReadIntPtr($buf, 0)
    $sid = New-Object System.Security.Principal.SecurityIdentifier($sidPtr)
    Write-Host "Process $targetPid integrity SID: $sid"

    if ($sid.Value -eq 'S-1-16-4096') {
        Write-Host "PASS: the terminal launched by the real product code is genuinely running at Low integrity." -ForegroundColor Green
    } else {
        Write-Host "FAIL: expected Low integrity (S-1-16-4096), got $sid" -ForegroundColor Red
        exit 1
    }
} finally {
    [System.Runtime.InteropServices.Marshal]::FreeHGlobal($buf)
    [Verify.Native]::CloseHandle($hToken) | Out-Null
    [Verify.Native]::CloseHandle($hProcess) | Out-Null
}

# Clean up - don't leave the spawned terminal lingering.
Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue
Write-Host "Cleaned up (killed PID $targetPid)."
