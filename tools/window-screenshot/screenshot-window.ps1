<#
.SYNOPSIS
  Saves a PNG screenshot of a window's client area, without touching the
  foreground window, focus, or the real mouse cursor.
.DESCRIPTION
  Windows only. No installs, no external modules — just PowerShell's
  built-in .NET assemblies.

  Target the window either by -ProcessId (exact, for reusing a window
  found on an earlier call) or by -Title (a case-insensitive substring
  match against a running process's main window title). -ProcessId wins
  if both are given.

  Captures with PrintWindow(PW_CLIENTONLY | PW_RENDERFULLCONTENT), which
  renders the window's own client-area content directly into a bitmap —
  it does not raise, focus, or move the window, and works even if the
  window is fully covered by other windows or sitting on a different
  virtual desktop. This is deliberate: it exists so an AI agent (or
  anything else) can screenshot an app while you keep using your own
  mouse and keyboard in a different window, uninterrupted.

  Coordinates in the saved PNG are relative to the window's client area
  (no title bar/borders) — the same origin click-window.ps1 uses, so a
  pixel picked out of the screenshot can be passed straight to -X/-Y
  there unchanged.

  Minimized windows: a minimized window's client area collapses to
  effectively nothing (Windows reports a tiny rect, commonly 160x28), so
  there's no content for PrintWindow to capture. When the resolved window
  is minimized, this script automatically restores it with
  ShowWindow(SW_SHOWNOACTIVATE) before capturing -- this un-minimizes the
  window (it becomes visible again, on top of its own place in the
  z-order) but does NOT activate it, steal focus, or make it the
  foreground window, so your own keyboard/mouse focus stays exactly where
  it was. Pass -NoAutoRestore to disable this and capture the collapsed
  rect as-is instead. There is no way to screenshot real content from a
  minimized window without un-minimizing it first -- that's a Windows
  limitation, not a tool one.

  Caveat: some apps stop rendering their content while fully occluded,
  in which case the capture may come back blank regardless of
  PW_RENDERFULLCONTENT. Verified working against a real Electron app,
  both in the foreground and fully covered by another window, and after
  being auto-restored from minimized; not exhaustively tested against
  every kind of app.
.PARAMETER Title
  Substring to match against a running process's main window title.
  Ignored if -ProcessId is given.
.PARAMETER ProcessId
  Reuse a specific process found on an earlier call (see the ProcessId
  line in .OUTPUTS) instead of searching by title. If this process isn't
  running, or is running but currently has no window (MainWindowHandle is
  0 — e.g. it crashed into a broken state), the script terminates it to
  avoid leaving a zombie behind and exits with an error: there is nothing
  reliable left to reuse, so the caller should drop the PID and fall back
  to -Title (or launch a fresh instance) next time.
.PARAMETER Out
  Where to save the PNG. Defaults to a timestamped file next to this script.
.PARAMETER RequireWindow
  With -Title: fail with exit code 1 instead of falling back to a
  full-screen capture when no window matches. Has no effect with
  -ProcessId, which always hard-fails on a bad PID regardless.
.PARAMETER CloseAfter
  After saving the screenshot, terminate the matched process (Stop-Process
  -Force) instead of leaving it open. Has no effect when no window was
  matched (e.g. a -Title full-screen fallback).
.PARAMETER NoAutoRestore
  Don't auto-restore a minimized window before capturing. Without this
  switch, a minimized window is un-minimized (without stealing focus) so
  there's real content to capture; with it, a minimized window is
  captured as-is, which typically yields a near-empty image.
.EXAMPLE
  # First call: find by title, leave the app open, note the ProcessId line.
  powershell -ExecutionPolicy Bypass -File screenshot-window.ps1 -Title "Nexus Dashboard"
.EXAMPLE
  # Later call: reuse that same window directly, then close it.
  powershell -ExecutionPolicy Bypass -File screenshot-window.ps1 -ProcessId 12345 -CloseAfter
.OUTPUTS
  On success, prints exactly two lines to stdout and exits 0:
    1) the saved PNG's full path
    2) the matched process's id, or "closed" if -CloseAfter ran, or "none"
       if no window was matched (full-screen fallback)
  Exit code 1 if no window could be resolved (via -ProcessId, or via
  -Title with -RequireWindow). Exit code 2 if saving the PNG failed.
#>
param(
  [string]$Title,
  [int]$ProcessId,
  [string]$Out,
  [switch]$RequireWindow,
  [switch]$CloseAfter,
  [switch]$NoAutoRestore
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WindowScreenshotWin32 {
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

$PW_CLIENTONLY = 0x1
$PW_RENDERFULLCONTENT = 0x2
# Restores/shows a window without activating it or making it the
# foreground window -- this is what lets a minimized window be
# un-minimized without stealing the user's focus.
$SW_SHOWNOACTIVATE = 4

$targetProcess = $null

if ($ProcessId) {
  $targetProcess = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
  if (-not $targetProcess) {
    Write-Error "No running process with id $ProcessId."
    exit 1
  }
  if ($targetProcess.MainWindowHandle -eq 0) {
    # A PID the caller expected to reuse but that has no window is a dead
    # end for them either way -- clean it up now instead of leaving an
    # orphaned/broken process behind.
    Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
    Write-Error "Process $ProcessId has no window; it has been terminated."
    exit 1
  }
} elseif ($Title) {
  $targetProcess = Get-Process | Where-Object {
    $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*$Title*"
  } | Select-Object -First 1

  if (-not $targetProcess -and $RequireWindow) {
    Write-Error "No window found with title containing '$Title'"
    exit 1
  }
}

$bitmap = $null
if ($targetProcess) {
  $handle = $targetProcess.MainWindowHandle

  if (-not $NoAutoRestore -and [WindowScreenshotWin32]::IsIconic($handle)) {
    # Un-minimize without activating: the window becomes visible/rendered
    # again but focus and the foreground window are left untouched.
    [WindowScreenshotWin32]::ShowWindow($handle, $SW_SHOWNOACTIVATE) | Out-Null
    Start-Sleep -Milliseconds 250
  }

  $clientRect = New-Object WindowScreenshotWin32+RECT
  [WindowScreenshotWin32]::GetClientRect($handle, [ref]$clientRect) | Out-Null
  $width = $clientRect.Right
  $height = $clientRect.Bottom

  if ($width -gt 0 -and $height -gt 0) {
    $bitmap = New-Object System.Drawing.Bitmap($width, $height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $hdc = $graphics.GetHdc()
    [WindowScreenshotWin32]::PrintWindow($handle, $hdc, ($PW_CLIENTONLY -bor $PW_RENDERFULLCONTENT)) | Out-Null
    $graphics.ReleaseHdc($hdc)
    $graphics.Dispose()
  }
}

if (-not $bitmap) {
  # No target resolved (or its client rect was empty): still produce a
  # usable screenshot instead of failing outright.
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bitmap = New-Object System.Drawing.Bitmap($vs.Width, $vs.Height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.CopyFromScreen($vs.X, $vs.Y, 0, 0, $bitmap.Size)
  $graphics.Dispose()
}

if (-not $Out) {
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  $Out = Join-Path $PSScriptRoot "screenshot-$stamp.png"
}

try {
  $bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
} catch {
  Write-Error "Failed to save screenshot: $_"
  exit 2
} finally {
  $bitmap.Dispose()
}

Write-Output $Out

if ($targetProcess -and $CloseAfter) {
  Stop-Process -Id $targetProcess.Id -Force -ErrorAction SilentlyContinue
  Write-Output "closed"
} elseif ($targetProcess) {
  Write-Output $targetProcess.Id
} else {
  Write-Output "none"
}
