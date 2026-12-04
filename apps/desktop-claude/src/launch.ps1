# The shortcut and taskbar pin both enter here. A resident copy owns the session.
param([string]$StatusDirectory)
$ErrorActionPreference = 'Stop'
$copies = Join-Path $env:LOCALAPPDATA 'SmartRTL\claude'
$copyName = '^(?<version>\d+\.\d+\.\d+\.\d+)(?:\.r(?<revision>\d+))?$'
$worker = Join-Path $PSScriptRoot 'update-copy.ps1'
$installed = '\\WindowsApps\\Claude_[^\\]+__pzs8sxrjxfjjc\\app\\claude\.exe$'

function Get-ReadyExe([string]$name) {
    if ($name -notmatch $copyName) { return }
    $version = $Matches.version
    $revision = $Matches.revision
    $dir = Join-Path $copies $name
    try {
        $marker = [IO.File]::ReadAllText((Join-Path $dir 'smartrtl-patched.json')) | ConvertFrom-Json
        $exe = Join-Path $dir 'claude.exe'
        if ($marker.version -eq $version -and $marker.patchRevision -gt 0 -and
            (-not $revision -or $marker.patchRevision -eq [int]$revision) -and
            [IO.File]::Exists($exe) -and [IO.File]::Exists((Join-Path $dir 'resources\app.asar'))) { return $exe }
    } catch { }
}

function Get-ReadyCopy {
    $pointer = Join-Path $copies 'ready-copy.txt'
    if ([IO.File]::Exists($pointer)) {
        try {
            $exe = Get-ReadyExe ([IO.File]::ReadAllText($pointer).Trim())
            if ($exe) { return $exe }
        } catch { }  # fall back to a completed directory if the pointer is being replaced
    }
    # A pre-existing install has only a version directory and its completion marker.
    $dirs = Get-ChildItem -LiteralPath $copies -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match $copyName } |
        Sort-Object { [version]($_.Name -replace '\.r\d+$', '') }, LastWriteTime -Descending
    foreach ($dir in $dirs) {
        $exe = Get-ReadyExe $dir.Name
        if ($exe) { return $exe }
    }
}

function Get-RunningCopy {
    foreach ($process in (Get-Process -Name Claude -ErrorAction SilentlyContinue)) {
        $exe = $process.Path
        if (-not $exe) { continue }
        $dir = [IO.Path]::GetDirectoryName($exe)
        if ([IO.Path]::GetDirectoryName($dir) -eq $copies -and [IO.Path]::GetFileName($dir) -match $copyName) {
            return $exe
        }
    }
}

function Get-OriginalProcess {
    foreach ($process in (Get-Process -Name Claude -ErrorAction SilentlyContinue)) {
        try { if ("$($process.Path)" -match $installed) { $process } } catch { }
    }
}

# Only the installed Claude gets the Linux workspace: Claude's VM service refuses a caller that is
# not its signed claude.exe under WindowsApps. So it runs beside the copy, started first and kept in
# its tray: "--startup" is how Claude starts at sign-in, with no window and no taskbar button.
function Start-Original([string]$copyExe) {
    $installedExe = $null
    try {
        $marker = [IO.File]::ReadAllText((Join-Path (Split-Path $copyExe -Parent) 'smartrtl-patched.json')) | ConvertFrom-Json
        $installedExe = Join-Path $marker.from 'claude.exe'
    } catch { }
    $hide = -not ($installedExe -and [IO.File]::Exists($installedExe))
    if ($hide) {
        # Claude has updated since this copy was made: its usual start, then its window is hidden.
        Start-Process -FilePath 'shell:AppsFolder\Claude_pzs8sxrjxfjjc!Claude'
    } else {
        Invoke-CommandInDesktopPackage -PackageFamilyName 'Claude_pzs8sxrjxfjjc' -AppId 'Claude' -Command $installedExe -Args '--startup' -PreventBreakaway
    }
    # Started means past its single-instance check: a second process of its own, or its window.
    $until = [DateTime]::UtcNow.AddSeconds(20)
    do {
        $processes = @(Get-OriginalProcess)
        if (-not $hide -and $processes.Count -ge 2) { return }
        $window = $processes | ForEach-Object { try { [long]$_.MainWindowHandle } catch { 0 } } | Where-Object { $_ } | Select-Object -First 1
        if ($window) {
            try {
                Add-Type -Namespace SmartRTL -Name Window -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);'
                [void][SmartRTL.Window]::ShowWindowAsync([IntPtr]$window, 0)  # hidden; its tray icon stays
            } catch { }
            return
        }
        Start-Sleep -Milliseconds 250
    } while ([DateTime]::UtcNow -lt $until)
}

$built = $false
while ($true) {
    $runningExe = Get-RunningCopy
    $copyExe = $runningExe
    if (-not $copyExe) { $copyExe = Get-ReadyCopy }
    if ($copyExe) { break }
    if ($built) { throw 'No completed Claude (SmartRTL) copy is available.' }
    & $worker -WaitForBuild
    $built = $true
}

if (-not $runningExe -and -not @(Get-OriginalProcess).Count) {
    try { Start-Original $copyExe } catch { Write-Warning "Could not start the installed Claude: $_" }
}

$previousStatus = $env:SMARTRTL_STATUS_DIRECTORY
try {
    if ($StatusDirectory) {
        New-Item -ItemType Directory -Path $StatusDirectory -Force | Out-Null
        $env:SMARTRTL_STATUS_DIRECTORY = (Resolve-Path -LiteralPath $StatusDirectory).Path
    }
    # With the same package identity Claude delivers a second launch to its existing window.
    Invoke-CommandInDesktopPackage -PackageFamilyName 'Claude_pzs8sxrjxfjjc' -AppId 'Claude' -Command $copyExe -PreventBreakaway
} finally { $env:SMARTRTL_STATUS_DIRECTORY = $previousStatus }

if (-not $runningExe) {
    $launched = Split-Path (Split-Path $copyExe -Parent) -Leaf
    try {
        # conhost --headless: no console on the taskbar, as for the shortcut itself (patch.js)
        Start-Process -FilePath 'conhost.exe' -WindowStyle Hidden -ArgumentList (
            '--headless powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -LaunchedCopy "{1}"' -f $worker, $launched)
    } catch { Write-Warning "Could not start the background update check: $_" }
}
