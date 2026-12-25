<#
  Windows UI Automation driver for a scratch OpenCode Desktop testing instance.
  Windows-only acceptance helper; never used by the plugin itself.

    desktop-uia.ps1 -ProcessId <pid> -Action windows
    desktop-uia.ps1 -ProcessId <pid> -Action tree [-Depth 12] [-Filter text] [-Handle <hwnd>]
    desktop-uia.ps1 -ProcessId <pid> -Action invoke -Name <element name> [-Type Button]
    desktop-uia.ps1 -ProcessId <pid> -Action focus  -Name <element name>
    desktop-uia.ps1 -ProcessId <pid> -Action value  -Name <element name>
    desktop-uia.ps1 -ProcessId <pid> -Action keys   -Keys <SendKeys string>
    desktop-uia.ps1 -ProcessId <pid> -Action shot   -Path <png>
#>
param(
  [Parameter(Mandatory = $true)][int]$ProcessId,
  [Parameter(Mandatory = $true)][string]$Action,
  [string]$Name,
  [string]$Type,
  [string]$Keys,
  [string]$Path,
  [string]$Filter,
  [int]$Depth = 14,
  [int]$Index = 0,
  # Target one window of the process by native handle (see -Action windows).
  [long]$Handle = 0
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class GhostWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@

$A = [System.Windows.Automation.AutomationElement]
$root = $A::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, $ProcessId)
$windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)
if ($Action -eq "windows") {
  foreach ($w in $windows) { "{0} {1}" -f $w.Current.NativeWindowHandle, $w.Current.Name }
  exit 0
}
$window = $null
foreach ($w in $windows) {
  if ($Handle -ne 0) { if ([long]$w.Current.NativeWindowHandle -eq $Handle) { $window = $w; break } }
  elseif ($w.Current.Name) { $window = $w; break }
}
if (-not $window) { throw "no window for process $ProcessId (handle $Handle)" }

function Find-Named([string]$name, [string]$type) {
  # Chromium builds its accessibility tree lazily after the first UIA query,
  # and menus/pages render asynchronously, so retry for a few seconds.
  for ($attempt = 0; $attempt -lt 20; $attempt++) {
    $all = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    $hits = @()
    foreach ($e in $all) {
      $n = $e.Current.Name
      if ($n -and $n -like $name) {
        if ($type -and $e.Current.ControlType.ProgrammaticName -notlike "*$type") { continue }
        $hits += $e
      }
    }
    if ($hits.Count -gt $Index) { return $hits[$Index] }
    Start-Sleep -Milliseconds 500
  }
  throw "element not found: $name ($type) index $Index; matches=$($hits.Count)"
}

switch ($Action) {
  "tree" {
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    function Walk($e, $d) {
      if ($d -gt $Depth) { return }
      $c = $e.Current
      $line = ("  " * $d) + $c.ControlType.ProgrammaticName.Replace("ControlType.", "") + " '" + $c.Name + "'" + $(if ($c.AutomationId) { " #" + $c.AutomationId } else { "" })
      if (-not $Filter -or $line -like "*$Filter*") { $line }
      $child = $walker.GetFirstChild($e)
      while ($child) { Walk $child ($d + 1); $child = $walker.GetNextSibling($child) }
    }
    Walk $window 0
  }
  "invoke" {
    $e = Find-Named $Name $Type
    $p = $null
    if ($e.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke(); "invoked '$($e.Current.Name)'" }
    elseif ($e.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) { $p.Toggle(); "toggled '$($e.Current.Name)' -> $($p.Current.ToggleState)" }
    elseif ($e.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) { $p.Select(); "selected '$($e.Current.Name)'" }
    elseif ($e.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$p)) { $p.Expand(); "expanded '$($e.Current.Name)'" }
    else { throw "no invokable pattern on '$($e.Current.Name)'" }
  }
  "click" {
    $e = Find-Named $Name $Type
    [GhostWin]::SetForegroundWindow([IntPtr]$window.Current.NativeWindowHandle) | Out-Null
    Start-Sleep -Milliseconds 200
    $b = $e.Current.BoundingRectangle
    [GhostWin]::SetCursorPos([int]($b.X + $b.Width / 2), [int]($b.Y + $b.Height / 2)) | Out-Null
    [GhostWin]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
    [GhostWin]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    "clicked '$($e.Current.Name)'"
  }
  "focus" {
    $e = Find-Named $Name $Type
    [GhostWin]::SetForegroundWindow([IntPtr]$window.Current.NativeWindowHandle) | Out-Null
    $e.SetFocus(); "focused '$($e.Current.Name)'"
  }
  "value" {
    $e = Find-Named $Name $Type
    $p = $null
    if ($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$p)) { "value='$($p.Current.Value)'" }
    elseif ($e.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) { "toggle=$($p.Current.ToggleState)" }
    else { "name='$($e.Current.Name)'" }
  }
  "keys" {
    [GhostWin]::SetForegroundWindow([IntPtr]$window.Current.NativeWindowHandle) | Out-Null
    Start-Sleep -Milliseconds 250
    [System.Windows.Forms.SendKeys]::SendWait($Keys)
    "sent keys"
  }
  "shot" {
    $h = [IntPtr]$window.Current.NativeWindowHandle
    [GhostWin]::SetForegroundWindow($h) | Out-Null
    Start-Sleep -Milliseconds 300
    $r = New-Object GhostWin+RECT
    [GhostWin]::GetWindowRect($h, [ref]$r) | Out-Null
    $bmp = New-Object System.Drawing.Bitmap ($r.Right - $r.Left), ($r.Bottom - $r.Top)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size)
    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    "saved $Path"
  }
  default { throw "unknown action $Action" }
}
