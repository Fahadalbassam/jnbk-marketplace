[CmdletBinding()]
param(
  [string[]]$TestFileNames = @(),
  [switch]$ValidateTestFileNames,
  [ValidateSet("LaptopTunnel", "HomelabHost", "HomelabHostDetached")]
  [string]$ExecutionMode = "LaptopTunnel",
  [ValidatePattern("^[0-9a-f]{32}$|^$")]
  [string]$ProofRunId = ""
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $false
$script:homelabHostExecution = ($ExecutionMode -eq "HomelabHost")
$script:runStartedAtUtc = [DateTime]::UtcNow.ToString("o")
$script:fileExecutionRecords = [System.Collections.Generic.List[object]]::new()
$script:attemptRecords = [System.Collections.Generic.List[object]]::new()
$script:physicalBasenames = @(
  "service-publication-transaction-participant.integration.test.ts",
  "service-publication-transaction.integration.test.ts"
)

function New-SafeToken([int]$Length) {
  $alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
  $bytes = New-Object byte[] ($Length)
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  -join ($bytes | ForEach-Object { $alphabet[$_ % $alphabet.Length] })
}

function New-LoopbackPort {
  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
  try {
    $listener.Start()
    return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
  } finally {
    $listener.Stop()
  }
}

function New-CryptoRandomBytes([int]$Length) {
  $bytes = New-Object byte[] ($Length)
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  return $bytes
}

$sshOptions = @(
  "-o", "BatchMode=yes",
  "-o", "LogLevel=ERROR",
  "-o", "ConnectTimeout=15"
)

function Test-P44HomelabHostTarget {
  if ($IsWindows -or $env:OS -eq "Windows_NT") {
    return $false
  }
  if ($null -eq (Get-Command node -ErrorAction SilentlyContinue)) {
    return $false
  }
  foreach ($executable in @("bash")) {
    if ($null -eq (Get-Command $executable -ErrorAction SilentlyContinue)) {
      return $false
    }
  }
  $hostnameResult = & hostname 2>$null
  if ($LASTEXITCODE -ne 0 -or ([string]$hostnameResult).Trim() -cne "proof-host") {
    return $false
  }
  $dockerResult = Invoke-LocalHomelabResult "sudo -n docker version --format '{{.Server.Os}}|{{.Server.Arch}}'"
  if (
    $dockerResult.ExitCode -ne 0 -or
    @($dockerResult.Output).Count -ne 1 -or
    ([string]$dockerResult.Output[0]).Trim() -notmatch "^linux\|(?:amd64|arm64)$"
  ) {
    return $false
  }
  return $true
}

function Invoke-LocalHomelabResult([string]$Command, [string]$InputText = "") {
  # These are generated harness commands, never arbitrary caller shell text.
  # An explicit socket overrides both environment and persisted Docker contexts.
  $isolatedCommand = $Command.Replace(
    "sudo -n docker ", "sudo -n docker --host unix:///var/run/docker.sock "
  )
  $info = [System.Diagnostics.ProcessStartInfo]::new()
  $info.FileName = (Get-Command bash -ErrorAction Stop).Source
  $info.UseShellExecute = $false
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $info.Environment.Clear()
  foreach ($name in @("PATH", "HOME", "TMPDIR", "TEMP", "TMP")) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($null -ne $value) { $info.Environment[$name] = $value }
  }
  $info.Environment["LC_ALL"] = "C"
  $info.Environment["LANG"] = "C"
  $info.ArgumentList.Add("-c")
  $info.ArgumentList.Add($isolatedCommand)
  $process = [System.Diagnostics.Process]::new()
  $process.StartInfo = $info
  $started = $false
  try {
    if (-not $process.Start()) { throw "P4.4 local command did not start." }
    $started = $true
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    if ($InputText.Length -gt 0) { $process.StandardInput.Write($InputText) }
    $process.StandardInput.Close()
    if (-not $process.WaitForExit(300000)) {
      $process.Kill($true)
      [void]$process.WaitForExit(10000)
      throw "P4.4 local command exceeded its bounded runtime."
    }
    if (-not [System.Threading.Tasks.Task]::WhenAll([System.Threading.Tasks.Task[]]@($stdoutTask, $stderrTask)).Wait(10000)) {
      throw "P4.4 local command output did not close within its bounded runtime."
    }
    $stdout = $stdoutTask.GetAwaiter().GetResult()
    $stderr = $stderrTask.GetAwaiter().GetResult()
    return [pscustomobject]@{
      ExitCode = [int]$process.ExitCode
      Output = @($stdout.TrimEnd() -split "\r?\n" | Where-Object { $_.Length -gt 0 })
      # Callers use fixed safe classifications; never persist raw shell stderr.
      HadStandardError = ($stderr.Length -gt 0)
    }
  } finally {
    if ($started -and -not $process.HasExited) {
      $process.Kill($true)
      [void]$process.WaitForExit(10000)
    }
    $process.Dispose()
  }
}

function Invoke-LocalHomelabWithInput(
  [string]$Command,
  [string]$InputText,
  [int]$MaxAttempts = 5
) {
  # Local shell failures are not SSH transport failures and are never retried.
  $result = Invoke-LocalHomelabResult $Command $InputText
  if ($result.ExitCode -ne 0) {
    throw "Disposable Mongo provisioning command failed (exit $($result.ExitCode))."
  }
  return @($result.Output)
}

function Write-P44AtomicText([string]$Path, [string]$Content) {
  if (Test-Path -LiteralPath $Path) {
    throw "P4.4 receipt destination already exists."
  }
  $directory = Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($Path)) -Force
  if ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw "P4.4 receipt directory is a filesystem link."
  }
  $temporary = Join-Path $directory.FullName (".receipt-" + [guid]::NewGuid().ToString("N") + ".tmp")
  $stream = $null
  try {
    $stream = [IO.File]::Open($temporary, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes($Content)
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush($true)
    $stream.Dispose()
    $stream = $null
    [IO.File]::Move($temporary, $Path)
  } finally {
    if ($null -ne $stream) { $stream.Dispose() }
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
  }
}

function Get-P44TestCounts([string]$Output) {
  $clean = $Output -replace '\x1B\[[0-?]*[ -/]*[@-~]', ''
  $summaries = [regex]::Matches($clean, '(?m)^\s*Tests\s+([^\r\n]+)\((\d+)\)\s*$')
  if ($summaries.Count -eq 0) {
    return [ordered]@{ passed = 0; failed = 0; total = 0; skipped = 0; observed = $false }
  }
  $summary = $summaries[$summaries.Count - 1]
  $counts = [ordered]@{ passed = 0; failed = 0; total = [int]$summary.Groups[2].Value; skipped = 0; observed = $true }
  foreach ($kind in @("passed", "failed", "skipped", "todo")) {
    $match = [regex]::Match($summary.Groups[1].Value, "(\d+)\s+$kind\b")
    if ($match.Success) {
      if ($kind -eq "todo") { $counts.skipped += [int]$match.Groups[1].Value }
      else { $counts[$kind] = [int]$match.Groups[1].Value }
    }
  }
  return $counts
}

function Test-P44PhysicalSelection([object[]]$Files) {
  $names = @($Files | ForEach-Object { $_.Name })
  return $names.Count -eq 2 -and
    $names -ccontains "service-publication-transaction-participant.integration.test.ts" -and
    $names -ccontains "service-publication-transaction.integration.test.ts"
}

function Get-P44ProofIdentity([string]$RunId) {
  $workspace = "/tmp/jnbk-p44-bundle-$RunId"
  $proofRoot = "$workspace/proof"
  $receiptDirectory = "/tmp/jnbk-p44-receipt-$RunId"
  if ([IO.Path]::GetFullPath((Get-Location).Path).TrimEnd('/') -cne $proofRoot) {
    throw "P4.4 proof workspace does not match the run identity."
  }
  foreach ($path in @($workspace, $proofRoot, $receiptDirectory, "$proofRoot/p4-4-input-manifest.json", "$workspace/owner", "$receiptDirectory/owner")) {
    $item = Get-Item -LiteralPath $path -Force -ErrorAction Stop
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      throw "P4.4 proof identity path is a filesystem link."
    }
  }
  $manifest = Get-Content -LiteralPath "$proofRoot/p4-4-input-manifest.json" -Raw | ConvertFrom-Json
  if ($manifest.schemaVersion -ne 2 -or $manifest.repositorySha -cnotmatch '^[0-9a-f]{40}$' -or $manifest.aggregateSha256 -cnotmatch '^[0-9a-f]{64}$') {
    throw "P4.4 proof manifest identity is invalid."
  }
  $owner = "$RunId $($manifest.repositorySha) $($manifest.aggregateSha256)"
  foreach ($marker in @("$workspace/owner", "$receiptDirectory/owner")) {
    if ((Get-Content -LiteralPath $marker -Raw).TrimEnd("`r", "`n") -cne $owner) {
      throw "P4.4 proof ownership identity does not match."
    }
  }
  $ownership = Invoke-LocalHomelabResult "for p in '$workspace' '$proofRoot' '$receiptDirectory'; do test `"`$(stat -c '%u|%a' -- `"`$p`")`" = `"`$(id -u)|700`" || exit 1; done"
  if ($ownership.ExitCode -ne 0) { throw "P4.4 proof directories require current-user ownership and mode 700." }
  return [pscustomobject]@{ repositorySha = $manifest.repositorySha; aggregate = $manifest.aggregateSha256; receiptDirectory = $receiptDirectory }
}

function New-P44FinalReceipt(
  [string]$RunId, [object]$Identity, [bool]$TestsCompleted,
  [object]$Cleanup, [object]$ProtectedBefore, [object]$ProtectedAfter,
  [string[]]$CleanupFailures, [int]$TunnelRestarts, [string]$FailureSummary
) {
  $protectedEqual = $null -ne $ProtectedBefore.app -and $null -ne $ProtectedBefore.nginx -and
    $ProtectedBefore.app -ceq $ProtectedAfter.app -and $ProtectedBefore.nginx -ceq $ProtectedAfter.nginx
  $cleanupPassed = $CleanupFailures.Count -eq 0 -and $protectedEqual
  foreach ($key in @("containerResidual", "volumeResidual", "networkResidual", "remoteTempResidual", "childProcessResidual", "tunnelResidual")) {
    if ($Cleanup[$key] -cne 0) { $cleanupPassed = $false }
  }
  $acceptedFiles = $script:fileExecutionRecords.Count -eq 2 -and $TunnelRestarts -eq 0
  foreach ($basename in $script:physicalBasenames) {
    $records = @($script:fileExecutionRecords | Where-Object { $_.testFile -ceq $basename })
    $expected = if ($basename -eq "service-publication-transaction-participant.integration.test.ts") { 3 } else { 5 }
    if ($records.Count -ne 1) { $acceptedFiles = $false; continue }
    $record = $records[0]
    if ($record.attempts -ne 1 -or $record.exitCode -ne 0 -or $record.outcome -cne "PASS" -or
      $record.interrupted -or $record.tunnelRestartsDuringAttempt -ne 0 -or
      $record.testsPassed -ne $expected -or $record.testsTotal -ne $expected -or
      $record.testsFailed -ne 0 -or $record.testsSkipped -ne 0) { $acceptedFiles = $false }
  }
  $complete = $TestsCompleted -and $cleanupPassed -and $acceptedFiles
  return [ordered]@{
    schemaVersion = 2
    receiptType = "P4_4_FINAL_RUN_RECEIPT"
    proofRunId = $RunId
    executionMode = $ExecutionMode
    repositorySha = $Identity.repositorySha
    inputManifestAggregate = $Identity.aggregate
    status = $(if ($complete) { "COMPLETE" } else { "FAILED" })
    exitCode = $(if ($complete) { 0 } else { 1 })
    startedAtUtc = $script:runStartedAtUtc
    finishedAtUtc = [DateTime]::UtcNow.ToString("o")
    tunnelRestarts = $TunnelRestarts
    selectedFiles = @($script:physicalBasenames)
    fileExecutions = @($script:fileExecutionRecords.ToArray())
    attemptRecords = @($script:attemptRecords.ToArray())
    cleanup = $Cleanup
    cleanupFailures = @($CleanupFailures)
    protected = [ordered]@{ before = $ProtectedBefore; after = $ProtectedAfter; equal = $protectedEqual }
    failureSummary = $FailureSummary
  }
}

function Invoke-RemoteResult([string]$Command) {
  if ($script:homelabHostExecution) {
    return Invoke-LocalHomelabResult $Command
  }
  $output = @(& ssh @sshOptions "proof-host" $Command 2>$null)
  $exitCode = $LASTEXITCODE
  return [pscustomobject]@{
    ExitCode = [int]$exitCode
    Output = $output
  }
}

function Invoke-RemoteResultWithRetry(
  [string]$Command,
  [int]$MaxAttempts = 5
) {
  if ($script:homelabHostExecution) { return Invoke-LocalHomelabResult $Command }
  $lastResult = $null
  for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
    try {
      $lastResult = Invoke-RemoteResult $Command
      if ($lastResult.ExitCode -ne 255) {
        return $lastResult
      }
    } catch {
      if ($attempt -eq $MaxAttempts) {
        throw
      }
    }
    if ($attempt -lt $MaxAttempts) {
      Start-Sleep -Seconds 2
    }
  }
  return $lastResult
}

function Invoke-Remote([string]$Command) {
  $result = Invoke-RemoteResultWithRetry $Command
  if ($result.ExitCode -ne 0) {
    throw "Remote disposable Mongo harness command failed."
  }
  return @($result.Output)
}

function Invoke-RemoteWithInput(
  [string]$Command,
  [string]$InputText,
  [int]$MaxAttempts = 5
) {
  if ($script:homelabHostExecution) {
    return Invoke-LocalHomelabWithInput $Command $InputText $MaxAttempts
  }
  for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
    try {
      $result = $InputText | & ssh @sshOptions "proof-host" $Command 2>$null
      $exitCode = $LASTEXITCODE
    } catch {
      if ($attempt -eq $MaxAttempts) {
        throw
      }
      Start-Sleep -Seconds 2
      continue
    }
    if ($exitCode -eq 0) {
      return @($result)
    }
    if ($exitCode -ne 255 -or $attempt -eq $MaxAttempts) {
      throw "Remote disposable Mongo harness command failed."
    }
    Start-Sleep -Seconds 2
  }
  throw "Remote disposable Mongo harness command failed."
}

function Get-ProtectedContainerState([string]$Name) {
  $result = @(Invoke-Remote "sudo -n docker version --format '{{.Server.Version}}' >/dev/null && sudo -n docker inspect -f '{{.Id}}|{{if .State.Running}}running{{else}}stopped{{end}}|{{.RestartCount}}|{{json .NetworkSettings.Networks}}' -- '$Name'")
  if ($result.Count -ne 1 -or ([string]$result[0]).Trim() -notmatch '^[0-9a-f]{64}\|(running|stopped)\|[0-9]+\|\{.*\}$') {
    throw "Protected homelab container state could not be determined."
  }
  return ([string]$result[0]).Trim()
}

function Assert-P44ContainerMountIsolation([string]$Name, [string]$ExpectedVolume) {
  $rows = @(Invoke-Remote "sudo -n docker inspect -f '{`"mounts`":{{json .Mounts}},`"tmpfs`":{{json .HostConfig.Tmpfs}}}' -- '$Name'")
  try {
    if ($rows.Count -ne 1) {
      throw "invalid mount response"
    }
    $inspection = ([string]$rows[0]) | ConvertFrom-Json -ErrorAction Stop
    $mounts = @($inspection.mounts)
    $volumes = @($mounts | Where-Object { $_.Type -ceq "volume" })
    $configMounts = @($mounts | Where-Object { $_.Destination -ceq "/data/configdb" })
    $configTmpfs = $inspection.tmpfs.PSObject.Properties['/data/configdb']
    if ($volumes.Count -ne 1 -or $volumes[0].Name -cne $ExpectedVolume -or
      $volumes[0].Destination -cne "/data/db" -or $null -eq $configTmpfs -or
      [string]::IsNullOrWhiteSpace([string]$configTmpfs.Value) -or $configMounts.Count -gt 1 -or
      ($configMounts.Count -eq 1 -and $configMounts[0].Type -cne "tmpfs")) { throw "unexpected mount" }
  } catch { throw "Disposable Mongo container mount isolation was not established." }
}

function Test-LocalTunnel([int]$Port) {
  try {
    $client = [System.Net.Sockets.TcpClient]::new()
    $task = $client.ConnectAsync([System.Net.IPAddress]::Loopback, $Port)
    if (-not $task.Wait(1000)) {
      return $false
    }
    return $client.Connected
  } catch {
    return $false
  } finally {
    if ($null -ne $client) {
      $client.Dispose()
    }
  }
}

function Start-LocalTunnel(
  [object[]]$Arguments,
  [int]$Port,
  [int]$MaxAttempts = 5
) {
  for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
    $process = Start-Process -FilePath "ssh" -ArgumentList $Arguments -WindowStyle Hidden -PassThru
    for ($probe = 1; $probe -le 15; $probe++) {
      if (Test-LocalTunnel $Port) {
        return $process
      }
      if ($process.HasExited) {
        break
      }
      Start-Sleep -Milliseconds 500
    }
    if (-not $process.HasExited) {
      Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
      [void]$process.WaitForExit(5000)
    }
    $process.Dispose()
    if ($attempt -lt $MaxAttempts) {
      Start-Sleep -Seconds 2
    }
  }
  throw "Disposable Mongo SSH tunnel did not become reachable."
}

function Get-CanonicalIntegrationDirectory {
  $integrationPath = "tests/integration"
  if (-not (Test-Path -LiteralPath $integrationPath -PathType Container)) {
    throw "Integration test directory is unavailable."
  }
  $rootItem = Get-Item -LiteralPath $integrationPath -Force
  if ($rootItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw "Integration test directory is a filesystem link or reparse point."
  }
  return [System.IO.Path]::GetFullPath($rootItem.FullName).TrimEnd('\')
}

function Resolve-IntegrationTestBasename(
  [string]$Name,
  [string]$IntegrationDir,
  [System.Collections.Generic.Dictionary[string, bool]]$Seen
) {
  if ([string]::IsNullOrWhiteSpace($Name)) {
    throw "Integration test basename must not be empty."
  }
  if (
    $Name -match '[/\\]' -or
    $Name -match '\.\.' -or
    $Name -match '[\*\?]' -or
    [System.IO.Path]::IsPathRooted($Name)
  ) {
    throw "Integration test selection rejected unsafe basename: $Name"
  }
  if (-not $Name.EndsWith(".integration.test.ts")) {
    throw "Integration test selection must use *.integration.test.ts basenames: $Name"
  }
  if ($Seen.ContainsKey($Name)) {
    throw "Integration test selection contains duplicate basename: $Name"
  }
  $Seen[$Name] = $true

  $candidate = Join-Path $IntegrationDir $Name
  if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
    throw "Integration test file is unavailable: $Name"
  }
  $item = Get-Item -LiteralPath $candidate -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw "Integration test selection rejected filesystem link: $Name"
  }
  if ($item.LinkType -eq "SymbolicLink") {
    throw "Integration test selection rejected filesystem link: $Name"
  }
  if ($item.Target) {
    foreach ($target in @($item.Target)) {
      if ([string]::IsNullOrWhiteSpace($target)) {
        continue
      }
      $targetParent = [System.IO.Path]::GetFullPath(
        [System.IO.Path]::GetDirectoryName($target)
      ).TrimEnd('\')
      if (-not $targetParent.Equals($IntegrationDir, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Integration test selection rejected filesystem link: $Name"
      }
    }
  }
  $parentPath = [System.IO.Path]::GetFullPath($item.Directory.FullName).TrimEnd('\')
  if (-not $parentPath.Equals($IntegrationDir, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Integration test selection resolved outside tests/integration: $Name"
  }
  return [System.IO.FileInfo]::new($item.FullName)
}

function Resolve-IntegrationTestFiles([string[]]$RequestedNames) {
  $integrationDir = Get-CanonicalIntegrationDirectory
  $names = if ($RequestedNames.Count -eq 0) {
    @(
      Get-ChildItem -LiteralPath $integrationDir -Filter "*.integration.test.ts" |
        ForEach-Object { $_.Name } |
        Sort-Object
    )
  } else {
    $RequestedNames
  }

  $seen = [System.Collections.Generic.Dictionary[string, bool]]::new(
    [StringComparer]::OrdinalIgnoreCase
  )
  $resolved = [System.Collections.Generic.List[System.IO.FileInfo]]::new()
  foreach ($name in $names) {
    $resolved.Add((Resolve-IntegrationTestBasename $name $integrationDir $seen))
  }

  return @($resolved | Sort-Object Name)
}

function Stop-ExactProcessTree(
  [System.Diagnostics.Process]$Process,
  [int]$TimeoutMilliseconds
) {
  if ($script:homelabHostExecution) {
    if (-not $Process.HasExited) {
      $Process.Kill($true)
      if (-not $Process.WaitForExit($TimeoutMilliseconds)) { return $false }
    }
    # The detached worker retains this entire session and verifies orphan
    # absence before publishing the separate terminal workflow receipt.
    return $Process.HasExited
  }
  if (-not $Process.HasExited) {
    & taskkill.exe /PID $Process.Id /T /F 2>$null | Out-Null
    $taskkillExitCode = $LASTEXITCODE
    if ($taskkillExitCode -ne 0 -and -not $Process.HasExited) {
      return $false
    }
  }
  return $Process.WaitForExit($TimeoutMilliseconds)
}

if ($ExecutionMode -ne "LaptopTunnel" -and $TestFileNames.Count -eq 0) {
  $TestFileNames = @($script:physicalBasenames)
}
$testFiles = @(Resolve-IntegrationTestFiles $TestFileNames)
if ($testFiles.Count -eq 0) {
  throw "Disposable Mongo integration test files are unavailable."
}
if ($ExecutionMode -ne "LaptopTunnel" -and -not (Test-P44PhysicalSelection $testFiles)) {
  throw "P4.4 homelab execution requires exactly the two publication integration files."
}
if ($ValidateTestFileNames) {
  $validated = $testFiles
  if ($validated.Count -eq 0) {
    throw "Disposable Mongo integration test files are unavailable."
  }
  Write-Output "Integration test selection validated: $($validated.Count) file(s)"
  foreach ($file in $validated) {
    Write-Output $file.Name
  }
  exit 0
}

if ($ExecutionMode -eq "HomelabHostDetached") {
  $launchParams = @{ TestFileNames = @($testFiles.Name); ProofRunId = $ProofRunId }
  & (Join-Path $PSScriptRoot "launch-p4-4-homelab-detached.ps1") @launchParams
  exit $LASTEXITCODE
}

if ($script:homelabHostExecution -and [string]::IsNullOrWhiteSpace($ProofRunId)) {
  throw "P4.4 homelab execution requires an explicit owned run identity."
}
if ($script:homelabHostExecution -and -not (Test-P44HomelabHostTarget)) {
  throw "P4.4 homelab-host execution requires isolated proof-host target."
}

$runId = if ([string]::IsNullOrWhiteSpace($ProofRunId)) {
  [guid]::NewGuid().ToString("N")
} else {
  $ProofRunId
}
$containerName = "jnbk-t2b2-mongo-$runId"
$volumeName = "jnbk-t2b2-mongo-$runId"
$networkName = "jnbk-t2b2-mongo-$runId"
$remoteTempDir = "/tmp/jnbk-t2b2-mongo-$runId"
$remoteKeyFile = "$remoteTempDir/keyfile"
$remotePasswordFile = "$remoteTempDir/root-password"
$remotePingFile = "$remoteTempDir/ping.js"
$remoteInitiateFile = "$remoteTempDir/initiate.js"
$remotePrimaryFile = "$remoteTempDir/primary.js"
$databaseName = "jnbk_t2b2_$runId"
$databaseUser = "t2b2_$runId"
$databasePassword = New-SafeToken 48
$adminUri = "mongodb://${databaseUser}:${databasePassword}@127.0.0.1:27017/admin?authSource=admin&directConnection=true&serverSelectionTimeoutMS=2000&connectTimeoutMS=2000"
$pingScript = "const admin = connect('$adminUri'); if (admin.adminCommand({ ping: 1 }).ok !== 1) quit(1);"
$initiateScript = "const admin = connect('$adminUri'); try { const status = admin.adminCommand({ replSetGetStatus: 1 }); if (status.ok === 1) quit(0); if (status.code !== 94) quit(1); } catch (error) { if (error.code !== 94) quit(1); } const result = admin.adminCommand({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.2:27017' }] } }); if (result.ok !== 1) quit(1);"
$primaryScript = "const admin = connect('$adminUri'); if (admin.adminCommand({ hello: 1 }).isWritablePrimary !== true) quit(1);"
$pingScriptBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pingScript))
$initiateScriptBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($initiateScript))
$primaryScriptBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($primaryScript))
$mongoImage = "mongo:7.0.16-jammy@sha256:f5fadd0cb9634c8f6290ab0092fdaab2a9a835738df6b5f8a296f73f93939796"
$localPort = New-LoopbackPort
$keyBytes = New-CryptoRandomBytes 96
$portBytes = New-CryptoRandomBytes 40
$keyBase64 = [Convert]::ToBase64String($keyBytes)
$tunnel = $null
$child = $null
$remotePort = $null
$identity = if ($script:homelabHostExecution) { Get-P44ProofIdentity $runId } else { $null }
$ownershipToken = New-SafeToken 32
$ownershipMarker = "$remoteTempDir/run-owner"
$ownershipAttempted = $false
$protectedBefore = [ordered]@{ app = $null; nginx = $null }
$protectedAfter = [ordered]@{ app = $null; nginx = $null }
$cleanup = [ordered]@{
  containerResidual = "UNKNOWN"; volumeResidual = "UNKNOWN"
  networkResidual = "UNKNOWN"; remoteTempResidual = "UNKNOWN"
  childProcessResidual = 0; tunnelResidual = 0
}
$cleanupFailures = [System.Collections.Generic.List[string]]::new()
$childExitCode = $null
$runFailure = $null
$testsCompleted = $false
$failureSummary = ""
$tunnelRestarts = 0

Write-Output "Disposable Mongo integration: run id $runId"

try {
  $protectedBefore.app = Get-ProtectedContainerState "jnbk-app"
  $protectedBefore.nginx = Get-ProtectedContainerState "jnbk-nginx"
  # A caller-supplied ID is never authority to adopt or delete existing resources.
  # mkdir is the atomic claim; the nonce also binds retry/recovery cleanup to us.
  $claimCommand = "sudo -n docker version --format '{{.Server.Version}}' >/dev/null || exit 60; if sudo -n test -e '$remoteTempDir' || sudo -n test -L '$remoteTempDir'; then if sudo -n test -d '$remoteTempDir' && sudo -n test ! -L '$remoteTempDir' && test `"`$(sudo -n cat -- '$ownershipMarker' 2>/dev/null)`" = '$ownershipToken'; then exit 0; fi; exit 61; fi; containers=`$(sudo -n docker container ls -a --filter 'name=^/$containerName`$' --format '{{.Names}}') || exit 62; volumes=`$(sudo -n docker volume ls --filter 'name=^$volumeName`$' --format '{{.Name}}') || exit 62; networks=`$(sudo -n docker network ls --filter 'name=^$networkName`$' --format '{{.Name}}') || exit 62; test -z `"`$containers`$volumes`$networks`" || exit 63; sudo -n mkdir -m 700 -- '$remoteTempDir' || exit 64; printf '%s\n' '$ownershipToken' | sudo -n tee -- '$ownershipMarker' >/dev/null || exit 65; sudo -n chmod 400 -- '$ownershipMarker'"
  $ownershipAttempted = $true
  $claimResult = Invoke-RemoteResultWithRetry $claimCommand
  if ($claimResult.ExitCode -ne 0) { throw "P4.4 fresh resource ownership was not established (exit $($claimResult.ExitCode))." }
  $provisionCommand = "sudo -n docker version --format '{{.Server.Version}}' >/dev/null && IFS= read -r key_material && IFS= read -r password_material && IFS= read -r ping_material && IFS= read -r initiate_material && IFS= read -r primary_material && sudo -n install -d -m 700 -- '$remoteTempDir' && printf '%s\n' `$key_material | tr -d '\r' | sudo -n tee -- '$remoteKeyFile' >/dev/null && printf '%s\n' `$password_material | tr -d '\r' | sudo -n tee -- '$remotePasswordFile' >/dev/null && printf '%s\n' `$ping_material | tr -d '\r' | base64 -d | sudo -n tee -- '$remotePingFile' >/dev/null && printf '%s\n' `$initiate_material | tr -d '\r' | base64 -d | sudo -n tee -- '$remoteInitiateFile' >/dev/null && printf '%s\n' `$primary_material | tr -d '\r' | base64 -d | sudo -n tee -- '$remotePrimaryFile' >/dev/null && unset key_material password_material ping_material initiate_material primary_material && sudo -n chmod 400 -- '$remoteKeyFile' '$remotePasswordFile' '$remotePingFile' '$remoteInitiateFile' '$remotePrimaryFile' && (sudo -n docker network inspect -- '$networkName' >/dev/null 2>&1 || sudo -n docker network create --driver bridge -- '$networkName' >/dev/null) && (sudo -n docker volume inspect -- '$volumeName' >/dev/null 2>&1 || sudo -n docker volume create -- '$volumeName' >/dev/null)"
  $provisionInput = "$keyBase64`n$databasePassword`n$pingScriptBase64`n$initiateScriptBase64`n$primaryScriptBase64`n"
  foreach ($kind in @("network", "volume")) {
    $name = if ($kind -eq "network") { $networkName } else { $volumeName }
    $inspection = "sudo -n docker $kind inspect -- '$name' >/dev/null 2>&1"
    $ownedInspection = "$inspection && test `"`$(sudo -n docker $kind inspect -f '{{index .Labels `"com.jnbk.owner-token`"}}' -- '$name')`" = '$ownershipToken'"
    $provisionCommand = $provisionCommand.Replace($inspection, $ownedInspection)
  }
  $provisionCommand = $provisionCommand.Replace("network create --driver bridge --", "network create --driver bridge --label 'com.jnbk.run-id=$runId' --label 'com.jnbk.owner-token=$ownershipToken' --")
  $provisionCommand = $provisionCommand.Replace("volume create --", "volume create --label 'com.jnbk.run-id=$runId' --label 'com.jnbk.owner-token=$ownershipToken' --")
  Invoke-RemoteWithInput $provisionCommand $provisionInput | Out-Null

  for ($attempt = 0; $attempt -lt 20; $attempt++) {
    $candidate = 20000 + ((([int]$portBytes[$attempt * 2]) * 256 + [int]$portBytes[$attempt * 2 + 1]) % 20000)
    $startCommand = "if sudo -n docker container inspect -- '$containerName' >/dev/null 2>&1; then existing_state=`$(sudo -n docker inspect -f '{{.State.Status}}' -- '$containerName'); existing_run_id=`$(sudo -n docker inspect -f '{{index .Config.Labels `"com.jnbk.run-id`"}}' -- '$containerName'); if [ `"`$existing_state`" = running ] && [ `"`$existing_run_id`" = '$runId' ]; then exit 0; fi; exit 76; fi; if ss -ltnH 'sport = :$candidate' | grep -q .; then exit 75; fi; sudo -n docker run -d --name '$containerName' --network '$networkName' --label 'com.jnbk.disposable=t2b2' --label 'com.jnbk.run-id=$runId' -e MONGO_INITDB_ROOT_USERNAME='$databaseUser' -e MONGO_INITDB_ROOT_PASSWORD_FILE=/tmp/jnbk-root-password -v '${volumeName}:/data/db' --tmpfs '/data/configdb:rw,nosuid,nodev,noexec,size=16m,mode=0700' -v '${remoteKeyFile}:/run/jnbk-key-source:ro' -v '${remotePasswordFile}:/run/jnbk-root-password:ro' -v '${remotePingFile}:/run/jnbk-ping.js:ro' -v '${remoteInitiateFile}:/run/jnbk-initiate.js:ro' -v '${remotePrimaryFile}:/run/jnbk-primary.js:ro' -p '127.0.0.1:${candidate}:27017' --entrypoint /bin/bash '$mongoImage' -c 'cp /run/jnbk-key-source /tmp/jnbk-keyfile && cp /run/jnbk-root-password /tmp/jnbk-root-password && chown 999:999 /tmp/jnbk-keyfile /tmp/jnbk-root-password && chmod 400 /tmp/jnbk-keyfile /tmp/jnbk-root-password && exec /usr/local/bin/docker-entrypoint.sh mongod --replSet rs0 --bind_ip_all --auth --keyFile /tmp/jnbk-keyfile' >/dev/null; start_exit=`$?; if [ `"`$start_exit`" -ne 0 ]; then sudo -n docker rm -f -v -- '$containerName' >/dev/null 2>&1 || true; if ss -ltnH 'sport = :$candidate' | grep -q .; then exit 75; fi; exit `"`$start_exit`"; fi"
    $containerOwnershipCheck = "if sudo -n docker container inspect -- '$containerName' >/dev/null 2>&1; then test `"`$(sudo -n docker inspect -f '{{index .Config.Labels `"com.jnbk.owner-token`"}}' -- '$containerName')`" = '$ownershipToken' || exit 76; fi; "
    $startCommand = $containerOwnershipCheck + $startCommand.Replace("--label 'com.jnbk.run-id=$runId'", "--label 'com.jnbk.run-id=$runId' --label 'com.jnbk.owner-token=$ownershipToken'")
    $startCommand = $startCommand.Replace("sudo -n docker rm -f -v -- '$containerName' >/dev/null 2>&1 || true", "if test `"`$(sudo -n docker inspect -f '{{index .Config.Labels `"com.jnbk.owner-token`"}}' -- '$containerName' 2>/dev/null)`" = '$ownershipToken'; then sudo -n docker rm -f -v -- '$containerName' >/dev/null 2>&1 || true; fi")
    $startResult = Invoke-RemoteResultWithRetry $startCommand
    if ($startResult.ExitCode -eq 0) {
      $remotePort = $candidate
      break
    }
    if ($startResult.ExitCode -ne 75) {
      throw "Disposable Mongo container failed to start."
    }
  }
  if ($null -eq $remotePort) {
    throw "Unable to reserve a unique remote loopback port for disposable Mongo."
  }
  $portListenResult = Invoke-RemoteResultWithRetry "ss -ltnH 'sport = :$remotePort' | grep -q ."
  if ($portListenResult.ExitCode -ne 0) {
    throw "Disposable Mongo remote loopback port did not publish."
  }
  Assert-P44ContainerMountIsolation $containerName $volumeName
  Write-Output "Disposable Mongo integration: container started"

  $startupDeadline = [DateTime]::UtcNow.AddSeconds(60)
  $mongoReady = $false
  while ([DateTime]::UtcNow -lt $startupDeadline) {
    $containerState = Invoke-RemoteResultWithRetry "sudo -n docker inspect -f '{{.State.Status}}' -- '$containerName'"
    $status = if (@($containerState.Output).Count -gt 0) { ([string]$containerState.Output).Trim() } else { "absent" }
    if ($containerState.ExitCode -ne 0 -or $status -in @("exited", "dead", "absent")) {
      throw "Disposable Mongo stopped during startup."
    }
    $pingResult = Invoke-RemoteResultWithRetry "sudo -n docker exec --user 0:0 '$containerName' mongosh --quiet --nodb --file /run/jnbk-ping.js >/dev/null 2>&1"
    if ($pingResult.ExitCode -eq 0) {
      $mongoReady = $true
      break
    }
    Start-Sleep -Seconds 1
  }
  if (-not $mongoReady) {
    throw "Disposable Mongo did not become ready within the bounded startup window."
  }
  Invoke-Remote "sudo -n docker exec --user 0:0 '$containerName' rm -f -- /tmp/jnbk-root-password" | Out-Null

  Write-Output "Disposable Mongo integration: initializing replica set"
  $initResult = Invoke-RemoteResultWithRetry "sudo -n docker exec --user 0:0 '$containerName' mongosh --quiet --nodb --file /run/jnbk-initiate.js 2>&1"
  if ($initResult.ExitCode -ne 0) {
    $initText = $initResult.Output -join " "
    if ($initText -match "[Aa]uthentication") {
      throw "Disposable Mongo authentication bootstrap failed."
    }
    if ($initText -match "[Rr]epl[Ss]et") {
      throw "Disposable Mongo replica-set initialization failed."
    }
    throw "Disposable Mongo initialization command failed."
  }
  for ($attempt = 1; $attempt -le 15; $attempt++) {
    $primaryResult = Invoke-RemoteResultWithRetry "sudo -n docker exec --user 0:0 '$containerName' mongosh --quiet --nodb --file /run/jnbk-primary.js >/dev/null 2>&1"
    if ($primaryResult.ExitCode -eq 0) {
      break
    }
    Start-Sleep -Seconds 1
    if ($attempt -eq 15) {
      throw "Disposable Mongo replica set did not elect a primary."
    }
  }

  $mongoConnectPort = if ($script:homelabHostExecution) { $remotePort } else { $localPort }
  if (-not $script:homelabHostExecution) {
    Write-Output "Disposable Mongo integration: starting tunnel"
    $tunnelArguments = @($sshOptions) + @(
      "-o", "ExitOnForwardFailure=yes",
      "-o", "ServerAliveInterval=5",
      "-o", "ServerAliveCountMax=2",
      "-N",
      "-L", "127.0.0.1:${localPort}:127.0.0.1:${remotePort}",
      "proof-host"
    )
    $tunnel = Start-LocalTunnel $tunnelArguments $localPort
  } else {
    Write-Output "Disposable Mongo integration: homelab-host loopback (no tunnel)"
  }

  Write-Output "Disposable Mongo integration: running selected tests ($ExecutionMode)"
  $childInfo = [System.Diagnostics.ProcessStartInfo]::new()
  $childInfo.FileName = (Get-Command node -ErrorAction Stop).Source
  $childInfo.UseShellExecute = $false
  $childInfo.RedirectStandardOutput = $true
  $childInfo.RedirectStandardError = $true
  $childInfo.WorkingDirectory = (Get-Location).Path
  $childInfo.EnvironmentVariables.Clear()
  $allowedEnvironmentNames = if ($script:homelabHostExecution) {
    @("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "TEMP", "TMP", "NODE_ENV", "APP_ENV")
  } else {
    @("Path", "SystemRoot", "WINDIR", "TEMP", "TMP", "ComSpec", "PATHEXT")
  }
  foreach ($environmentName in $allowedEnvironmentNames) {
    $environmentValue = [Environment]::GetEnvironmentVariable($environmentName)
    if ($null -ne $environmentValue) {
      $childInfo.EnvironmentVariables[$environmentName] = $environmentValue
    }
  }
  if ($script:homelabHostExecution) {
    $childInfo.EnvironmentVariables["NODE_ENV"] = "test"
    $childInfo.EnvironmentVariables["APP_ENV"] = "test"
  }
  $childInfo.EnvironmentVariables["JNBK_T2B2_TEST_MONGODB_URI"] = "mongodb://${databaseUser}:${databasePassword}@127.0.0.1:${mongoConnectPort}/${databaseName}?authSource=admin&replicaSet=rs0&directConnection=true"
  $childInfo.EnvironmentVariables["JNBK_T2B2_TEST_MONGODB_DB_NAME"] = $databaseName
  $childInfo.EnvironmentVariables["JNBK_T2B2_DISPOSABLE_RUN_ID"] = $runId

  $testFiles = @(Resolve-IntegrationTestFiles $TestFileNames)
  if ($testFiles.Count -eq 0) {
    throw "Disposable Mongo integration test files are unavailable."
  }
  if ($script:homelabHostExecution) {
    $resolvedFiles = $testFiles
    $testFiles = @($script:physicalBasenames | ForEach-Object {
      $basename = $_
      $resolvedFiles | Where-Object { $_.Name -ceq $basename }
    })
  }
  $redactionPattern = [regex]::Escape($databasePassword) + "|mongodb(?:\+srv)?://[^\s]+|(?i:password|secret|keyfile)"
  for ($fileIndex = 0; $fileIndex -lt $testFiles.Count; $fileIndex++) {
    if (-not $script:homelabHostExecution -and $fileIndex -gt 0) {
      if (-not (Stop-ExactProcessTree $tunnel 10000)) { throw "P4.4 prior tunnel did not terminate." }
      $tunnel.Dispose()
      $tunnel = $null
      $tunnel = Start-LocalTunnel $tunnelArguments $localPort
      Write-Output "Disposable Mongo integration: tunnel refreshed"
    }
    $testFile = $testFiles[$fileIndex].FullName
    $testBasename = $testFiles[$fileIndex].Name
    $expectedTests = if ($testBasename -eq "service-publication-transaction-participant.integration.test.ts") { 3 } else { 5 }
    $fileStartedAtUtc = [DateTime]::UtcNow.ToString("o")
    $childInfo.Arguments = "node_modules/vitest/vitest.mjs run --config tests/integration/vitest.config.ts --reporter=verbose `"$testFile`""
    if ($script:homelabHostExecution) {
      $childInfo.ArgumentList.Clear()
      foreach ($argument in @("node_modules/vitest/vitest.mjs", "run", "--config", "tests/integration/vitest.config.ts", "--reporter=verbose", $testFile)) {
        $childInfo.ArgumentList.Add($argument)
      }
      $childInfo.Arguments = ""
    }
    $maxTestAttempts = if ($script:homelabHostExecution) { 1 } else { 3 }
    for ($testAttempt = 1; $testAttempt -le $maxTestAttempts; $testAttempt++) {
      $attemptStartedAtUtc = [DateTime]::UtcNow.ToString("o")
      $attemptInterrupted = $false
      $attemptTimedOut = $false
      $attemptFailure = ""
      $childExitCode = 1
      $safeOutput = ""
      $stdoutTask = $null
      $stderrTask = $null
      $child = [System.Diagnostics.Process]::new()
      $child.StartInfo = $childInfo
      try {
        if (-not $child.Start()) { throw "P4.4 test process did not start." }
        $cleanup.childProcessResidual = "UNKNOWN"
        $stdoutTask = $child.StandardOutput.ReadToEndAsync()
        $stderrTask = $child.StandardError.ReadToEndAsync()
        $testDeadline = [DateTime]::UtcNow.AddMilliseconds(180000)
        while (-not $child.WaitForExit(500)) {
          if (-not $script:homelabHostExecution -and $null -ne $tunnel -and $tunnel.HasExited) {
            $attemptInterrupted = $true
            Write-Output "Disposable Mongo integration: tunnel lost during active test (interrupted)"
            if (-not (Stop-ExactProcessTree $child 10000)) { throw "P4.4 test tree could not be stopped after tunnel loss." }
            break
          }
          if ([DateTime]::UtcNow -ge $testDeadline) {
            $attemptTimedOut = $true
            if (-not (Stop-ExactProcessTree $child 10000)) { throw "P4.4 timed-out test tree could not be stopped." }
            break
          }
        }
        $childExitCode = if ($attemptInterrupted) { 130 } elseif ($attemptTimedOut) { 124 } else { $child.ExitCode }
        if (-not (Stop-ExactProcessTree $child 10000)) { throw "P4.4 test session cleanup failed." }
        if (-not [System.Threading.Tasks.Task]::WhenAll([System.Threading.Tasks.Task[]]@($stdoutTask, $stderrTask)).Wait(10000)) {
          throw "P4.4 test output did not close within its bounded runtime."
        }
        $stdout = $stdoutTask.GetAwaiter().GetResult()
        $stderr = $stderrTask.GetAwaiter().GetResult()
        $safeOutput = (($stdout + $stderr) -replace $redactionPattern, "<redacted>") -replace '\x1B\[[0-?]*[ -/]*[@-~]', ''
        $cleanup.childProcessResidual = 0
      } catch {
        # Do not place arbitrary native/driver exception text in a portable receipt.
        $attemptFailure = "P4.4 test process execution or termination failed."
      }
      if ($safeOutput) { Write-Output $safeOutput.TrimEnd() }
      $counts = Get-P44TestCounts $safeOutput
      $outcome = if ($childExitCode -eq 0 -and -not $attemptFailure) { "PASS" } else { "FAIL" }
      if ($script:homelabHostExecution -and
        (-not $counts.observed -or $counts.passed -ne $expectedTests -or $counts.total -ne $expectedTests -or $counts.failed -ne 0 -or $counts.skipped -ne 0)) {
        $outcome = "FAIL"
        if ($childExitCode -eq 0) { $childExitCode = 1 }
        $attemptFailure = "P4.4 expected first-attempt test counts were not established."
      }
      $logPath = "file-$fileIndex-attempt-$testAttempt.log"
      if ($script:homelabHostExecution) {
        Write-P44AtomicText (Join-Path $identity.receiptDirectory $logPath) $safeOutput
      }
      $record = [ordered]@{
        testFile = $testBasename; file = $testBasename
        startedAtUtc = $attemptStartedAtUtc; finishedAtUtc = [DateTime]::UtcNow.ToString("o")
        attempts = $testAttempt; exitCode = $childExitCode
        interrupted = $attemptInterrupted; timedOut = $attemptTimedOut
        tunnelRestartsDuringAttempt = 0; outcome = $outcome
        testsPassed = $counts.passed; testsFailed = $counts.failed; testsTotal = $counts.total
        testsSkipped = $counts.skipped; logPath = $logPath; failureSummary = $attemptFailure
      }
      $script:attemptRecords.Add($record)
      if ($null -ne $child -and $cleanup.childProcessResidual -eq 0) {
        $child.Dispose()
        $child = $null
      }
      if ($outcome -eq "PASS") {
        $script:fileExecutionRecords.Add($record)
        break
      }
      if (-not $script:homelabHostExecution -and $attemptInterrupted -and $testAttempt -lt $maxTestAttempts -and $cleanup.childProcessResidual -eq 0) {
        if ($tunnelRestarts -ge 8) { throw "Disposable Mongo SSH tunnel restart limit exceeded." }
        if ($null -ne $tunnel) { $tunnel.Dispose(); $tunnel = $null }
        $tunnel = Start-LocalTunnel $tunnelArguments $localPort
        $tunnelRestarts++
        Write-Output "Disposable Mongo integration: tunnel restarted between attempts"
        continue
      }
      $script:fileExecutionRecords.Add($record)
      throw "Disposable Mongo integration tests failed."
    }
  }
  $testsCompleted = $true
} catch {
  $runFailure = $_
  # Bounded safe stage classifications only. Raw exception strings can embed input.
  $failureSummary = if ($_.Exception.Message -match '^P4\.4 |^Disposable Mongo |^Remote disposable Mongo |^Protected homelab container state could not be determined\.$') {
    ([string]$_.Exception.Message -replace 'mongodb(?:\+srv)?://[^\s]+', '<redacted>')
  } else { "P4.4 harness execution failed." }
} finally {
  if ($null -ne $child) {
    try {
      if (-not (Stop-ExactProcessTree $child 10000)) { throw "child termination" }
      $cleanup.childProcessResidual = 0
    } catch {
      $cleanup.childProcessResidual = "UNKNOWN"
      $cleanupFailures.Add("test process-tree termination")
    } finally {
      try { $child.Dispose() } catch { $cleanupFailures.Add("test process disposal") }
    }
  }
  if ($null -ne $tunnel) {
    try {
      if (-not (Stop-ExactProcessTree $tunnel 10000)) { throw "tunnel termination" }
      $cleanup.tunnelResidual = 0
    } catch {
      $cleanup.tunnelResidual = "UNKNOWN"
      $cleanupFailures.Add("SSH tunnel termination")
    } finally {
      try { $tunnel.Dispose() } catch { $cleanupFailures.Add("SSH tunnel disposal") }
    }
  }

  if ($ownershipAttempted) {
    # Never remove a colliding run's resources. Every removal requires both our
    # atomic directory nonce and the individual Docker object's ownership label.
    $cleanupCommand = @"
set -eu
sudo -n docker version --format '{{.Server.Version}}' >/dev/null
resource_names() {
  if [ "`$1" = container ]; then sudo -n docker container ls -a --filter 'name=^/$containerName`$' --format '{{.Names}}'
  elif [ "`$1" = volume ]; then sudo -n docker volume ls --filter 'name=^$volumeName`$' --format '{{.Name}}'
  else sudo -n docker network ls --filter 'name=^$networkName`$' --format '{{.Name}}'; fi
}
# A prior cleanup can have completed before an SSH response was lost. An absent
# directory permits read-only absence checks, never adoption or removal.
if sudo -n test ! -e '$remoteTempDir' && sudo -n test ! -L '$remoteTempDir'; then
  for kind in container volume network; do
    names=`$(resource_names "`$kind") || exit 36
    test -z "`$names" || exit 34
  done
  exit 0
fi
sudo -n test -d '$remoteTempDir' && sudo -n test ! -L '$remoteTempDir' || exit 30
test "`$(sudo -n cat -- '$ownershipMarker' 2>/dev/null)" = '$ownershipToken' || exit 31
remove_owned() {
  kind="`$1"; name="`$2"; format="`$3"
  names=`$(resource_names "`$kind") || return 36
  if [ -n "`$names" ]; then
    test "`$(sudo -n docker "`$kind" inspect -f "`$format" -- "`$name")" = '$ownershipToken' || return 32
    if [ "`$kind" = container ]; then sudo -n docker container stop --time 10 -- "`$name" >/dev/null 2>&1 || true; fi
    for cleanup_attempt in 1 2 3 4 5 6 7 8 9 10; do
      if [ "`$kind" = container ]; then sudo -n docker container rm -f -v -- "`$name" >/dev/null 2>&1 || true
      else sudo -n docker "`$kind" rm -- "`$name" >/dev/null 2>&1 || true; fi
      names=`$(resource_names "`$kind") || return 36
      if [ -z "`$names" ]; then return 0; fi
      sleep 1
    done
    return 33
  fi
}
remove_owned container '$containerName' '{{index .Config.Labels "com.jnbk.owner-token"}}'
remove_owned volume '$volumeName' '{{index .Labels "com.jnbk.owner-token"}}'
remove_owned network '$networkName' '{{index .Labels "com.jnbk.owner-token"}}'
sudo -n rm -f -- '$remoteKeyFile' '$remotePasswordFile' '$remotePingFile' '$remoteInitiateFile' '$remotePrimaryFile' '$ownershipMarker'
sudo -n rmdir -- '$remoteTempDir'
sudo -n docker version --format '{{.Server.Version}}' >/dev/null
for kind in container volume network; do
  names=`$(resource_names "`$kind") || exit 36
  test -z "`$names" || exit 34
done
for path in '$remoteTempDir' '$remoteKeyFile' '$remotePasswordFile' '$remotePingFile' '$remoteInitiateFile' '$remotePrimaryFile' '$ownershipMarker'; do
  sudo -n test ! -e "`$path" && sudo -n test ! -L "`$path" || exit 35
done
"@
    try {
      $cleanupResult = Invoke-RemoteResultWithRetry $cleanupCommand 10
      if ($cleanupResult.ExitCode -ne 0) {
        $cleanupFailures.Add("owned remote cleanup not proven (exit $($cleanupResult.ExitCode))")
      } else {
        $cleanup.containerResidual = 0
        $cleanup.volumeResidual = 0
        $cleanup.networkResidual = 0
        $cleanup.remoteTempResidual = 0
      }
    } catch { $cleanupFailures.Add("owned remote cleanup invocation") }
  } else {
    $cleanupFailures.Add("run resource ownership was not reached")
  }
  try {
    $protectedAfter.app = Get-ProtectedContainerState "jnbk-app"
    $protectedAfter.nginx = Get-ProtectedContainerState "jnbk-nginx"
    if ($null -eq $protectedBefore.app -or $null -eq $protectedBefore.nginx -or
      $protectedBefore.app -cne $protectedAfter.app -or $protectedBefore.nginx -cne $protectedAfter.nginx) {
      $cleanupFailures.Add("protected container identity/state/restart/network comparison")
    }
  } catch { $cleanupFailures.Add("protected container final inspection") }

  $databasePassword = $null
  $keyBytes = $null
  $keyBase64 = $null
  $portBytes = $null
  $adminUri = $null
  $pingScript = $null
  $initiateScript = $null
  $primaryScript = $null
  $pingScriptBase64 = $null
  $initiateScriptBase64 = $null
  $primaryScriptBase64 = $null
  $provisionInput = $null
  if ($cleanupFailures.Count -gt 0 -and -not $failureSummary) {
    $failureSummary = "P4.4 cleanup or protected runtime verification failed."
  }
  if ($script:homelabHostExecution) {
    try {
      $receipt = New-P44FinalReceipt -RunId $runId -Identity $identity -TestsCompleted $testsCompleted -Cleanup $cleanup -ProtectedBefore $protectedBefore -ProtectedAfter $protectedAfter -CleanupFailures $cleanupFailures.ToArray() -TunnelRestarts $tunnelRestarts -FailureSummary $failureSummary
      Write-P44AtomicText (Join-Path $identity.receiptDirectory "99-final-receipt.json") ($receipt | ConvertTo-Json -Depth 12)
    } catch { throw "P4.4 final receipt could not be published safely." }
    if ($receipt.status -cne "COMPLETE" -and $null -eq $runFailure -and $cleanupFailures.Count -eq 0) {
      throw "P4.4 final receipt acceptance failed."
    }
  }
  if ($cleanupFailures.Count -gt 0) {
    throw "P4.4 cleanup verification failed: $($cleanupFailures -join ', ')."
  }
}

if ($null -ne $runFailure) { throw $failureSummary }
