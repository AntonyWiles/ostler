import { execFile, spawn } from 'child_process'
import { promisify } from 'util'
import * as fs from 'fs'
import * as path from 'path'

const execFileAsync = promisify(execFile)

/**
 * Windows-only OS-level write boundary for agent session workspaces, using
 * Mandatory Integrity Control. A folder labeled Low integrity can still be
 * READ by any normal (Medium) process - MIC only restricts writes - but a
 * process that is itself running at Low integrity can only WRITE inside
 * folders also labeled Low. Everything else (sibling session workspaces, the
 * real project) stays at the default Medium label and rejects writes from a
 * Low-integrity process with a genuine Access Denied.
 *
 * Mechanism proven in docs/proposals/spike-a1-low-integrity.md - this module
 * is the product-code version of that spike's run-spike.ps1, adapted to
 * launch a normal *visible* interactive terminal (CREATE_NEW_CONSOLE) rather
 * than the spike's hidden/redirected test process.
 */
export const isSandboxSupported = process.platform === 'win32'

async function grantSelfFullControl(targetPath: string): Promise<void> {
  const domain = process.env.USERDOMAIN
  const user = process.env.USERNAME
  if (!domain || !user) throw new Error('Could not determine the current Windows account')
  // This environment's default folder permissions can be Modify-only (no
  // WRITE_DAC), which blocks setting a mandatory label - it lives in the
  // object's SACL, not its DACL. Grant Full Control to self first; harmless
  // no-op if the account already has it.
  await execFileAsync('icacls', [targetPath, '/grant', `${domain}\\${user}:(OI)(CI)F`])
}

/**
 * Labels `targetPath` (and everything created under it) Low integrity.
 * Best-effort by design: a workspace is fully usable without this label, it
 * just means the write boundary isn't active for it. Callers should log
 * failures rather than treat them as fatal to session creation.
 */
export async function labelPathLowIntegrity(targetPath: string): Promise<void> {
  if (!isSandboxSupported) return
  await grantSelfFullControl(targetPath)
  await execFileAsync('icacls', [targetPath, '/setintegritylevel', '(OI)(CI)L'])
}

/** True if `targetPath` currently carries a Low integrity mandatory label. */
export async function isPathLowIntegrity(targetPath: string): Promise<boolean> {
  if (!isSandboxSupported) return false
  try {
    const { stdout } = await execFileAsync('icacls', [targetPath])
    return /Mandatory Label\\Low Mandatory Level/i.test(stdout)
  } catch {
    return false
  }
}

// Duplicates the caller's own token, lowers the duplicate to Low integrity,
// and launches a new visible console (cmd.exe) with it, cwd set to whatever
// the script is given. See spike/a1-low-integrity/run-spike.ps1 for the
// version of this that was actually tested end to end; the only behavioral
// difference here is CREATE_NEW_CONSOLE (a real, visible, interactive
// window) instead of the spike's CREATE_NO_WINDOW + redirected handles
// (a hidden process whose output the test harness could capture).
const LAUNCH_SCRIPT = `#Requires -Version 5.1
param(
    [Parameter(Mandatory = $true)] [string]$WorkingDirectory
)
$ErrorActionPreference = 'Stop'

Add-Type -Namespace NexusSandbox -Name Native -MemberDefinition @'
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
    IntPtr hToken, string lpApplicationName, System.Text.StringBuilder lpCommandLine,
    IntPtr lpProcessAttributes, IntPtr lpThreadAttributes, bool bInheritHandles,
    uint dwCreationFlags, IntPtr lpEnvironment, string lpCurrentDirectory,
    ref STARTUPINFO lpStartupInfo, out PROCESS_INFORMATION lpProcessInformation);

[DllImport("kernel32.dll", SetLastError = true)]
public static extern bool CloseHandle(IntPtr hObject);
'@

$TOKEN_ALL_ACCESS = 0xF01FF
$TokenIntegrityLevel = 25
$SE_GROUP_INTEGRITY = 0x00000020
$CREATE_NEW_CONSOLE = 0x00000010

[IntPtr]$hToken = [IntPtr]::Zero
if (-not [NexusSandbox.Native]::OpenProcessToken([NexusSandbox.Native]::GetCurrentProcess(), $TOKEN_ALL_ACCESS, [ref]$hToken)) {
    throw "OpenProcessToken failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

[IntPtr]$hLowToken = [IntPtr]::Zero
$dup = [NexusSandbox.Native]::DuplicateTokenEx(
    $hToken, $TOKEN_ALL_ACCESS, [IntPtr]::Zero,
    [NexusSandbox.Native+SECURITY_IMPERSONATION_LEVEL]::Impersonation,
    [NexusSandbox.Native+TOKEN_TYPE]::TokenPrimary, [ref]$hLowToken)
if (-not $dup) {
    throw "DuplicateTokenEx failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

$lowIlSid = New-Object System.Security.Principal.SecurityIdentifier('S-1-16-4096')
$sidBytes = New-Object byte[] ($lowIlSid.BinaryLength)
$lowIlSid.GetBinaryForm($sidBytes, 0)
$headerSize = 16
$totalSize = $headerSize + $sidBytes.Length
$labelPtr = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($totalSize)
$sidOffset = [IntPtr]::Add($labelPtr, $headerSize)
[System.Runtime.InteropServices.Marshal]::Copy($sidBytes, 0, $sidOffset, $sidBytes.Length)
[System.Runtime.InteropServices.Marshal]::WriteIntPtr($labelPtr, 0, $sidOffset)
[System.Runtime.InteropServices.Marshal]::WriteInt32($labelPtr, 8, $SE_GROUP_INTEGRITY)

if (-not [NexusSandbox.Native]::SetTokenInformation($hLowToken, $TokenIntegrityLevel, $labelPtr, $totalSize)) {
    throw "SetTokenInformation failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

$comspec = if ($env:ComSpec) { $env:ComSpec } else { Join-Path $env:WINDIR 'System32\\cmd.exe' }
$sb = New-Object System.Text.StringBuilder("\`"$comspec\`"")

$si = New-Object NexusSandbox.Native+STARTUPINFO
$si.cb = [System.Runtime.InteropServices.Marshal]::SizeOf($si)
$pi = New-Object NexusSandbox.Native+PROCESS_INFORMATION

$ok = [NexusSandbox.Native]::CreateProcessAsUser(
    $hLowToken, $comspec, $sb, [IntPtr]::Zero, [IntPtr]::Zero, $false,
    $CREATE_NEW_CONSOLE, [IntPtr]::Zero, $WorkingDirectory, [ref]$si, [ref]$pi)
if (-not $ok) {
    throw "CreateProcessAsUser failed: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}
[NexusSandbox.Native]::CloseHandle($pi.hProcess) | Out-Null
[NexusSandbox.Native]::CloseHandle($pi.hThread) | Out-Null
[System.Runtime.InteropServices.Marshal]::FreeHGlobal($labelPtr)
`

/**
 * Writes the launch script into the Nexus data directory (idempotent - it's
 * static content, always rewritten to the same path) rather than bundling it
 * as a build asset, so no packaging/build-config changes are needed for this
 * to work identically in dev and packaged builds.
 */
function ensureLaunchScript(dataDir: string): string {
  const scriptsDir = path.join(dataDir, 'scripts')
  fs.mkdirSync(scriptsDir, { recursive: true })
  const scriptPath = path.join(scriptsDir, 'launch-low-integrity-terminal.ps1')
  fs.writeFileSync(scriptPath, LAUNCH_SCRIPT, 'utf8')
  return scriptPath
}

/**
 * Opens a new, visible terminal window running at Low integrity, with its
 * working directory set to `workingDirectory`. Fire-and-forget: the spawned
 * PowerShell bootstrapper exits as soon as it has launched the terminal, and
 * the terminal itself is independent of Nexus's own process from then on.
 */
export async function launchLowIntegrityTerminal(
  dataDir: string,
  workingDirectory: string
): Promise<void> {
  if (!isSandboxSupported) {
    throw new Error('Sandboxed terminal launch is only supported on Windows')
  }
  const scriptPath = ensureLaunchScript(dataDir)
  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      scriptPath,
      '-WorkingDirectory',
      workingDirectory
    ],
    { detached: true, stdio: 'ignore', windowsHide: true }
  )
  child.unref()
}
