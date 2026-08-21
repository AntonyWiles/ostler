#Requires -Version 5.1
<#
  Phase A0 spike - candidate 1 (restricted token), per docs/proposals/spike-a0-os-enforcement.md.

  What this proves or disproves: that a process launched under a CreateRestrictedToken()
  derivation of the caller's own token, with one extra "slot SID" added to the token's
  restricted-SID list, can be denied filesystem access to everything except a folder that
  explicitly grants that SID access - while keeping normal network access and the ability
  to spawn working subprocesses (both proxies for "a real AI CLI still works").

  Mechanism: Windows access checks against a restricted token require BOTH (a) the normal
  group-SID check to pass, AND (b) a second check using only the token's restricted-SID
  list to pass. (a) passes almost everywhere the human user already has access, since the
  token is still derived from their own logon. (b) only passes where a folder's ACL
  explicitly grants the slot SID access - which by default is nowhere, until we grant it
  on exactly one folder. That gives a default-deny/explicit-allow boundary without having
  to hand-maintain deny lists on every sibling folder.

  No admin rights should be required: per the CreateProcessAsUser documentation, the
  SE_ASSIGNPRIMARYTOKEN privilege is not needed when the token being assigned is a
  restricted version of the calling process's own primary token.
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

[StructLayout(LayoutKind.Sequential)]
public struct SID_AND_ATTRIBUTES {
    public IntPtr Sid;
    public uint Attributes;
}

[DllImport("advapi32.dll", SetLastError = true)]
public static extern bool CreateRestrictedToken(
    IntPtr ExistingTokenHandle,
    uint Flags,
    uint DisableSidCount,
    IntPtr SidsToDisable,
    uint DeletePrivilegeCount,
    IntPtr PrivilegesToDelete,
    uint RestrictedSidCount,
    IntPtr SidsToRestrict,
    out IntPtr NewTokenHandle);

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

[DllImport("user32.dll", SetLastError = true)]
public static extern IntPtr GetProcessWindowStation();

[DllImport("user32.dll", SetLastError = true)]
public static extern IntPtr GetThreadDesktop(uint dwThreadId);

[DllImport("kernel32.dll")]
public static extern uint GetCurrentThreadId();

[DllImport("user32.dll", SetLastError = true)]
public static extern bool GetUserObjectSecurity(
    IntPtr hObj, ref uint pSIRequested, IntPtr pSID, uint nLength, out uint lpnLengthNeeded);

[DllImport("user32.dll", SetLastError = true)]
public static extern bool SetUserObjectSecurity(IntPtr hObj, ref uint pSIRequested, IntPtr pSID);

[DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Auto)]
public static extern bool ConvertSecurityDescriptorToStringSecurityDescriptor(
    IntPtr SecurityDescriptor, uint RequestedStringSDRevision, uint SecurityInformation,
    out IntPtr StringSecurityDescriptor, out uint StringSecurityDescriptorLen);

[DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Auto)]
public static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(
    string StringSecurityDescriptor, uint StringSDRevision,
    out IntPtr SecurityDescriptor, out uint SecurityDescriptorSize);
'@

$TOKEN_ALL_ACCESS = 0xF01FF
$CREATE_NO_WINDOW = 0x08000000
[uint32]$INFINITE = 4294967295

# --- 1. Mint a slot SID that has never been used before; it doesn't need to correspond
#        to a real account for it to work as a restricted-SID/ACL target. ---
$rand = New-Object System.Random
$sidString = "S-1-5-21-$($rand.Next(100000,999999))-$($rand.Next(100000,999999))-$($rand.Next(100000,999999))-9001"
$slotSid = New-Object System.Security.Principal.SecurityIdentifier($sidString)
Write-Host "Minted slot SID: $sidString"

$sidBytes = New-Object byte[] ($slotSid.BinaryLength)
$slotSid.GetBinaryForm($sidBytes, 0)
$sidHandle = [System.Runtime.InteropServices.GCHandle]::Alloc($sidBytes, [System.Runtime.InteropServices.GCHandleType]::Pinned)
$sidPtr = $sidHandle.AddrOfPinnedObject()

# The restricted-SID list is EXACTLY the SIDs passed here - nothing is implicitly
# included. Without "Everyone" in the list too, check (b) (see header comment) fails
# even for reading System32 binaries, so the restricted process can't launch anything
# at all. Everyone still only grants access where a resource's own ACL already allows
# it (system/tool paths), never inside another slot or the real project, which live
# under the user's own profile and don't grant Everyone access by default.
$everyoneSid = New-Object System.Security.Principal.SecurityIdentifier(
    [System.Security.Principal.WellKnownSidType]::WorldSid, $null)
$everyoneBytes = New-Object byte[] ($everyoneSid.BinaryLength)
$everyoneSid.GetBinaryForm($everyoneBytes, 0)
$everyoneHandle = [System.Runtime.InteropServices.GCHandle]::Alloc($everyoneBytes, [System.Runtime.InteropServices.GCHandleType]::Pinned)
$everyonePtr = $everyoneHandle.AddrOfPinnedObject()

$structSize = [System.Runtime.InteropServices.Marshal]::SizeOf([type]'Spike.Native+SID_AND_ATTRIBUTES')
$sidArrayPtr = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($structSize * 2)

$slotEntry = New-Object Spike.Native+SID_AND_ATTRIBUTES
$slotEntry.Sid = $sidPtr
$slotEntry.Attributes = 0
[System.Runtime.InteropServices.Marshal]::StructureToPtr($slotEntry, $sidArrayPtr, $false)

$everyoneEntry = New-Object Spike.Native+SID_AND_ATTRIBUTES
$everyoneEntry.Sid = $everyonePtr
$everyoneEntry.Attributes = 0
$secondSlot = [IntPtr]::Add($sidArrayPtr, $structSize)
[System.Runtime.InteropServices.Marshal]::StructureToPtr($everyoneEntry, $secondSlot, $false)

# --- 2. Grant that SID access to slotA only. Nothing else on the machine mentions it,
#        so the restricted-SID double-check fails everywhere else by default.
#        icacls insists on resolving the SID to an account name first and refuses an
#        unregistered synthetic SID ("no mapping between account names and security IDs
#        was done") - that's a real finding, not a spike bug, so we go around it via
#        .NET's FileSystemAccessRule, which sets the ACE by raw SID with no resolution. ---
$dirInfo = New-Object System.IO.DirectoryInfo($slotA)
$acl = $dirInfo.GetAccessControl()
$rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
    $slotSid, [System.Security.AccessControl.FileSystemRights]::FullControl,
    ([System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit),
    [System.Security.AccessControl.PropagationFlags]::None,
    [System.Security.AccessControl.AccessControlType]::Allow)
$acl.AddAccessRule($rule)
$dirInfo.SetAccessControl($acl)
Write-Host "Granted $sidString full control on $slotA (nowhere else)."

# --- 3. Duplicate + restrict our own token. ---
[IntPtr]$hToken = [IntPtr]::Zero
if (-not [Spike.Native]::OpenProcessToken([Spike.Native]::GetCurrentProcess(), $TOKEN_ALL_ACCESS, [ref]$hToken)) {
    throw "OpenProcessToken failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

[IntPtr]$hRestricted = [IntPtr]::Zero
$ok = [Spike.Native]::CreateRestrictedToken(
    $hToken, 0, 0, [IntPtr]::Zero, 0, [IntPtr]::Zero, 2, $sidArrayPtr, [ref]$hRestricted)
if (-not $ok) {
    throw "CreateRestrictedToken failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}
Write-Host "Restricted token created."

function Grant-UserObjectAccess([IntPtr]$ObjHandle, [string]$Sid) {
    $DACL_SECURITY_INFORMATION = [uint32]4
    $needed = 0
    [Spike.Native]::GetUserObjectSecurity($ObjHandle, [ref]$DACL_SECURITY_INFORMATION, [IntPtr]::Zero, 0, [ref]$needed) | Out-Null
    $buf = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($needed)
    try {
        if (-not [Spike.Native]::GetUserObjectSecurity($ObjHandle, [ref]$DACL_SECURITY_INFORMATION, $buf, $needed, [ref]$needed)) {
            throw "GetUserObjectSecurity failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
        }
        [IntPtr]$sddlPtr = [IntPtr]::Zero
        [uint32]$sddlLen = 0
        if (-not [Spike.Native]::ConvertSecurityDescriptorToStringSecurityDescriptor($buf, 1, $DACL_SECURITY_INFORMATION, [ref]$sddlPtr, [ref]$sddlLen)) {
            throw "ConvertSecurityDescriptorToStringSecurityDescriptor failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
        }
        $sddl = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($sddlPtr)
        $newSddl = "$sddl(A;;GA;;;$Sid)"

        [IntPtr]$newPsd = [IntPtr]::Zero
        [uint32]$newLen = 0
        if (-not [Spike.Native]::ConvertStringSecurityDescriptorToSecurityDescriptor($newSddl, 1, [ref]$newPsd, [ref]$newLen)) {
            throw "ConvertStringSecurityDescriptorToSecurityDescriptor failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
        }
        if (-not [Spike.Native]::SetUserObjectSecurity($ObjHandle, [ref]$DACL_SECURITY_INFORMATION, $newPsd)) {
            throw "SetUserObjectSecurity failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
        }
    } finally {
        [System.Runtime.InteropServices.Marshal]::FreeHGlobal($buf)
    }
}

# Console subsystem processes (cmd.exe, powershell.exe) fail to initialize under a
# restricted token (STATUS_DLL_INIT_FAILED) unless the token's SID is also granted
# access to the window station and desktop objects - these are separate USER-object
# ACLs, not filesystem ACLs, and both have to be updated for a console app to launch.
Grant-UserObjectAccess ([Spike.Native]::GetProcessWindowStation()) $sidString
Grant-UserObjectAccess ([Spike.Native]::GetThreadDesktop([Spike.Native]::GetCurrentThreadId())) $sidString
Write-Host "Granted $sidString access to the window station and desktop."

# --- 4. Launch child-test.ps1 under the restricted token, cwd = slotA, stdout/stderr
#        redirected straight to real (inheritable) file handles. DETACHED_PROCESS means
#        no console/conhost.exe is ever allocated for this process at all, which sidesteps
#        conhost hitting the same window-station/desktop access problem a step further
#        upstream - a cleaner fix than granting yet more USER-object ACEs. ---
if (Test-Path $resultsFile) { Remove-Item $resultsFile }

[uint32]$GENERIC_WRITE = 1073741824
[uint32]$GENERIC_READ = 2147483648
$FILE_SHARE_READ = 0x1
$CREATE_ALWAYS = 2
$OPEN_EXISTING = 3
$FILE_ATTRIBUTE_NORMAL = 0x80
$DETACHED_PROCESS = 0x00000008
$STARTF_USESTDHANDLES = 0x100

$inheritableSA = New-Object Spike.Native+SECURITY_ATTRIBUTES
$inheritableSA.nLength = [System.Runtime.InteropServices.Marshal]::SizeOf($inheritableSA)
$inheritableSA.bInheritHandle = $true
$inheritableSA.lpSecurityDescriptor = [IntPtr]::Zero

$hOut = [Spike.Native]::CreateFile($resultsFile, $GENERIC_WRITE, $FILE_SHARE_READ, [ref]$inheritableSA, $CREATE_ALWAYS, $FILE_ATTRIBUTE_NORMAL, [IntPtr]::Zero)
if ($hOut -eq [IntPtr]-1) { throw "CreateFile(results) failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())" }
$hIn = [Spike.Native]::CreateFile('NUL', $GENERIC_READ, $FILE_SHARE_READ, [ref]$inheritableSA, $OPEN_EXISTING, $FILE_ATTRIBUTE_NORMAL, [IntPtr]::Zero)
if ($hIn -eq [IntPtr]-1) { throw "CreateFile(NUL) failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())" }

if ($env:SPIKE_DEBUG_BARE_CMD) {
    $childArgs = "/c `"echo debug-ok`""
    $appToRun = Join-Path $env:WINDIR 'System32\cmd.exe'
} else {
    $childArgs = "-NoProfile -ExecutionPolicy Bypass -File `"$childScript`" " +
                 "-SlotAPath `"$slotA`" -SlotBPath `"$slotB`" -RealProjectPath `"$realProject`""
    $appToRun = (Get-Command powershell.exe).Source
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
    $hRestricted, $appToRun, $sb, [IntPtr]::Zero, [IntPtr]::Zero, $true,
    $DETACHED_PROCESS, [IntPtr]::Zero, $slotA, [ref]$si, [ref]$pi)

if (-not $ok) {
    $err = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
    throw "CreateProcessAsUser failed (Win32 error $err). If this is ERROR_PRIVILEGE_NOT_HELD (1314), the no-admin-needed assumption for candidate 1 did not hold on this machine/OS build - that is itself a valid, useful finding."
}

Write-Host "Child process launched (PID $($pi.dwProcessId)), waiting..."
$waitResult = [Spike.Native]::WaitForSingleObject($pi.hProcess, $INFINITE)
[uint32]$exitCode = 0
[Spike.Native]::GetExitCodeProcess($pi.hProcess, [ref]$exitCode) | Out-Null
Write-Host "wait result: $waitResult, cmd.exe exit code: $exitCode"
[Spike.Native]::CloseHandle($pi.hProcess) | Out-Null
[Spike.Native]::CloseHandle($pi.hThread) | Out-Null
[Spike.Native]::CloseHandle($hOut) | Out-Null
[Spike.Native]::CloseHandle($hIn) | Out-Null

# --- 5. Grade the results. ---
Write-Host "`n--- child-test.ps1 output ---"
if (-not (Test-Path $resultsFile)) {
    Write-Host "No results file at $resultsFile - the child process chain did not run as expected." -ForegroundColor Red
    exit 1
}
$output = Get-Content $resultsFile -Raw
Write-Host $output

$lines = $output -split "`r?`n" | Where-Object { $_ -match '^(PASS|FAIL)\s' }
$fails = $lines | Where-Object { $_ -match '^FAIL' }

Write-Host "`n--- summary ---"
Write-Host "$($lines.Count) checks, $($fails.Count) failed."
if ($fails.Count -eq 0 -and $lines.Count -gt 0) {
    Write-Host "RESULT: candidate 1 (restricted token) clears the matrix." -ForegroundColor Green
} else {
    Write-Host "RESULT: candidate 1 did NOT clear the matrix - see failures above." -ForegroundColor Red
}

[System.Runtime.InteropServices.Marshal]::FreeHGlobal($sidArrayPtr)
$sidHandle.Free()
$everyoneHandle.Free()
