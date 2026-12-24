[CmdletBinding()]
param(
  [string[]]$TestFileNames = @(),
  [ValidatePattern('^[0-9a-f]{32}$|^$')][string]$ProofRunId = '',
  [ValidateSet('DEVELOPMENT_CANDIDATE','COMMITTED')][string]$Authority = 'DEVELOPMENT_CANDIDATE',
  [switch]$Resume
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

function ConvertTo-P44NativeArgument([string]$Value) {
  # CommandLineToArgvW quoting, including embedded quotes and trailing slashes.
  $quoted = [regex]::Replace($Value, '(\\*)"', '$1$1\"')
  return '"' + [regex]::Replace($quoted, '(\\+)$', '$1$1') + '"'
}

function Invoke-P44Native([string]$File, [string[]]$Arguments, [int]$TimeoutSeconds = 60) {
  $info = [Diagnostics.ProcessStartInfo]::new()
  $info.FileName = (Get-Command $File -ErrorAction Stop).Source
  $info.Arguments = (@($Arguments | ForEach-Object { ConvertTo-P44NativeArgument $_ }) -join ' ')
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $info.WorkingDirectory = $repoRoot
  $info.EnvironmentVariables.Clear()
  foreach ($name in @('Path','PATHEXT','SystemRoot','WINDIR','ComSpec','TEMP','TMP','USERPROFILE','HOME','HOMEDRIVE','HOMEPATH','APPDATA','LOCALAPPDATA','PROGRAMDATA','ALLUSERSPROFILE','SYSTEMDRIVE')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($null -ne $value) { $info.EnvironmentVariables[$name] = $value }
  }
  $process = [Diagnostics.Process]::new()
  $process.StartInfo = $info
  $owned = [Collections.Generic.Dictionary[int,object]]::new()
  function Update-OwnedControlTree {
    # Keep handles and creation times after a proxy parent exits. A reused PID
    # never authorizes terminating a different process.
    $rows = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate -ErrorAction Stop)
    do {
      $added = $false
      foreach ($row in $rows) {
        $candidateId = [int]$row.ProcessId
        $parentId = [int]$row.ParentProcessId
        if ($owned.ContainsKey($candidateId) -or -not $owned.ContainsKey($parentId)) { continue }
        $parentRecord = $owned[$parentId]
        if ($row.CreationDate.ToUniversalTime().Ticks -lt $parentRecord.StartTicks) { continue }
        if ($parentRecord.Process.HasExited -and $row.CreationDate.ToUniversalTime().Ticks -gt $parentRecord.Process.ExitTime.ToUniversalTime().Ticks) { continue }
        try {
          $candidateProcess = [Diagnostics.Process]::GetProcessById($candidateId)
          [void]$candidateProcess.Handle
          $started = $candidateProcess.StartTime.ToUniversalTime().Ticks
          if ($started -ne $row.CreationDate.ToUniversalTime().Ticks) {
            # CIM timestamps may lose sub-microsecond resolution on Windows.
            if ([Math]::Abs($started - $row.CreationDate.ToUniversalTime().Ticks) -gt 10) { $candidateProcess.Dispose(); continue }
          }
          $owned.Add($candidateId,[pscustomobject]@{Process=$candidateProcess;StartTicks=$started})
          $added = $true
        } catch [ArgumentException] { continue } catch [InvalidOperationException] { continue }
      }
    } while ($added)
  }
  function Stop-OwnedControlTree {
    foreach ($record in @($owned.Values | Sort-Object StartTicks -Descending)) {
      if (-not $record.Process.HasExited) { $record.Process.Kill() }
    }
    foreach ($record in $owned.Values) {
      if (-not $record.Process.WaitForExit(5000)) { throw 'P4_4_CONTROL_PROCESS_TERMINATION_FAILED' }
    }
  }
  try {
    if (-not $process.Start()) { throw 'P4_4_NATIVE_START_FAILED' }
    [void]$process.Handle
    $owned.Add($process.Id,[pscustomobject]@{Process=$process;StartTicks=$process.StartTime.ToUniversalTime().Ticks})
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    $nativeDeadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    $completed = $false
    do {
      Update-OwnedControlTree
      $descendantsAlive = @($owned.Values | Where-Object { -not $_.Process.HasExited }).Count -gt 0
      if (-not $descendantsAlive -and $stdout.IsCompleted -and $stderr.IsCompleted) { $completed = $true; break }
      Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $nativeDeadline)
    $timedOut = -not $completed
    if ($timedOut) {
      Update-OwnedControlTree
      Stop-OwnedControlTree
      # Do not retry while an unobserved descendant still holds an output pipe.
      if (-not $stdout.Wait(5000) -or -not $stderr.Wait(5000)) { throw 'P4_4_CONTROL_OUTPUT_DRAIN_UNCERTAIN' }
    }
    return [pscustomobject]@{ ExitCode=$(if ($timedOut) {255} else {$process.ExitCode}); Stdout=$stdout.GetAwaiter().GetResult(); Stderr=$stderr.GetAwaiter().GetResult() }
  } finally {
    Stop-OwnedControlTree
    foreach ($record in $owned.Values) { $record.Process.Dispose() }
    $process.Dispose()
  }
}

function Assert-P44NativeSuccess($Result, [string]$Stage) {
  if ($Result.ExitCode -ne 0) { throw "P4_4_${Stage}_FAILED exit=$($Result.ExitCode): $($Result.Stderr.Trim()) $($Result.Stdout.Trim())" }
}

function Assert-P44LocalDirectory([string]$Directory, [string]$ExpectedName, [string]$Owner) {
  $root = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\','/')
  $resolved = [IO.Path]::GetFullPath($Directory).TrimEnd('\','/')
  if ($resolved -cne [IO.Path]::GetFullPath((Join-Path $root $ExpectedName))) { throw 'P4_4_LOCAL_PATH_ESCAPE' }
  $item = Get-Item -LiteralPath $resolved -Force
  if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'P4_4_LOCAL_PATH_LINK' }
  $marker = Join-Path $resolved 'owner'
  $markerItem = Get-Item -LiteralPath $marker -Force
  if ($markerItem.PSIsContainer -or ($markerItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or [IO.File]::ReadAllText($marker).Trim() -cne $Owner) { throw 'P4_4_LOCAL_OWNER_MISMATCH' }
}

function Remove-P44OwnedStage([string]$Directory, [string]$RunId, [string]$Owner) {
  Assert-P44LocalDirectory $Directory "jnbk-p44-stage-$RunId" $Owner
  $pending = [Collections.Generic.Stack[string]]::new()
  $pending.Push($Directory)
  while ($pending.Count -gt 0) {
    foreach ($entry in @(Get-ChildItem -LiteralPath $pending.Pop() -Force)) {
      if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'P4_4_STAGE_LINK_REFUSES_REMOVAL' }
      if ($entry.PSIsContainer) { $pending.Push($entry.FullName) }
    }
  }
  Remove-Item -LiteralPath $Directory -Recurse -Force
}

function Assert-P44FinalReceipt($Final, $Workflow, $Parent) {
  foreach ($receipt in @($Final,$Workflow)) {
    if ($receipt.proofRunId -cne $Parent.proofRunId -or $receipt.repositorySha -cne $Parent.repositorySha -or $receipt.inputManifestAggregate -cne $Parent.inputManifestAggregate) { throw 'P4_4_RECEIPT_AUTHORITY_MISMATCH' }
  }
  if (($Workflow.exitCode -isnot [int] -and $Workflow.exitCode -isnot [long]) -or ($Final.exitCode -isnot [int] -and $Final.exitCode -isnot [long]) -or $Workflow.exitCode -ne $Final.exitCode) { throw 'P4_4_RECEIPT_EXIT_DISAGREEMENT' }
  if ($Workflow.workspaceResidual -ne 0 -or $Workflow.childProcessResidual -ne 0) { throw 'P4_4_WORKSPACE_CLEANUP_NOT_PROVEN' }
  if ($Workflow.exitCode -ne 0) { return }
  if ($Workflow.status -cne 'COMPLETE' -or $Workflow.runnerStarted -ne $true -or $Workflow.runnerFinished -ne $true -or $Workflow.runnerReceiptAccepted -ne $true -or @($Final.cleanupFailures).Count -ne 0) { throw 'P4_4_RECEIPT_COMPLETION_NOT_PROVEN' }
  if ($Final.schemaVersion -ne 2 -or $Final.status -cne 'COMPLETE' -or $Final.executionMode -cne 'HomelabHost' -or $Final.tunnelRestarts -ne 0) { throw 'P4_4_FINAL_RECEIPT_INVALID' }
  foreach ($name in @('containerResidual','volumeResidual','networkResidual','remoteTempResidual','childProcessResidual','tunnelResidual')) {
    if ($null -eq $Final.cleanup.$name -or $Final.cleanup.$name -ne 0) { throw "P4_4_CLEANUP_NOT_PROVEN_$name" }
  }
  if ($Final.protected.equal -ne $true -or [string]::IsNullOrWhiteSpace($Final.protected.before.app) -or [string]::IsNullOrWhiteSpace($Final.protected.before.nginx) -or $Final.protected.before.app -cne $Final.protected.after.app -or $Final.protected.before.nginx -cne $Final.protected.after.nginx) { throw 'P4_4_PROTECTED_RUNTIME_CHANGED' }
  $records = @($Final.fileExecutions)
  if ($records.Count -ne 2) { throw 'P4_4_FILE_EXECUTION_COUNT_INVALID' }
  foreach ($spec in @(@('service-publication-transaction-participant.integration.test.ts',3),@('service-publication-transaction.integration.test.ts',5))) {
    $record = @($records | Where-Object { $_.testFile -ceq $spec[0] })
    if ($record.Count -ne 1 -or $record[0].attempts -ne 1 -or $record[0].exitCode -ne 0 -or $record[0].outcome -cne 'PASS' -or $record[0].interrupted -ne $false -or $record[0].tunnelRestartsDuringAttempt -ne 0 -or $record[0].testsPassed -ne $spec[1] -or $record[0].testsTotal -ne $spec[1] -or $record[0].testsFailed -ne 0 -or $null -eq $record[0].testsSkipped -or $record[0].testsSkipped -ne 0) { throw 'P4_4_FIRST_ATTEMPT_EIGHT_CASES_NOT_PROVEN' }
  }
}

function Assert-P44WorkflowFailureReceipt($Workflow, $Parent) {
  if ($Workflow.schemaVersion -ne 1 -or $Workflow.receiptType -cne 'P4_4_WORKFLOW_FINAL' -or $Workflow.proofRunId -cne $Parent.proofRunId -or $Workflow.repositorySha -cne $Parent.repositorySha -or $Workflow.inputManifestAggregate -cne $Parent.inputManifestAggregate -or $Workflow.repositoryBranch -cne 'v2/main' -or $Workflow.authority -cnotin @($Parent.authority,'UNKNOWN') -or ($Workflow.exitCode -isnot [int] -and $Workflow.exitCode -isnot [long]) -or $Workflow.exitCode -le 0 -or $Workflow.status -cne 'FAILED' -or $Workflow.workspaceResidual -ne 0 -or $Workflow.childProcessResidual -ne 0) { throw 'P4_4_WORKFLOW_FAILURE_RECEIPT_INVALID' }
}

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'P4_4_WINDOWS_LAUNCHER_REQUIRED' }
if ([string]::IsNullOrWhiteSpace($ProofRunId)) {
  if ($Resume) { throw 'P4_4_RESUME_REQUIRES_RUN_ID' }
  $ProofRunId = [guid]::NewGuid().ToString('N')
}
$controlMutex = [Threading.Mutex]::new($false, "Local\JNBK-P44-$ProofRunId")
$controlOwned = $false
try {
try { $controlOwned = $controlMutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $controlOwned = $true }
if (-not $controlOwned) { throw 'P4_4_LOCAL_CONTROL_ALREADY_ACTIVE' }
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$expectedFiles = @('service-publication-transaction-participant.integration.test.ts','service-publication-transaction.integration.test.ts')
if ($TestFileNames.Count -eq 0) { $TestFileNames = $expectedFiles }
if ($TestFileNames.Count -ne 2 -or @($TestFileNames | Sort-Object -Unique).Count -ne 2 -or @($TestFileNames | Where-Object { $_ -cnotin $expectedFiles }).Count -ne 0) { throw 'P4_4_EXACT_TWO_FILES_REQUIRED' }
$TestFileNames = $expectedFiles
$localReceiptDirectory = Join-Path ([IO.Path]::GetTempPath()) "jnbk-p44-receipt-$ProofRunId"
$stageRoot = Join-Path ([IO.Path]::GetTempPath()) "jnbk-p44-stage-$ProofRunId"
$parentPath = Join-Path $localReceiptDirectory '00-parent-manifest.json'
$bundlePath = Join-Path $stageRoot 'bundle.tar.gz'
if ($Resume) {
  if (-not (Test-Path -LiteralPath $parentPath -PathType Leaf)) { throw 'P4_4_RESUME_PARENT_RECEIPT_REQUIRED' }
  $parent = Get-Content -LiteralPath $parentPath -Raw | ConvertFrom-Json
  if ($parent.proofRunId -cne $ProofRunId -or $parent.repositorySha -notmatch '^[0-9a-f]{40}$' -or $parent.inputManifestAggregate -notmatch '^[0-9a-f]{64}$' -or $parent.repositoryBranch -cne 'v2/main' -or $parent.authority -notin @('DEVELOPMENT_CANDIDATE','COMMITTED')) { throw 'P4_4_RESUME_AUTHORITY_INVALID' }
  $Authority = $parent.authority
} else {
  if ((Test-Path -LiteralPath $localReceiptDirectory) -or (Test-Path -LiteralPath $stageRoot)) { throw 'P4_4_RUN_ID_ALREADY_EXISTS' }
  Push-Location $repoRoot
  try {
    & (Join-Path $PSScriptRoot 'run-service-gig-mongo.ps1') -ValidateTestFileNames -TestFileNames $TestFileNames | Write-Output
    if ($LASTEXITCODE -ne 0) { throw 'P4_4_SELECTION_VALIDATION_FAILED' }
  } finally { Pop-Location }
  $built = Invoke-P44Native 'node' @('tests/integration/p4-4-input-manifest.mjs','--authority',$Authority)
  Assert-P44NativeSuccess $built 'INPUT_MANIFEST'
  $manifest = $built.Stdout | ConvertFrom-Json
  if ($manifest.schemaVersion -ne 2 -or $manifest.repositorySha -notmatch '^[0-9a-f]{40}$' -or $manifest.repositoryBranch -cne 'v2/main' -or $manifest.aggregateSha256 -notmatch '^[0-9a-f]{64}$') { throw 'P4_4_INPUT_AUTHORITY_INVALID' }
  $parent = [pscustomobject]@{ schemaVersion=2; receiptType='P4_4_PARENT_OWNED_DURABLE_RECEIPT'; proofRunId=$ProofRunId; repositorySha=$manifest.repositorySha; repositoryBranch=$manifest.repositoryBranch; authority=$Authority; inputManifestAggregate=$manifest.aggregateSha256; testFileNames=$TestFileNames; bundleSha256=''; startedAtUtc=[DateTime]::UtcNow.ToString('o') }
  $owner = "$ProofRunId $($parent.repositorySha) $($parent.inputManifestAggregate)"
  foreach ($directory in @($localReceiptDirectory,$stageRoot)) {
    New-Item -ItemType Directory -Path $directory | Out-Null
    [IO.File]::WriteAllText((Join-Path $directory 'owner'),$owner+"`n",[Text.UTF8Encoding]::new($false))
  }
  $proofDir = Join-Path $stageRoot 'proof'
  $bundleDir = Join-Path $stageRoot 'bundle'
  New-Item -ItemType Directory -Path $proofDir,$bundleDir | Out-Null
  $archive = Join-Path $stageRoot 'base.tar'
  Assert-P44NativeSuccess (Invoke-P44Native 'git' @('archive','--format=tar','-o',$archive,$parent.repositorySha)) 'GIT_ARCHIVE'
  Assert-P44NativeSuccess (Invoke-P44Native 'tar' @('-xf',$archive,'-C',$proofDir)) 'ARCHIVE_EXTRACT'
  if ($Authority -ceq 'COMMITTED') {
    Assert-P44NativeSuccess (Invoke-P44Native 'node' @('tests/integration/p4-4-input-manifest.mjs','--materialize-committed',$proofDir,'--expected-sha',$parent.repositorySha,'--expected-aggregate',$parent.inputManifestAggregate)) 'COMMITTED_MATERIALIZE'
  }
  foreach ($entry in @($manifest.files | Where-Object { $Authority -ceq 'DEVELOPMENT_CANDIDATE' })) {
    $destination = Join-Path $proofDir $entry.path
    $destinationParent = Split-Path -Parent $destination
    if (-not (Test-Path -LiteralPath $destinationParent)) { New-Item -ItemType Directory -Path $destinationParent -Force | Out-Null }
    Copy-Item -LiteralPath (Join-Path $repoRoot $entry.path) -Destination $destination -Force
  }
  [IO.File]::WriteAllText((Join-Path $proofDir 'p4-4-input-manifest.json'),$built.Stdout.TrimEnd()+"`n",[Text.UTF8Encoding]::new($false))
  Assert-P44NativeSuccess (Invoke-P44Native 'node' @((Join-Path $proofDir 'tests/integration/p4-4-input-manifest.mjs'),'--verify','p4-4-input-manifest.json','--expected-sha',$parent.repositorySha,'--expected-aggregate',$parent.inputManifestAggregate,'--expected-authority',$Authority)) 'BUNDLE_VERIFY'
  Assert-P44NativeSuccess (Invoke-P44Native 'tar' @('-cf',(Join-Path $bundleDir 'proof.tar'),'-C',$proofDir,'.')) 'PROOF_ARCHIVE'
  Copy-Item -LiteralPath (Join-Path $proofDir 'tests/integration/bootstrap-p4-4-homelab-host.sh') -Destination $bundleDir
  Copy-Item -LiteralPath (Join-Path $proofDir 'p4-4-input-manifest.json') -Destination $bundleDir
  Assert-P44NativeSuccess (Invoke-P44Native 'tar' @('-czf',$bundlePath,'-C',$bundleDir,'.')) 'BUNDLE_ARCHIVE'
  $parent.bundleSha256 = (Get-FileHash -LiteralPath $bundlePath -Algorithm SHA256).Hash.ToLowerInvariant()
  [IO.File]::WriteAllText((Join-Path $localReceiptDirectory '01-input-manifest.json'),$built.Stdout.TrimEnd()+"`n",[Text.UTF8Encoding]::new($false))
  $parent | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $parentPath -Encoding UTF8
}
$owner = "$ProofRunId $($parent.repositorySha) $($parent.inputManifestAggregate)"
Assert-P44LocalDirectory $localReceiptDirectory "jnbk-p44-receipt-$ProofRunId" $owner
if (Test-Path -LiteralPath $stageRoot) { Assert-P44LocalDirectory $stageRoot "jnbk-p44-stage-$ProofRunId" $owner }
else {
  New-Item -ItemType Directory -Path $stageRoot | Out-Null
  [IO.File]::WriteAllText((Join-Path $stageRoot 'owner'),$owner+"`n",[Text.UTF8Encoding]::new($false))
}
$workspace = "/tmp/jnbk-p44-bundle-$ProofRunId"
$remoteReceiptDirectory = "/tmp/jnbk-p44-receipt-$ProofRunId"
$sshOptions = @('-o','BatchMode=yes','-o','LogLevel=ERROR','-o','ConnectTimeout=15','-o','ServerAliveInterval=5','-o','ServerAliveCountMax=2')
$remoteCheck = @'
set -eu
test "$(hostname)" = proof-host || exit 80
for d in '__WS__' '__RD__'; do
  if test -e "$d" || test -L "$d"; then
    test -d "$d" && test ! -L "$d" && test -O "$d" || exit 81
    test "$(stat -c %a "$d")" = 700 || exit 81
    test -f "$d/owner" && test ! -L "$d/owner" || exit 81
    test "$(cat "$d/owner")" = '__OWNER__' || exit 81
  fi
done
'@.Replace('__WS__',$workspace).Replace('__RD__',$remoteReceiptDirectory).Replace('__OWNER__',$owner)
$stateCommand = $remoteCheck + "`nif test -f '$remoteReceiptDirectory/workflow-final.json'; then printf 'FINAL\n'; elif test -f '$remoteReceiptDirectory/launch-claimed' || test -d '$workspace/launch-claimed'; then printf 'RUNNING\n'; elif test -d '$workspace'; then printf 'STAGING\n'; else printf 'ABSENT\n'; fi"
$prepareCommand = $remoteCheck + "`numask 077; for d in '$workspace' '$remoteReceiptDirectory'; do if test ! -e `"`$d`"; then mkdir -m 700 -- `"`$d`"; printf '%s\n' '$owner' > `"`$d/owner`"; fi; done"
$deadline = [DateTime]::UtcNow.AddMinutes(45)
$controlRecoveries = 0
$previousState = ''
$lastProgress = [DateTime]::MinValue
Write-Output "PROOF_RUN_ID=$ProofRunId"
Write-Output "REPOSITORY_SHA=$($parent.repositorySha)"
Write-Output "INPUT_MANIFEST_AGGREGATE=$($parent.inputManifestAggregate)"
Write-Output "EXECUTION_MODE=HomelabHostDetached AUTHORITY=$Authority"
Write-Output "LOCAL_PARENT_MANIFEST=$parentPath"
while ([DateTime]::UtcNow -lt $deadline) {
  $stateResult = Invoke-P44Native 'ssh' ($sshOptions + @('proof-host',$stateCommand))
  if ($stateResult.ExitCode -eq 255) { $controlRecoveries++; Start-Sleep -Seconds 5; continue }
  Assert-P44NativeSuccess $stateResult 'STATE_INSPECTION'
  $state = $stateResult.Stdout.Trim()
  if ($state -cne $previousState -or ([DateTime]::UtcNow - $lastProgress).TotalSeconds -ge 30) {
    Write-Output "P4_4_STATE=$state CONTROL_RECOVERIES=$controlRecoveries"
    $previousState = $state; $lastProgress = [DateTime]::UtcNow
  }
  if ($state -ceq 'FINAL') { break }
  if ($state -ceq 'RUNNING') { Start-Sleep -Seconds 5; continue }
  if ($state -cnotin @('ABSENT','STAGING')) { throw 'P4_4_REMOTE_STATE_INVALID' }
  if (-not (Test-Path -LiteralPath $bundlePath -PathType Leaf) -or $parent.bundleSha256 -notmatch '^[0-9a-f]{64}$' -or (Get-FileHash -LiteralPath $bundlePath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $parent.bundleSha256) { throw 'P4_4_RESUME_BUNDLE_MISSING_OR_CHANGED' }
  $prepared = Invoke-P44Native 'ssh' ($sshOptions + @('proof-host',$prepareCommand))
  if ($prepared.ExitCode -eq 255) { $controlRecoveries++; continue }
  Assert-P44NativeSuccess $prepared 'REMOTE_PREPARE'
  $upload = Invoke-P44Native 'scp' ($sshOptions + @($bundlePath,"proof-host:$workspace/bundle.tar.gz.part")) 120
  if ($upload.ExitCode -eq 255) { $controlRecoveries++; continue }
  Assert-P44NativeSuccess $upload 'BUNDLE_UPLOAD'
  $launchCommand = $remoteCheck + "`nset -eu; umask 077; if test -f '$remoteReceiptDirectory/launch-claimed' || test -d '$workspace/launch-claimed'; then exit 0; fi; test `"`$(sha256sum '$workspace/bundle.tar.gz.part' | cut -d ' ' -f 1)`" = '$($parent.bundleSha256)' || exit 82; mv -- '$workspace/bundle.tar.gz.part' '$workspace/bundle.tar.gz'; tar --no-same-owner --no-same-permissions --no-overwrite-dir -xzf '$workspace/bundle.tar.gz' -C '$workspace'; env -i PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 LC_ALL=C.UTF-8 bash --noprofile --norc '$workspace/bootstrap-p4-4-homelab-host.sh' '$ProofRunId' '$($parent.repositorySha)' 'v2/main' '$($TestFileNames -join ',')' '$($parent.inputManifestAggregate)'"
  $launched = Invoke-P44Native 'ssh' ($sshOptions + @('proof-host',$launchCommand))
  if ($launched.ExitCode -eq 255) { $controlRecoveries++; continue }
  Assert-P44NativeSuccess $launched 'DETACHED_LAUNCH'
  Write-Output $launched.Stdout.Trim()
  # Each control process has exited; only the remotely detached worker continues.
}
if ($state -cne 'FINAL') { throw "P4_4_CONTROL_DEADLINE_SAME_RUN_RESUMABLE=$ProofRunId" }
$downloadRoot = Join-Path $stageRoot 'download'
if (-not (Test-Path -LiteralPath $downloadRoot)) { New-Item -ItemType Directory -Path $downloadRoot | Out-Null }
$retrieved = $false
for ($attempt = 1; $attempt -le 5; $attempt++) {
  $download = Invoke-P44Native 'scp' ($sshOptions + @('-r',"proof-host:$remoteReceiptDirectory",$downloadRoot)) 120
  if ($download.ExitCode -eq 0) { $retrieved = $true; break }
  if ($download.ExitCode -ne 255) { Assert-P44NativeSuccess $download 'RECEIPT_RETRIEVAL' }
  $controlRecoveries++; Start-Sleep -Seconds 5
}
if (-not $retrieved) { throw "P4_4_RECEIPT_RETRIEVAL_SAME_RUN_RESUMABLE=$ProofRunId" }
$downloaded = Join-Path $downloadRoot "jnbk-p44-receipt-$ProofRunId"
foreach ($file in @(Get-ChildItem -LiteralPath $downloaded -Force)) {
  if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Name -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$' -or $file.Name -ceq '00-parent-manifest.json') { throw 'P4_4_UNEXPECTED_RECEIPT_PATH' }
  if ($file.Name -cne 'owner') { Copy-Item -LiteralPath $file.FullName -Destination $localReceiptDirectory -Force }
}
$workflow = Get-Content -LiteralPath (Join-Path $localReceiptDirectory 'workflow-final.json') -Raw | ConvertFrom-Json
$finalPath = Join-Path $localReceiptDirectory '99-final-receipt.json'
if (Test-Path -LiteralPath $finalPath -PathType Leaf) {
  $final = Get-Content -LiteralPath $finalPath -Raw | ConvertFrom-Json
  Assert-P44FinalReceipt $final $workflow $parent
} else {
  Assert-P44WorkflowFailureReceipt $workflow $parent
}
$exitCode = [int]$workflow.exitCode
[ordered]@{ proofRunId=$ProofRunId; repositorySha=$parent.repositorySha; inputManifestAggregate=$parent.inputManifestAggregate; authority=$Authority; exitCode=$exitCode; controlRecoveries=$controlRecoveries; mongoDataPathTunnelRestarts=0; finishedAtUtc=[DateTime]::UtcNow.ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $localReceiptDirectory '100-parent-result.json') -Encoding UTF8
Remove-P44OwnedStage $stageRoot $ProofRunId $owner
Write-Output "LOCAL_RECEIPTS_CAPTURED=$localReceiptDirectory"
Write-Output "FINAL_EXIT_CODE=$exitCode"
exit $exitCode
} finally {
  if ($controlOwned) { $controlMutex.ReleaseMutex() }
  $controlMutex.Dispose()
}
