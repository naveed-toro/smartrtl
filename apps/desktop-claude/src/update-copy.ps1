# One builder per Windows session. A second background check can simply leave.
param([switch]$WaitForBuild, [switch]$Install, [switch]$ForceBuild,
      [string]$PackageInfo, [string]$NodePath, [string]$LaunchedCopy)
$ErrorActionPreference = 'Stop'
$gate = [Threading.Mutex]::new($false, 'Local\SmartRTL.Claude.CopyBuilder')
$held = $false
$previousNodeMode = $env:ELECTRON_RUN_AS_NODE
try {
    try { $held = $gate.WaitOne($(if ($WaitForBuild -or $Install) { -1 } else { 0 })) }
    catch [Threading.AbandonedMutexException] { $held = $true }
    if (-not $held) { return }

    if (-not $NodePath) {
        $node = Get-Command node.exe -ErrorAction SilentlyContinue
        if ($node) { $NodePath = $node.Source } else { $NodePath = Join-Path $env:ProgramFiles 'nodejs\node.exe' }
        if (-not [IO.File]::Exists($NodePath)) {
            $runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1
            if ($runtime) { $NodePath = Join-Path $runtime.InstallLocation 'dependencies\node\bin\node.exe' }
        }
    }
    if (-not [IO.File]::Exists($NodePath)) { throw 'Node.js was not found for the SmartRTL update.' }
    $patchArgs = @((Join-Path $PSScriptRoot 'patch.js'), '--locked')
    if (-not $Install) { $patchArgs += '--prepare' }
    if ($ForceBuild) { $patchArgs += '--force' }
    if ($PackageInfo) { $patchArgs += @('--package-info', $PackageInfo) }
    if ($LaunchedCopy) { $patchArgs += @('--launched-copy', $LaunchedCopy) }
    $env:ELECTRON_RUN_AS_NODE = $null
    & $NodePath @patchArgs
    if ($LASTEXITCODE -ne 0) { throw "Claude (SmartRTL) copy preparation failed (exit $LASTEXITCODE)." }
} finally {
    $env:ELECTRON_RUN_AS_NODE = $previousNodeMode
    if ($held) { $gate.ReleaseMutex() }
    $gate.Dispose()
}
