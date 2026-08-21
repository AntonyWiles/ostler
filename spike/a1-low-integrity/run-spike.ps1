#Requires -Version 5.1
<#
  Phase A0 spike - candidate: Low (Mandatory) Integrity Level, per the
  conversation follow-up to spike/a0-restricted-token (restricted tokens
  worked for simple processes but broke powershell.exe: STATUS_DLL_NOT_FOUND,
  because restricted tokens block BOTH read and write to anything not
  explicitly granted, and real tools touch non-filesystem objects that would
  each need their own grant).

  This candidate is narrower: label the process Low integrity instead of
  restricting its group SIDs at all. Windows Mandatory Integrity Control's
  default rule is "no write-up" - a Low process can still READ everything a
  normal process can (so no KnownDlls/window-station wiring should be
  needed), but cannot WRITE to an object labeled Medium or above unless that
  object is explicitly labeled Low too. Only the process's own slot gets
  labeled Low (see setup.ps1); everything else - sibling slots, the real
  project - stays at the default Medium label, so writes there fail while
  reads still succeed.

  Reuses the DETACHED_PROCESS + redirected-file-handles launch pattern from
  ../a0-restricted-token/run-spike.ps1, which was what got a real console
  process running cleanly under a non-default token in that spike.
#>

$ErrorActionPreference = 'Stop'

$work = Join-Path $PSScriptRoot 'work'
$slotA = Join-Path $work 'slotA'
$slotB = Join-Path $work 'slotB'
$realProject = Join-Path $work 'real-project'
$childScript = Join-Path $PSScriptRoot 'child-test.ps1'
$resultsFile = Join-Path $slotA 'results.txt'

if (-not (Test-Path $slotA)) {
    Write-Host "Run setup.ps1 first." -ForegroundColor Yellow
    exit 1
}

Add-Type -Namespace Spike -Name Native -MemberDefinition @'
[DllImport("advapi32.dll", SetLastError = true)]
public static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

[DllImport("kernel32.dll")]
public static extern IntPtr GetCurrentProcess();

public enum SECURITY_IMPERSONATION_LEVEL { Anonymous, Identification, Impersonation, Delegation }
public enum TOKEN_TYPE { TokenPrimary = 1, TokenImpersonation }

[DllImport("advapi32.dll", SetLastError = true)]
public static extern bool DuplicateTokenEx(
    IntPtr hExistingToken, uint dwDesiredAccess, IntPtr lpTokenAttributes,
    SECURITY_IMPERSONATION_LEVEL ImpersonationLevel, TOKEN_TYPE TokenType, out IntPtr phNewToken);

[StructLayout(LayoutKind.Sequential)]
public struct SID_AND_ATTRIBUTES {
    public IntPtr Sid;
    public uint Attributes;
}

[StructLayout(LayoutKind.Sequential)]
public struct TOKEN_MANDATORY_LABEL {
    public SID_AND_ATTRIBUTES Label;
}

[DllImport("advapi32.dll", SetLastError = true)]
public static extern bool SetTokenInformation(
    IntPtr TokenHandle, int TokenInformationClass, IntPtr TokenInformation, uint TokenInformationLength);

[StructLayout(LayoutKind.Sequential)]
public struct STARTUPINFO {
    public int cb;
    public string lpReserved;
    public string lpDesktop;
    public string lpTitle;
    public int dwX; public int dwY; public int dwXSize; public int dwYSize;
    public int dwXCountChars; public int dwYCountChars;
    public int dwFillAttribute;
    public int dwFlags;
    public short wShowWindow;
    public short cbReserved2;
    public IntPtr lpReserved2;
    public IntPtr hStdInput;
    public IntPtr hStdOutput;
    public IntPtr hStdError;
}

[StructLayout(LayoutKind.Sequential)]
public struct PROCESS_INFORMATION {
    public IntPtr hProcess;
    public IntPtr hThread;
    public int dwProcessId;
    public int dwThreadId;
}

[DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Auto)]
public static extern bool CreateProcessAsUser(
    IntPtr hToken,
    string lpApplicationName,
    System.Text.StringBuilder lpCommandLine,
    IntPtr lpProcessAttributes,
    IntPtr lpThreadAttributes,
    bool bInheritHandles,
    uint dwCreationFlags,
    IntPtr lpEnvironment,
    string lpCurrentDirectory,
    ref STARTUPINFO lpStartupInfo,
    out PROCESS_INFORMATION lpProcessInformation);

[DllImport("kernel32.dll", SetLastError = true)]
public static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

[DllImport("kernel32.dll", SetLastError = true)]
public static extern bool CloseHandle(IntPtr hObject);

[DllImport("kernel32.dll", SetLastError = true)]
public static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

[StructLayout(LayoutKind.Sequential)]
public struct SECURITY_ATTRIBUTES {
    public int nLength;
    public IntPtr lpSecurityDescriptor;
    public bool bInheritHandle;
}

[DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Auto)]
public static extern IntPtr CreateFile(
    string lpFileName, uint dwDesiredAccess, uint dwShareMode,
    ref SECURITY_ATTRIBUTES lpSecurityAttributes, uint dwCreationDisposition,
    uint dwFlagsAndAttributes, IntPtr hTemplateFile);
'@

$TOKEN_ALL_ACCESS = 0xF01FF
$TokenIntegrityLevel = 25  # TOKEN_INFORMATION_CLASS.TokenIntegrityLevel
$SE_GROUP_INTEGRITY = 0x00000020
[uint32]$INFINITE = 4294967295

# --- 1. Duplicate our own token (primary, so it can be used with CreateProcessAsUser). ---
[IntPtr]$hToken = [IntPtr]::Zero
if (-not [Spike.Native]::OpenProcessToken([Spike.Native]::GetCurrentProcess(), $TOKEN_ALL_ACCESS, [ref]$hToken)) {
    throw "OpenProcessToken failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

[IntPtr]$hLowToken = [IntPtr]::Zero
$ok = [Spike.Native]::DuplicateTokenEx(
    $hToken, $TOKEN_ALL_ACCESS, [IntPtr]::Zero,
    [Spike.Native+SECURITY_IMPERSONATION_LEVEL]::Impersonation,
    [Spike.Native+TOKEN_TYPE]::TokenPrimary, [ref]$hLowToken)
if (-not $ok) {
    throw "DuplicateTokenEx failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

# --- 2. Lower the duplicated token's integrity level to Low (S-1-16-4096).
#        Built as one contiguous unmanaged buffer - [Sid pointer][Attributes]
#        [padding][raw SID bytes] - with the Sid pointer pointing at the SID
#        bytes appended right after the header in the SAME allocation. This is
#        the exact idiom native C samples use; going through a managed struct +
#        StructureToPtr for this specific call was hitting ERROR_NOACCESS (998)
#        here, so bypass that and write the buffer directly instead. ---
$lowIlSid = New-Object System.Security.Principal.SecurityIdentifier('S-1-16-4096')
$sidBytes = New-Object byte[] ($lowIlSid.BinaryLength)
$lowIlSid.GetBinaryForm($sidBytes, 0)

$headerSize = 16  # IntPtr (8, x64) + uint (4) padded to 8-byte alignment
$totalSize = $headerSize + $sidBytes.Length
$labelPtr = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($totalSize)
$sidOffset = [IntPtr]::Add($labelPtr, $headerSize)

[System.Runtime.InteropServices.Marshal]::Copy($sidBytes, 0, $sidOffset, $sidBytes.Length)
[System.Runtime.InteropServices.Marshal]::WriteIntPtr($labelPtr, 0, $sidOffset)
[System.Runtime.InteropServices.Marshal]::WriteInt32($labelPtr, 8, $SE_GROUP_INTEGRITY)

$setOk = [Spike.Native]::SetTokenInformation($hLowToken, $TokenIntegrityLevel, $labelPtr, $totalSize)
$setErr = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
if (-not $setOk) {
    throw "SetTokenInformation(TokenIntegrityLevel) failed: $setErr"
}
Write-Host "Token lowered to Low integrity."

# --- 3. Launch child-test.ps1 under the Low-IL token, cwd = slotA, stdout/stderr
#        redirected to real inheritable file handles, DETACHED_PROCESS so no
#        console/conhost.exe is allocated at all (this is what got a real
#        console process running cleanly in the a0 restricted-token spike). ---
if (Test-Path $resultsFile) { Remove-Item $resultsFile }

[uint32]$GENERIC_WRITE = 1073741824
[uint32]$GENERIC_READ = 2147483648
$FILE_SHARE_READ = 0x1
$CREATE_ALWAYS = 2
$OPEN_EXISTING = 3
$FILE_ATTRIBUTE_NORMAL = 0x80
$DETACHED_PROCESS = 0x00000008
$CREATE_NO_WINDOW = 0x08000000
$creationFlags = $CREATE_NO_WINDOW
$STARTF_USESTDHANDLES = 0x100

$inheritableSA = New-Object Spike.Native+SECURITY_ATTRIBUTES
$inheritableSA.nLength = [System.Runtime.InteropServices.Marshal]::SizeOf($inheritableSA)
$inheritableSA.bInheritHandle = $true
$inheritableSA.lpSecurityDescriptor = [IntPtr]::Zero

$hOut = [Spike.Native]::CreateFile($resultsFile, $GENERIC_WRITE, $FILE_SHARE_READ, [ref]$inheritableSA, $CREATE_ALWAYS, $FILE_ATTRIBUTE_NORMAL, [IntPtr]::Zero)
if ($hOut -eq [IntPtr]-1) { throw "CreateFile(results) failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())" }
$hIn = [Spike.Native]::CreateFile('NUL', $GENERIC_READ, $FILE_SHARE_READ, [ref]$inheritableSA, $OPEN_EXISTING, $FILE_ATTRIBUTE_NORMAL, [IntPtr]::Zero)
if ($hIn -eq [IntPtr]-1) { throw "CreateFile(NUL) failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())" }

if ($env:SPIKE_DEBUG_CMD) {
    $directMarker = Join-Path $slotA 'cmd-write-test.txt'
    $appToRun = Join-Path $env:WINDIR 'System32\cmd.exe'
    $childArgs = "/c `"echo cmd wrote this > `"`"$directMarker`"`"`""
} elseif ($env:SPIKE_DEBUG_ECHO) {
    $directMarker = Join-Path $slotA 'direct-write-test.txt'
    $errorMarker = Join-Path $slotA 'error-test.txt'
    $appToRun = (Get-Command powershell.exe).Source
    $childArgs = "-NoProfile -Command `"try { [System.IO.File]::WriteAllText('$directMarker', 'dotnet write worked') } catch { [System.IO.File]::WriteAllText('$errorMarker', `$_.Exception.ToString()) }`""
} else {
    $appToRun = (Get-Command powershell.exe).Source
    $childArgs = "-NoProfile -ExecutionPolicy Bypass -File `"$childScript`" " +
                 "-SlotAPath `"$slotA`" -SlotBPath `"$slotB`" -RealProjectPath `"$realProject`""
}
$fullCmdLine = "`"$appToRun`" $childArgs"
$sb = New-Object System.Text.StringBuilder($fullCmdLine)

$si = New-Object Spike.Native+STARTUPINFO
$si.cb = [System.Runtime.InteropServices.Marshal]::SizeOf($si)
$si.dwFlags = $STARTF_USESTDHANDLES
$si.hStdInput = $hIn
$si.hStdOutput = $hOut
$si.hStdError = $hOut
$pi = New-Object Spike.Native+PROCESS_INFORMATION

$ok = [Spike.Native]::CreateProcessAsUser(
    $hLowToken, $appToRun, $sb, [IntPtr]::Zero, [IntPtr]::Zero, $true,
    $creationFlags, [IntPtr]::Zero, $slotA, [ref]$si, [ref]$pi)

if (-not $ok) {
    $err = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
    throw "CreateProcessAsUser failed (Win32 error $err)."
}

Write-Host "Child process launched (PID $($pi.dwProcessId)), waiting..."
[Spike.Native]::WaitForSingleObject($pi.hProcess, $INFINITE) | Out-Null
[uint32]$exitCode = 0
[Spike.Native]::GetExitCodeProcess($pi.hProcess, [ref]$exitCode) | Out-Null
Write-Host "child exit code: $exitCode"
[Spike.Native]::CloseHandle($pi.hProcess) | Out-Null
[Spike.Native]::CloseHandle($pi.hThread) | Out-Null
[Spike.Native]::CloseHandle($hOut) | Out-Null
[Spike.Native]::CloseHandle($hIn) | Out-Null

# --- 4. Grade the results. ---
Write-Host "`n--- child-test.ps1 output ---"
if (-not (Test-Path $resultsFile)) {
    Write-Host "No results file at $resultsFile - the child process did not run as expected." -ForegroundColor Red
    exit 1
}
$output = Get-Content $resultsFile -Raw
Write-Host $output

$lines = $output -split "`r?`n" | Where-Object { $_ -match '^(PASS|FAIL)\s' }
$fails = $lines | Where-Object { $_ -match '^FAIL' }

Write-Host "`n--- summary ---"
Write-Host "$($lines.Count) checks, $($fails.Count) failed."
if ($fails.Count -eq 0 -and $lines.Count -gt 0) {
    Write-Host "RESULT: Low Integrity Level clears the matrix." -ForegroundColor Green
} else {
    Write-Host "RESULT: Low Integrity Level did NOT clear the matrix - see failures above." -ForegroundColor Red
}

[System.Runtime.InteropServices.Marshal]::FreeHGlobal($labelPtr)
