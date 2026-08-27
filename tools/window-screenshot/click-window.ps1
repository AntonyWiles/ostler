<#
.SYNOPSIS
  Clicks at a point inside a window, without touching the real mouse
  cursor, focus, or the foreground window.
.DESCRIPTION
  Windows only. No installs, no external modules. Sibling to
  screenshot-window.ps1 and meant to be used with it: X/Y here are
  relative to the window's client area — the exact same origin
  screenshot-window.ps1 crops its PNG from — so a pixel coordinate picked
  out of that screenshot can be passed straight to -X/-Y unchanged.

  Target the window either by -ProcessId (exact, reuse a window found on
  an earlier call) or by -Title (a case-insensitive substring match).
  -ProcessId wins if both are given. There is no full-screen fallback
  here: a click always needs a real window, so failing to resolve one is
  always a hard failure.

  Posts WM_LBUTTONDOWN/UP (or WM_RBUTTONDOWN/UP) directly to the window's
  message queue instead of moving the system cursor and generating real
  hardware input. This means it never disturbs whatever you're doing with
  your own mouse, and works even if the target window is fully covered or
  not focused. Because Chromium/Electron apps route input to a nested
  child window rather than the top-level frame, this walks down to the
  actual child window under the given point (ChildWindowFromPointEx +
  MapWindowPoints) before posting, the same way real input would be
  dispatched.

  Minimized windows: a minimized window's client area collapses to
  effectively nothing, so an X/Y picked from a normal-sized screenshot
  wouldn't land anywhere meaningful. When the resolved window is
  minimized, this script automatically restores it with
  ShowWindow(SW_SHOWNOACTIVATE) before clicking -- this un-minimizes the
  window but does NOT activate it, steal focus, or make it the
  foreground window, so your own keyboard/mouse focus stays exactly
  where it was. Pass -NoAutoRestore to disable this. Same rule as
  screenshot-window.ps1 -- use that script first to get real,
  post-restore coordinates for a window that might be minimized.

  Caveat: some controls expect a preceding WM_MOUSEMOVE, WM_SETCURSOR, or
  window-activation message before they'll react to a posted click.
  Verified working end-to-end against a real Electron app's UI (sidebar
  navigation, tabs); not exhaustively tested against every kind of
  control.
.PARAMETER Title
  Substring to match against a running process's main window title.
  Ignored if -ProcessId is given.
.PARAMETER ProcessId
  Reuse a specific process id (e.g. printed by screenshot-window.ps1)
  instead of searching by title.
.PARAMETER X
  Click position's X coordinate, relative to the window's client area.
.PARAMETER Y
  Click position's Y coordinate, relative to the window's client area.
.PARAMETER RightClick
  Send a right-click instead of a left-click.
.PARAMETER DoubleClick
  Send two clicks in quick succession instead of one.
.PARAMETER NoAutoRestore
  Don't auto-restore a minimized window before clicking. Without this
  switch, a minimized window is un-minimized (without stealing focus)
  first, since clicking into a collapsed client area is meaningless.
.PARAMETER Dialog
  Target the process's topmost enabled top-level window instead of its
  MainWindowHandle before walking down to the child under the click
  point. A native modal (window.confirm()/alert(), a Windows MessageBox,
  a file picker) is a *separate* HWND -- MainWindowHandle keeps pointing
  at the underlying app window, which Windows disables while the modal is
  up, so clicks posted there are silently accepted and do nothing. Pass
  -Dialog whenever the app might have a native modal open (or you just
  clicked something that could summon one). X/Y must then be relative to
  that dialog's own client area -- get them from
  screenshot-window.ps1 -Dialog, not a plain capture. Harmless to pass
  when no dialog is open: it falls back to the same window
  MainWindowHandle would have resolved to.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File click-window.ps1 -ProcessId 12345 -X 120 -Y 260
.OUTPUTS
  On success, prints the matched process's id and exits 0. Exit code 1 if
  no window could be resolved (bad/missing -ProcessId, or -Title matched
  nothing) — on a bad -ProcessId, the process is terminated first, same
  cleanup rule as screenshot-window.ps1.
#>
param(
  [string]$Title,
  [int]$ProcessId,
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y,
  [switch]$RightClick,
  [switch]$DoubleClick,
  [switch]$NoAutoRestore,
  [switch]$Dialog
)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ClickWindowWin32 {
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern IntPtr ChildWindowFromPointEx(IntPtr hwndParent, POINT pt, uint uFlags);
  [DllImport("user32.dll")] public static extern int MapWindowPoints(IntPtr hWndFrom, IntPtr hWndTo, ref POINT lpPoints, uint cPoints);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int lpdwProcessId);
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
}
"@

# See screenshot-window.ps1's copy of this helper for the rationale:
# EnumWindows walks top-level windows top-to-bottom in Z-order, so the
# first visible+enabled window owned by this pid is a native modal if one
# is open, else the same window MainWindowHandle would have given us.
function Get-TopmostOwnedWindow([int]$targetPid) {
  $script:enumFound = [IntPtr]::Zero
  $callback = {
    param($hWnd, $lParam)
    if (-not [ClickWindowWin32]::IsWindowVisible($hWnd)) { return $true }
    $owner = 0
    [ClickWindowWin32]::GetWindowThreadProcessId($hWnd, [ref]$owner) | Out-Null
    if ($owner -ne $targetPid) { return $true }
    if (-not [ClickWindowWin32]::IsWindowEnabled($hWnd)) { return $true }
    $script:enumFound = $hWnd
    return $false
  }
  [ClickWindowWin32]::EnumWindows($callback, [IntPtr]::Zero) | Out-Null
  return $script:enumFound
}

# Restores/shows a window without activating it or making it the
# foreground window -- lets a minimized window be un-minimized without
# stealing the user's focus.
$SW_SHOWNOACTIVATE = 4

$targetProcess = $null

if ($ProcessId) {
  $targetProcess = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
  if (-not $targetProcess) {
    Write-Error "No running process with id $ProcessId."
    exit 1
  }
  if ($targetProcess.MainWindowHandle -eq 0) {
    Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
    Write-Error "Process $ProcessId has no window; it has been terminated."
    exit 1
  }
} elseif ($Title) {
  $targetProcess = Get-Process | Where-Object {
    $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*$Title*"
  } | Select-Object -First 1
  if (-not $targetProcess) {
    Write-Error "No window found with title containing '$Title'"
    exit 1
  }
} else {
  Write-Error "Pass either -Title or -ProcessId."
  exit 1
}

$handle = $targetProcess.MainWindowHandle
if ($Dialog) {
  $topmost = Get-TopmostOwnedWindow $targetProcess.Id
  if ($topmost -ne [IntPtr]::Zero) { $handle = $topmost }
}
if (-not $NoAutoRestore -and [ClickWindowWin32]::IsIconic($handle)) {
  [ClickWindowWin32]::ShowWindow($handle, $SW_SHOWNOACTIVATE) | Out-Null
  Start-Sleep -Milliseconds 250
}

# Walk down to the actual child window under (X, Y) -- Chromium/Electron
# (and many native apps) route input to a nested child, not the top-level
# frame -- remapping the point into that child's own coordinate space at
# each step so the final PostMessage lands correctly.
$CWP_SKIPINVISIBLE = 0x1
$point = New-Object ClickWindowWin32+POINT
$point.X = $X
$point.Y = $Y
for ($depth = 0; $depth -lt 12; $depth++) {
  $child = [ClickWindowWin32]::ChildWindowFromPointEx($handle, $point, $CWP_SKIPINVISIBLE)
  if ($child -eq [IntPtr]::Zero -or $child -eq $handle) { break }
  [ClickWindowWin32]::MapWindowPoints($handle, $child, [ref]$point, 1) | Out-Null
  $handle = $child
}

$lParam = [IntPtr]((([int]$point.Y -band 0xFFFF) * 0x10000) -bor ([int]$point.X -band 0xFFFF))

$WM_LBUTTONDOWN = 0x0201
$WM_LBUTTONUP = 0x0202
$WM_RBUTTONDOWN = 0x0204
$WM_RBUTTONUP = 0x0205
$MK_LBUTTON = [IntPtr]0x0001
$MK_RBUTTON = [IntPtr]0x0002

$downMsg = if ($RightClick) { $WM_RBUTTONDOWN } else { $WM_LBUTTONDOWN }
$upMsg = if ($RightClick) { $WM_RBUTTONUP } else { $WM_LBUTTONUP }
$downWParam = if ($RightClick) { $MK_RBUTTON } else { $MK_LBUTTON }

$clicks = if ($DoubleClick) { 2 } else { 1 }
for ($i = 0; $i -lt $clicks; $i++) {
  [ClickWindowWin32]::PostMessage($handle, $downMsg, $downWParam, $lParam) | Out-Null
  Start-Sleep -Milliseconds 30
  [ClickWindowWin32]::PostMessage($handle, $upMsg, [IntPtr]::Zero, $lParam) | Out-Null
  if ($i -lt $clicks - 1) { Start-Sleep -Milliseconds 80 }
}

Write-Output $targetProcess.Id
