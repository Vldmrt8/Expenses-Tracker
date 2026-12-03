# Builds the HomeOps desktop app with tools already in Windows (nothing is downloaded):
#   1. icons: desktop-app\app.ico and stop.ico (from assets\img\icon-512.png)
#   2. desktop-app\HomeOps.exe (tray app; C# compiler from .NET Framework 4.x)
#   3. the CSS build (assets\css\app.css)
#   4. Desktop shortcuts: "HomeOps" (start + open) and "Stop HomeOps"
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File scripts\build-desktop-app.ps1
# Options: -SkipShortcuts  -SkipCss
param([switch]$SkipShortcuts, [switch]$SkipCss)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'desktop-app'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "C# compiler not found at $csc" }

Write-Host '1. Icons'
& $csc /nologo /target:exe /optimize /codepage:65001 /r:System.Drawing.dll "/out:$app\MakeIcons.exe" "$app\MakeIcons.cs"
if ($LASTEXITCODE) { throw 'Icon tool did not compile' }
& "$app\MakeIcons.exe" $root
if ($LASTEXITCODE) { throw 'Icons were not written' }
Remove-Item "$app\MakeIcons.exe" -Force

Write-Host '2. Desktop app'
$exe = Join-Path $app 'HomeOps.exe'
if (Get-Process -Name 'HomeOps' -ErrorAction SilentlyContinue) { throw 'HomeOps is running: click "Stop HomeOps" on the Desktop (or tray icon > Stop HomeOps and quit) first.' }
& $csc /nologo /target:winexe /optimize /codepage:65001 "/win32icon:$app\app.ico" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Management.dll "/out:$exe" "$app\HomeOps.cs"
if ($LASTEXITCODE) { throw 'App did not compile' }

if (-not $SkipCss) {
  Write-Host '3. CSS build'
  Push-Location $root
  try { npm run build:css --silent; if ($LASTEXITCODE) { throw 'npm run build:css failed' } } finally { Pop-Location }
}

if (-not $SkipShortcuts) {
  Write-Host '4. Shortcuts'
  $sh = New-Object -ComObject WScript.Shell
  function New-Shortcut($path, $arguments, $icon, $desc) {
    $s = $sh.CreateShortcut($path)
    $s.TargetPath = $exe; $s.Arguments = $arguments; $s.WorkingDirectory = $app
    $s.IconLocation = "$icon,0"; $s.Description = $desc; $s.Save()
    Write-Host "   $path"
  }
  $desktop = [Environment]::GetFolderPath('Desktop')
  New-Shortcut (Join-Path $desktop 'HomeOps.lnk') '' "$app\app.ico" 'Start HomeOps and open it'
  New-Shortcut (Join-Path $desktop 'Stop HomeOps.lnk') '--stop' "$app\stop.ico" 'Close HomeOps and stop its server'
}
Write-Host 'Done.'
