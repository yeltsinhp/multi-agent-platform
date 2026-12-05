$env:MAP_EXPORT_RECOVERY_EVIDENCE = '1'
$env:MAP_REAL_ANALYZER_PROBE = '0'
foreach ($previous in @('CLOSURE', 'COMPLETION', 'MULTIPROJECT', 'FEEDBACK', 'PROVIDER',
    'ORCHESTRATION', 'SPECIALIST', 'DYNAMIC', 'COLLABORATION')) {
    Set-Item -Path "Env:MAP_EXPORT_${previous}_EVIDENCE" -Value '0'
}
$steps = @(@{ name = 'docker'; executable = 'docker'; arguments = @('compose', 'up', '-d', '--wait') })
foreach ($script in @('db:check:test', 'db:generate', 'db:migrate', 'db:migrate:test', 'typecheck', 'lint', 'test',
    'build', 'test:http', 'test:e2e', 'test:integration')) {
    $steps += @{ name = $script; executable = 'npm'; arguments = @('run', $script) }
}
foreach ($phase in @('06', '06-1', '06-2', '06-3', '07', '07-1', '07-2', '08')) {
    $steps += @{ name = "verify-$phase"; executable = 'npm'; arguments = @('exec', '--', 'tsx', "scripts/phase-$phase/verify-evidence.ts") }
}
$steps += @(
    @{ name = 'audit'; executable = 'npm'; arguments = @('audit') },
    @{ name = 'git diff --check'; executable = 'git'; arguments = @('diff', '--check') }
)
$runs = foreach ($step in $steps) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $arguments = $step.arguments
    $lines = @(& $step.executable @arguments 2>&1 | ForEach-Object { $_.ToString() })
    $code = $LASTEXITCODE
    $lines | Write-Host
    Write-Host "$($step.name) exit=$code ms=$($timer.ElapsedMilliseconds)"
    @{
        command = $step.name
        exitCode = $code
        elapsedMs = $timer.ElapsedMilliseconds
        counts = @($lines | Where-Object { $_ -match '^\s*(Tests\s+\d|\d+ passed|\d+ high severity|\d+ migrations found)' } |
            ForEach-Object { $_.Trim() })
    }
}
$report = @{ source = 'LOCAL_COMMANDS'; commands = @($runs); previousArtifacts = 64; newRealPrompts = 0 }
[IO.File]::WriteAllText((Join-Path (Get-Location) 'artifacts/phase-08-1-final-regression.json'), ($report | ConvertTo-Json -Depth 8))
if ($runs | Where-Object { $_.command -ne 'audit' -and $_.exitCode -ne 0 }) { exit 1 }
npm exec -- tsx scripts/phase-08-1/assemble-evidence.ts
if ($LASTEXITCODE) { exit $LASTEXITCODE }
npm exec -- tsx scripts/phase-08-1/verify-evidence.ts
exit $LASTEXITCODE
