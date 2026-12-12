param([switch]$FromShortcut)
# Every start adds one line to .runtime\start-history.jsonl. The other reports describe only the
# latest start, so a start that failed was overwritten by the next one before anyone could read it.
$started = Get-Date
$entry = [ordered]@{ at = $started.ToUniversalTime().ToString('o'); fromShortcut = [bool]$FromShortcut }
try {
    & (Join-Path $PSScriptRoot 'src\Start-Codex-SmartRTL.ps1') -FromShortcut:$FromShortcut
    $entry['outcome'] = 'ok'
} catch {
    $entry['outcome'] = 'error'
    $entry['message'] = $_.Exception.Message
    throw
} finally {
    $entry['seconds'] = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
    try {
        $runtime = Join-Path $PSScriptRoot '.runtime'
        $request = Join-Path $runtime 'codex-rtl-start-request.json'
        if (Test-Path -LiteralPath $request) { $entry['requestRunId'] = (Get-Content -LiteralPath $request -Raw | ConvertFrom-Json).runId }
        foreach ($name in 'live', 'bootstrap') {
            $file = Join-Path $runtime ('codex-rtl-{0}-report.json' -f $name)
            if (Test-Path -LiteralPath $file) {
                $report = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
                $entry[$name] = [ordered]@{ runId = $report.runId; state = $report.state; at = $report.at; exe = $report.exe; error = $report.error; lastAttachmentError = $report.lastAttachmentError }
            }
        }
        if (Test-Path -LiteralPath $runtime) {
            $entry | ConvertTo-Json -Compress -Depth 4 | Add-Content -LiteralPath (Join-Path $runtime 'start-history.jsonl')
        }
    } catch { }
}
