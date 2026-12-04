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

function Get-OriginalWindow([switch]$Running) {
    foreach ($process in (Get-Process -Name Claude -ErrorAction SilentlyContinue)) {
        try { $exe = "$($process.Path)"; $window = [long]$process.MainWindowHandle } catch { continue }
        if ($exe -match $installed -and ($Running -or $window)) { return [IntPtr]$window }
    }
}

# Only the installed Claude gets the Linux workspace: Claude's VM service refuses a caller that is
# not its signed claude.exe under WindowsApps. So it runs beside the copy, and it starts first -
# a Claude started after the copy hands its launch to the copy and closes.
function Start-Original {
    Start-Process -FilePath 'shell:AppsFolder\Claude_pzs8sxrjxfjjc!Claude'
    $until = [DateTime]::UtcNow.AddSeconds(20)
    do {
        $window = Get-OriginalWindow
        if ($window) {
            try {
                Add-Type -Namespace SmartRTL -Name Window -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);'
                [void][SmartRTL.Window]::ShowWindowAsync($window, 6)  # minimized, out of the copy's way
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

if (-not $runningExe -and $null -eq (Get-OriginalWindow -Running)) {
    try { Start-Original } catch { Write-Warning "Could not start the installed Claude: $_" }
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
        Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList (
            '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -LaunchedCopy "{1}"' -f $worker, $launched)
    } catch { Write-Warning "Could not start the background update check: $_" }
}
