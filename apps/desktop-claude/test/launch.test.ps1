param([string]$TempRoot = [IO.Path]::GetTempPath())
$ErrorActionPreference = 'Stop'
$testRoot = Join-Path $TempRoot ('smartrtl-launch-' + [guid]::NewGuid())
$env:LOCALAPPDATA = $testRoot
$copies = Join-Path $testRoot 'SmartRTL\claude'
$launcher = Join-Path $testRoot 'launch.ps1'
$worker = Join-Path $testRoot 'update-copy.ps1'
$pointer = Join-Path $copies 'ready-copy.txt'
$calls = [Collections.Generic.List[string]]::new()
$processSnapshots = [Collections.Generic.Queue[object]]::new()
$original = @{ Path = Join-Path $env:ProgramFiles 'WindowsApps\Claude_2.0.0.0_x64__pzs8sxrjxfjjc\app\claude.exe' }
$shownOriginal = @{ Path = $original.Path; MainWindowHandle = 42 }
$installedExe = Join-Path $testRoot 'WindowsApps\Claude_2.0.0.0_x64__pzs8sxrjxfjjc\app\claude.exe'

function New-TestCopy([string]$name, [string]$version, [int]$revision, [string]$from) {
    $dir = Join-Path $copies $name
    [IO.Directory]::CreateDirectory((Join-Path $dir 'resources')) | Out-Null
    $marker = @{version=$version; patchRevision=$revision}
    if ($from) { $marker.from = $from }
    [IO.File]::WriteAllText((Join-Path $dir 'smartrtl-patched.json'), ($marker | ConvertTo-Json))
    [IO.File]::WriteAllText((Join-Path $dir 'claude.exe'), '')
    [IO.File]::WriteAllText((Join-Path $dir 'resources\app.asar'), '')
}
function Get-Process {
    if ($processSnapshots.Count) { return $processSnapshots.Dequeue() }
    return $resident
}
function New-Object([string]$ComObject) { throw "Unexpected COM object: $ComObject" }
function Stop-Process { throw 'The launcher must leave the running session to its owner' }
function Get-AppxPackage { throw 'Package lookup on foreground path' }
function Invoke-CommandInDesktopPackage($Command, $PackageFamilyName, $AppId, [Alias('Args')]$Arguments, [switch]$PreventBreakaway) {
    if ($PackageFamilyName -ne 'Claude_pzs8sxrjxfjjc' -or $AppId -ne 'Claude' -or -not $PreventBreakaway) { throw 'Missing identity' }
    if ($Command -eq $installedExe) {
        if ($Arguments -ne '--startup') { throw 'The installed Claude must start in its tray' }
        $calls.Add('startup'); $script:resident = @($original, $original); return   # no window, as Claude at sign-in
    }
    if ($Arguments) { throw 'The copy takes no arguments' }
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($Command)) -ne $copies) { throw 'Expected the SmartRTL executable' }
    $calls.Add((Split-Path (Split-Path $Command -Parent) -Leaf))
}
function Start-Process($FilePath, $ArgumentList, $WindowStyle, [switch]$Wait) {
    # $script: here is the launcher's own scope: the started Claude is seen until this launch ends.
    if ($FilePath -eq 'shell:AppsFolder\Claude_pzs8sxrjxfjjc!Claude') { $calls.Add('original'); $script:resident = $shownOriginal; return }
    if ($Wait -or $WindowStyle -ne 'Hidden' -or -not $ArgumentList.Contains($worker)) { throw 'Expected a detached background check' }
    if ($FilePath -ne 'conhost.exe' -or -not $ArgumentList.StartsWith('--headless powershell.exe ')) { throw 'Expected no console window' }
    $calls.Add('background')
}
function Add-Type { $calls.Add('hidden') }
function Expect([string]$expected) {
    if (($calls -join ',') -ne $expected) { throw "Expected '$expected', got '$($calls -join ',')'" }
    $calls.Clear()
}

try {
    New-Item -ItemType Directory -Path $testRoot | Out-Null
    [IO.Directory]::CreateDirectory((Split-Path $installedExe -Parent)) | Out-Null
    [IO.File]::WriteAllText($installedExe, '')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\src\launch.ps1') -Destination $launcher
    Set-Content -LiteralPath $worker -Value 'param([switch]$WaitForBuild); if (-not $WaitForBuild) { throw "missing wait" }; $calls.Add("first-build"); New-TestCopy "1.0.0.0" "1.0.0.0" 5'
    $processSnapshots.Enqueue($null)      # first install starts with no Claude
    $processSnapshots.Enqueue($original)  # the original opens while the worker is building
    $processSnapshots.Enqueue($original)  # and is left as it is
    & $launcher
    Expect 'first-build,1.0.0.0,background'
    New-TestCopy '2.0.0.0.r6.building' '2.0.0.0' 6
    New-TestCopy '3.0.0.0' '3.0.0.0' 5
    [IO.File]::Delete((Join-Path $copies '3.0.0.0\resources\app.asar'))
    & $launcher                           # no Claude open, and this copy does not say where Claude is:
    Expect 'original,hidden,1.0.0.0,background'   # its usual start, its window hidden
    New-TestCopy '2.0.0.0.r6' '2.0.0.0' 6 (Split-Path $installedExe -Parent)
    [IO.File]::WriteAllText($pointer, '2.0.0.0.r6')
    $resident = @{ Path = Join-Path $copies '1.0.0.0\claude.exe' }
    1..10 | ForEach-Object { & $launcher; Expect '1.0.0.0' }
    $resident = $null
    & $launcher
    Expect 'startup,2.0.0.0.r6,background' # the installed Claude starts in its tray, before the copy
    $resident = @($original, $original)   # and stays open there
    [IO.File]::WriteAllText($pointer, '1.0.0.0')  # a package rollback
    & $launcher
    Expect '1.0.0.0,background'
    $resident = $original
    & $launcher
    Expect '1.0.0.0,background'
    $rtl = @{ Path = Join-Path $copies '2.0.0.0.r6\claude.exe' }
    $resident = @($rtl, $original)
    & $launcher
    Expect '2.0.0.0.r6'
    $resident = @($original, $rtl)
    & $launcher
    Expect '2.0.0.0.r6'
} finally {
    $resolved = [IO.Path]::GetFullPath($testRoot)
    if ([IO.Path]::GetDirectoryName($resolved) -ne [IO.Path]::GetFullPath($TempRoot).TrimEnd('\') -or
        [IO.Path]::GetFileName($resolved) -notmatch '^smartrtl-launch-[a-f0-9-]{36}$') { throw 'Invalid test directory' }
    if (Test-Path -LiteralPath $resolved) { Remove-Item -LiteralPath $resolved -Recurse -Force }
}
