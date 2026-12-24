[CmdletBinding()]
param(
  [switch]$DryRun,
  [ValidateSet("Auto", "Local", "Homelab", "HomelabHost")]
  [string]$Target = "Auto",
  [string]$SshOwnerConfirm,
  [string]$DockerOwnerConfirm,
  [string]$MongoOwnerConfirm,
  [string]$IndexOwnerConfirm,
  [string]$R2OwnerConfirm,
  [string]$CleanupOwnerConfirm,
  [string]$ProofRunId
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $false
$script:homelabHostExecution = $false

$mongoImage = "mongo:7.0.16-jammy@sha256:f5fadd0cb9634c8f6290ab0092fdaab2a9a835738df6b5f8a296f73f93939796"
$r2ResourceClassification = "owner-confirmed-live-r2-isolated-proof-v1"
$durableReceiptDirectoryPrefix = "jnbk-p3-4-e-receipt-"
$durableReceiptManifestFile = "00-parent-manifest.json"
$durableReceiptChildStages = [ordered]@{
  "10-e04-hard-off.json" = [ordered]@{ phase = "P34-E04"; order = 10; checkpoint = "COMPLETE" }
  "20-e01-indexes.json" = [ordered]@{ phase = "P34-E01"; order = 20; checkpoint = "COMPLETE" }
  "30-e03-claim.json" = [ordered]@{ phase = "P34-E03"; order = 30; checkpoint = "CLAIM_PERSISTED" }
  "40-e03-resume.json" = [ordered]@{ phase = "P34-E03"; order = 40; checkpoint = "COMPLETE" }
  "50-e02-transaction.json" = [ordered]@{ phase = "P34-E02"; order = 50; checkpoint = "COMPLETE" }
  "60-e05-source-proof.json" = [ordered]@{ phase = "P34-E05"; order = 60; checkpoint = "COMPLETE" }
  "70-e06-child-cleanup.json" = [ordered]@{ phase = "P34-E06"; order = 70; checkpoint = "CHILD_CLEANUP_COMPLETE" }
}
$durableReceiptParentStages = [ordered]@{
  "80-e05-recovery.json" = [ordered]@{
    phase = "P34-E05"
    order = 80
    checkpoint = "RECOVERY_CONFIRMED"
    results = @("PASS")
  }
  "90-e06-outer-cleanup.json" = [ordered]@{
    phase = "P34-E06"
    order = 90
    checkpoint = "OUTER_CLEANUP_COMPLETE"
    results = @("PASS", "BLOCKED")
  }
  "99-final-receipt.json" = [ordered]@{
    phase = "FINAL"
    order = 99
    checkpoint = "CAPTURE_READY"
    results = @("PASS")
  }
}
$ownerTokens = [ordered]@{
  ssh = "owner-confirm-homelab-ssh"
  docker = "owner-confirm-docker-lifecycle"
  mongo = "owner-confirm-disposable-mongo"
  index = "owner-confirm-index-apply"
  r2 = "owner-confirm-live-r2-isolated-proof"
  cleanup = "owner-confirm-proof-data-cleanup"
}
$runtimeFalseFlags = @(
  "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
  "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
  "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED"
)
$r2InputNames = @(
  "JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID",
  "JNBK_P3_4_E_SOURCE_R2_JURISDICTION",
  "JNBK_P3_4_E_SOURCE_R2_BUCKET",
  "JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID",
  "JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY",
  "JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION"
)
$sshOptions = @(
  "-o", "BatchMode=yes",
  "-o", "LogLevel=ERROR",
  "-o", "ConnectTimeout=15",
  "-o", "ConnectionAttempts=1",
  "-o", "ServerAliveInterval=5",
  "-o", "ServerAliveCountMax=2"
)
$remoteCarrier = $null
$remoteInnerSshArguments = @()
$remoteInnerTunnelArguments = @()
$remoteMutationBoundaryCrossed = $false
$cleanupCarrierRecreationAttempted = $false
$remoteProofProcessTerminationUnconfirmed = $false
$remoteTrackedProcessTrees = @{}
$script:p34EWrapperStage = $null
$script:p34EWrapperDiagnostics = $null
$remoteCleanupPhaseActive = $false
$processInventoryInitialized = $false

function Write-Refusal(
  [string]$Code,
  [string]$RunId,
  [string]$TargetClassification,
  [string[]]$CleanupFailures = @()
) {
  $effectiveCleanupFailures =
    [System.Collections.Generic.List[string]]::new()
  foreach ($cleanupFailure in @($CleanupFailures)) {
    if (-not [string]::IsNullOrWhiteSpace([string]$cleanupFailure)) {
      $effectiveCleanupFailures.Add([string]$cleanupFailure)
    }
  }
  try {
    if ($null -ne $script:remoteCarrier) {
      if (-not (Stop-P34ERemoteCarrier)) {
        $effectiveCleanupFailures.Add("SSH_CARRIER_TERMINATION_FAILED")
      }
    }
  } catch {
    $effectiveCleanupFailures.Add("SSH_CARRIER_TERMINATION_FAILED")
  }
  if ($script:remoteProofProcessTerminationUnconfirmed) {
    $effectiveCleanupFailures.Add(
      "SSH_COMMAND_PROCESS_TERMINATION_UNCONFIRMED"
    )
  }
  $distinctCleanupFailures = @(
    $effectiveCleanupFailures | Select-Object -Unique
  )
  $knownRunOwnedResources = if ($RunId -match "^[0-9a-f]{32}$") {
    [ordered]@{
      container = "jnbk-p3-4-mongo-$RunId"
      network = "jnbk-p3-4-mongo-net-$RunId"
      volume = "jnbk-p3-4-mongo-data-$RunId"
      database = "jnbk_p3_4_$RunId"
      temp = "jnbk-p3-4-$RunId"
    }
  } else {
    $null
  }
  $payload = [ordered]@{
    status = "REFUSED"
    refusal = $Code
    wave = "E"
    proofRunId = if ($RunId) { $RunId } else { $null }
    targetClassification = if ($TargetClassification) {
      $TargetClassification
    } else {
      "NOT_SELECTED"
    }
    cleanup = if ($distinctCleanupFailures.Count -eq 0) {
      "PASS"
    } else {
      "FAILED"
    }
    cleanupFailureCodes = $distinctCleanupFailures
    runOwnedResources = $knownRunOwnedResources
    deliveryFences = [ordered]@{
      PUBLIC_OBJECT_DELIVERY = "NO"
      PUBLIC_BINDING = "NO"
      PUBLICATION_READY = "NO"
      PUBLIC_SERVICE_LISTING_MUTATION = "NO"
      DISPLAY_REFERENCE = $null
    }
  }
  if ($null -ne $script:p34EWrapperDiagnostics) {
    $payload.wrapperDiagnostics = $script:p34EWrapperDiagnostics
  }
  $payload | ConvertTo-Json -Depth 12
  exit 1
}

function Resolve-ProofRunId([string]$Candidate, [bool]$MayGenerate) {
  if ([string]::IsNullOrWhiteSpace($Candidate)) {
    if (-not $MayGenerate) {
      Write-Refusal "INVALID_PROOF_RUN_ID" $null $null
    }
    return [guid]::NewGuid().ToString("N").ToLowerInvariant()
  }

  $normalized = $Candidate.Trim().ToLowerInvariant().Replace("-", "")
  if ($normalized -notmatch "^[0-9a-f]{32}$") {
    Write-Refusal "INVALID_PROOF_RUN_ID" $null $null
  }
  return $normalized
}

function New-SafeToken([int]$Length) {
  $alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
  $bytes = New-Object byte[] ($Length)
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  return -join ($bytes | ForEach-Object { $alphabet[$_ % $alphabet.Length] })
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

function Get-P34EUtf8Sha256([string]$Value) {
  $bytes = [Text.UTF8Encoding]::new($false).GetBytes($Value)
  $sha256 = [Security.Cryptography.SHA256]::Create()
  try {
    return ([BitConverter]::ToString(
      $sha256.ComputeHash($bytes)
    )).Replace("-", "").ToLowerInvariant()
  } finally {
    [Array]::Clear($bytes, 0, $bytes.Length)
    $sha256.Dispose()
  }
}

function New-LoopbackPort {
  $listener = [System.Net.Sockets.TcpListener]::new(
    [System.Net.IPAddress]::Loopback,
    0
  )
  try {
    $listener.Start()
    return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
  } finally {
    $listener.Stop()
  }
}

function Invoke-NativeResult(
  [string]$FilePath,
  [string[]]$Arguments,
  [AllowNull()][string]$InputText = $null
) {
  # Windows PowerShell 5.1 promotes native stderr to a terminating
  # NativeCommandError when the wrapper-wide preference is Stop. Capture only
  # the exit code/stdout here so a failed local probe can truthfully fall back
  # to the isolated homelab target.
  $previousErrorActionPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = "Continue"
    if ([string]::IsNullOrEmpty($InputText)) {
      $output = @(& $FilePath @Arguments 2>$null)
    } else {
      $output = @($InputText | & $FilePath @Arguments 2>$null)
    }
    $nativeExitCode = [int]$LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
  return [pscustomobject]@{
    ExitCode = $nativeExitCode
    Output = $output
  }
}

function Invoke-LocalDocker([string[]]$Arguments) {
  return Invoke-NativeResult "docker" $Arguments
}

function Test-HomelabHostTarget {
  if ($IsWindows) {
    return $false
  }
  if ($null -eq (Get-Command node -ErrorAction SilentlyContinue)) {
    return $false
  }
  if ($null -eq (Get-Command pwsh -ErrorAction SilentlyContinue)) {
    return $false
  }
  $hostnameResult = Invoke-NativeResult "hostname" @()
  if (
    $hostnameResult.ExitCode -ne 0 -or
    @($hostnameResult.Output).Count -ne 1 -or
    ([string]$hostnameResult.Output[0]).Trim() -cne "proof-host"
  ) {
    return $false
  }
  $dockerResult = Invoke-NativeResult "bash" @(
    "-lc",
    "sudo -n docker version --format '{{.Server.Os}}|{{.Server.Arch}}'"
  )
  if (
    $dockerResult.ExitCode -ne 0 -or
    @($dockerResult.Output).Count -ne 1 -or
    ([string]$dockerResult.Output[0]).Trim() -notmatch "^linux\|(?:amd64|arm64)$"
  ) {
    return $false
  }
  return $true
}

function Invoke-HomelabHostShell(
  [string]$Command,
  [AllowNull()][string]$InputText = $null,
  [int]$TimeoutMilliseconds = 20000
) {
  if ($script:remoteProofProcessTerminationUnconfirmed) {
    return New-P34ERemoteFrameResult `
      "AMBIGUOUS" `
      255 `
      @() `
      1 `
      $false
  }
  if (
    [string]::IsNullOrWhiteSpace($Command) -or
    $Command.Length -gt 24000 -or
    $TimeoutMilliseconds -le 0
  ) {
    return New-P34ERemoteFrameResult `
      "PRE_DISPATCH_FAILED" `
      255 `
      @() `
      1
  }
  $isolatedCommand =
    "export LC_ALL=C; unset DOCKER_HOST DOCKER_CONTEXT DOCKER_TLS_VERIFY " +
    "DOCKER_CERT_PATH; $Command"
  if ($script:homelabHostExecution -and -not $IsWindows) {
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    $previousErrorActionPreference = $ErrorActionPreference
    $process = $null
    $wireBytes = $null
    $hasInput = -not [string]::IsNullOrEmpty($InputText)
    try {
      $ErrorActionPreference = "Continue"
      $bashPath = (
        Get-Command bash -ErrorAction Stop | Select-Object -First 1
      ).Source
      $process = [Diagnostics.Process]::new()
      $process.StartInfo = [Diagnostics.ProcessStartInfo]::new()
      $process.StartInfo.FileName = $bashPath
      $process.StartInfo.UseShellExecute = $false
      $process.StartInfo.CreateNoWindow = $true
      if ($hasInput) {
        $process.StartInfo.RedirectStandardInput = $true
      }
      $process.StartInfo.RedirectStandardOutput = $true
      $process.StartInfo.RedirectStandardError = $true
      $process.StartInfo.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
      $process.StartInfo.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
      $null = $process.StartInfo.ArgumentList.Add("-lc")
      $null = $process.StartInfo.ArgumentList.Add($isolatedCommand)
      if (-not $process.Start()) {
        throw "P34_E_HOMELAB_HOST_SHELL_START_FAILED"
      }
      $stdoutTask = $process.StandardOutput.ReadToEndAsync()
      $stderrTask = $process.StandardError.ReadToEndAsync()
      if ($hasInput) {
        $wireBytes = [Text.UTF8Encoding]::new($false).GetBytes($InputText)
        if ($wireBytes.Length -gt 131072) {
          throw "P34_E_HOMELAB_HOST_INPUT_INVALID"
        }
        $process.StandardInput.BaseStream.Write($wireBytes, 0, $wireBytes.Length)
        $process.StandardInput.Close()
      }
      $remainingMilliseconds = Get-P34ERemainingMilliseconds `
        $deadline `
        $TimeoutMilliseconds
      if (
        $remainingMilliseconds -le 0 -or
        -not $process.WaitForExit($remainingMilliseconds)
      ) {
        throw "P34_E_HOMELAB_HOST_SHELL_TIMEOUT"
      }
      $remainingMilliseconds = Get-P34ERemainingMilliseconds `
        $deadline `
        $TimeoutMilliseconds
      if (
        $remainingMilliseconds -le 0 -or
        -not $stdoutTask.Wait($remainingMilliseconds) -or
        -not $stderrTask.Wait($remainingMilliseconds)
      ) {
        throw "P34_E_HOMELAB_HOST_SHELL_OUTPUT_FAILED"
      }
      $stdoutText = [string]$stdoutTask.GetAwaiter().GetResult()
      [void]$stderrTask.GetAwaiter().GetResult()
      $output = @($stdoutText -split "\r?\n" | Where-Object {
        -not [string]::IsNullOrWhiteSpace([string]$_)
      })
      $exitCode = [int]$process.ExitCode
      return New-P34ERemoteFrameResult `
        "REMOTE_COMPLETED" `
        $exitCode `
        $output `
        1
    } catch {
      return New-P34ERemoteFrameResult `
        "PRE_DISPATCH_FAILED" `
        255 `
        @() `
        1
    } finally {
      $ErrorActionPreference = $previousErrorActionPreference
      if ($null -ne $wireBytes) {
        [Array]::Clear($wireBytes, 0, $wireBytes.Length)
      }
      if ($null -ne $process) {
        try {
          if (-not $process.HasExited) {
            $process.Kill($true)
            $null = $process.WaitForExit(1000)
          }
          $process.Dispose()
        } catch {
          $script:remoteProofProcessTerminationUnconfirmed = $true
        }
      }
      $deadline.Stop()
    }
  }
  $process = [Diagnostics.Process]::new()
  $processStarted = $false
  $deadline = [Diagnostics.Stopwatch]::StartNew()
  $wireBytes = $null
  try {
    $process.StartInfo = [Diagnostics.ProcessStartInfo]::new()
    $process.StartInfo.FileName = (
      Get-Command bash -ErrorAction Stop | Select-Object -First 1
    ).Source
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.RedirectStandardInput = $true
    $process.StartInfo.RedirectStandardOutput = $true
    $process.StartInfo.RedirectStandardError = $true
    $process.StartInfo.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
    $process.StartInfo.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
    if ($process.StartInfo.PSObject.Properties.Name -contains "ArgumentList") {
      $null = $process.StartInfo.ArgumentList.Add("-lc")
      $null = $process.StartInfo.ArgumentList.Add($isolatedCommand)
    } else {
      $process.StartInfo.Arguments = "-lc " + (
        ConvertTo-P34EProcessArgument $isolatedCommand
      )
    }
    Initialize-P34EProcessInventory
    if (-not $process.Start()) {
      throw "P34_E_HOMELAB_HOST_SHELL_START_FAILED"
    }
    $processStarted = $true
    Register-P34EProcessTree $process
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    if ($null -ne $InputText) {
      $wireBytes = [Text.UTF8Encoding]::new($false).GetBytes($InputText)
      if ($wireBytes.Length -gt 131072) {
        throw "P34_E_HOMELAB_HOST_INPUT_INVALID"
      }
      $process.StandardInput.BaseStream.Write($wireBytes, 0, $wireBytes.Length)
    }
    $process.StandardInput.Close()
    $remainingMilliseconds = Get-P34ERemainingMilliseconds `
      $deadline `
      $TimeoutMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $process.WaitForExit($remainingMilliseconds)
    ) {
      throw "P34_E_HOMELAB_HOST_SHELL_TIMEOUT"
    }
    $remainingMilliseconds = Get-P34ERemainingMilliseconds `
      $deadline `
      $TimeoutMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $stdoutTask.Wait($remainingMilliseconds) -or
      -not $stderrTask.Wait($remainingMilliseconds)
    ) {
      throw "P34_E_HOMELAB_HOST_SHELL_OUTPUT_FAILED"
    }
    $stdoutText = [string]$stdoutTask.GetAwaiter().GetResult()
    [void]$stderrTask.GetAwaiter().GetResult()
    $output = @($stdoutText -split "\r?\n" | Where-Object {
      -not [string]::IsNullOrWhiteSpace([string]$_)
    })
    return New-P34ERemoteFrameResult `
      "REMOTE_COMPLETED" `
      [int]$process.ExitCode `
      $output `
      1
  } catch {
    return New-P34ERemoteFrameResult `
      "PRE_DISPATCH_FAILED" `
      255 `
      @() `
      1
  } finally {
    if ($null -ne $wireBytes) {
      [Array]::Clear($wireBytes, 0, $wireBytes.Length)
    }
    if ($processStarted) {
      try {
        if (-not (Confirm-P34EProcessTreeTermination $process 1000)) {
          $script:remoteProofProcessTerminationUnconfirmed = $true
        }
      } catch {
        $script:remoteProofProcessTerminationUnconfirmed = $true
      }
      if (-not $script:remoteProofProcessTerminationUnconfirmed) {
        $process.Dispose()
      }
    }
    $deadline.Stop()
  }
}

function Invoke-RemoteRead(
  [string]$Command,
  [int]$MaxAttempts = 3,
  [int]$TimeoutMilliseconds = 20000
) {
  if ($script:homelabHostExecution) {
    return Invoke-HomelabHostShell $Command $null $TimeoutMilliseconds
  }
  return Invoke-P34ERemoteFramedResult `
    $Command `
    $null `
    $false `
    $MaxAttempts `
    $TimeoutMilliseconds
}

function Test-LocalTunnel([int]$Port) {
  $client = $null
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

function Initialize-P34EProcessInventory {
  if ($script:processInventoryInitialized) {
    return
  }
  if (-not $IsWindows) {
    $script:processInventoryInitialized = $true
    return
  }
  [void]@(Get-CimInstance `
    -ClassName Win32_Process `
    -Filter "ProcessId = $PID" `
    -Property ProcessId `
    -OperationTimeoutSec 1 `
    -ErrorAction Stop)
  $script:processInventoryInitialized = $true
}

function Start-LocalTunnel(
  [object[]]$Arguments,
  [int]$Port,
  [int]$TimeoutMilliseconds = 10000
) {
  if ($script:remoteProofProcessTerminationUnconfirmed) {
    throw "P34_E_SSH_PROCESS_TERMINATION_UNCONFIRMED"
  }
  Initialize-P34EProcessInventory
  $process = Start-Process `
    -FilePath "ssh" `
    -ArgumentList $Arguments `
    -WindowStyle Hidden `
    -PassThru
  try {
    Register-P34EProcessTree $process
  } catch {
    try {
      if (Confirm-P34EProcessTreeTermination $process 5000) {
        $process.Dispose()
      }
    } catch {
      $script:remoteProofProcessTerminationUnconfirmed = $true
    }
    throw
  }
  $startupDeadline = [Diagnostics.Stopwatch]::StartNew()
  while (
    (Get-P34ERemainingMilliseconds `
      $startupDeadline `
      $TimeoutMilliseconds) -gt 0
  ) {
    if (Test-LocalTunnel $Port) {
      try {
        Register-P34EProcessTree $process
        $startupDeadline.Stop()
        return $process
      } catch {
        try {
          if (Confirm-P34EProcessTreeTermination $process 5000) {
            $process.Dispose()
          }
        } catch {
          $script:remoteProofProcessTerminationUnconfirmed = $true
        }
        throw
      }
    }
    if ($process.HasExited) {
      break
    }
    $remainingMilliseconds = Get-P34ERemainingMilliseconds `
      $startupDeadline `
      $TimeoutMilliseconds
    if ($remainingMilliseconds -gt 0) {
      Start-Sleep -Milliseconds ([Math]::Min(500, $remainingMilliseconds))
    }
  }
  $startupDeadline.Stop()
  if (-not (Confirm-P34EProcessTreeTermination $process 5000)) {
    throw "P34_E_SSH_TUNNEL_TERMINATION_UNCONFIRMED"
  }
  try {
    $process.Dispose()
  } catch {
    $script:remoteProofProcessTerminationUnconfirmed = $true
    throw "P34_E_SSH_TUNNEL_DISPOSAL_FAILED"
  }
  throw "P34_E_SSH_TUNNEL_START_FAILED"
}

function Open-P34EVerifiedProcessSnapshot(
  [int]$ProcessId,
  [int64]$ExpectedCreationUtcTicks
) {
  $candidate = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
  if ($null -eq $candidate) {
    return $null
  }
  $retainHandle = $false
  try {
    if ($candidate.HasExited) {
      return $null
    }
    # Bind the Windows process handle before checking creation identity. The
    # retained Process is later terminated through this handle, never by PID.
    [void]$candidate.Handle
    if ($candidate.HasExited) {
      return $null
    }
    $observedCreationUtcTicks = Get-P34EProcessCreationIdentityTicks `
      $candidate.StartTime
    if ($observedCreationUtcTicks -ne $ExpectedCreationUtcTicks) {
      return $null
    }
    $retainHandle = $true
    return [pscustomobject][ordered]@{
      ProcessId = $ProcessId
      CreationUtcTicks = $observedCreationUtcTicks
      Process = $candidate
    }
  } catch {
    $identityGone = $false
    try {
      $candidate.Refresh()
      if ($candidate.HasExited) {
        $identityGone = $true
      } else {
        $refreshedCreationUtcTicks = Get-P34EProcessCreationIdentityTicks `
          $candidate.StartTime
        if ($refreshedCreationUtcTicks -ne $ExpectedCreationUtcTicks) {
          $identityGone = $true
        }
      }
    } catch {
      $recheck = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
      if ($null -eq $recheck) {
        $identityGone = $true
      } else {
        try {
          if ($recheck.HasExited) {
            $identityGone = $true
          } else {
            [void]$recheck.Handle
            $recheckedCreationUtcTicks = Get-P34EProcessCreationIdentityTicks `
              $recheck.StartTime
            if ($recheckedCreationUtcTicks -ne $ExpectedCreationUtcTicks) {
              $identityGone = $true
            }
          }
        } catch {
          # A still-present identity whose handle cannot be proven is unsafe.
        } finally {
          $recheck.Dispose()
        }
      }
    }
    if ($identityGone) {
      return $null
    }
    throw "P34_E_PROCESS_HANDLE_IDENTITY_UNPROVABLE"
  } finally {
    if (-not $retainHandle) {
      $candidate.Dispose()
    }
  }
}

function Get-P34EDirectProcessDescendantSnapshots(
  [object[]]$AncestorSnapshots
) {
  $processRows = @(Get-CimInstance `
    -ClassName Win32_Process `
    -Property ProcessId, ParentProcessId, CreationDate `
    -OperationTimeoutSec 1 `
    -ErrorAction Stop)
  $snapshots = [System.Collections.Generic.List[object]]::new()
  try {
    foreach ($ancestor in @($AncestorSnapshots)) {
      $ancestorProcessId = [int]$ancestor.ProcessId
      $minimumCreationUtcTicks = [int64]$ancestor.CreationUtcTicks
      $maximumCreationUtcTicks = if (
        Test-P34EProcessSnapshotAlive $ancestor
      ) {
        [int64]::MaxValue
      } else {
        Get-P34EProcessCreationIdentityTicks $ancestor.Process.ExitTime
      }
      foreach ($row in $processRows) {
        if ([int]$row.ParentProcessId -ne $ancestorProcessId) {
          continue
        }
        $processId = [int]$row.ProcessId
        if ($processId -eq $ancestorProcessId) {
          continue
        }
        $creationDate = if ($row.CreationDate -is [datetime]) {
          [datetime]$row.CreationDate
        } else {
          [Management.ManagementDateTimeConverter]::ToDateTime(
            [string]$row.CreationDate
          )
        }
        $creationUtcTicks = Get-P34EProcessCreationIdentityTicks $creationDate
        if (
          $creationUtcTicks -lt $minimumCreationUtcTicks -or
          $creationUtcTicks -gt $maximumCreationUtcTicks
        ) {
          continue
        }
        $snapshot = Open-P34EVerifiedProcessSnapshot `
          $processId `
          $creationUtcTicks
        if ($null -ne $snapshot) {
          $snapshots.Add($snapshot)
        }
      }
    }
  } catch {
    foreach ($snapshot in $snapshots) {
      try {
        $snapshot.Process.Dispose()
      } catch {
        # The caller fails closed on the original registration error.
      }
    }
    throw
  }
  return [object[]]$snapshots.ToArray()
}

function Expand-P34ETrackedProcessTree(
  [int]$RootProcessId,
  [object[]]$TrackedSnapshots,
  [Diagnostics.Stopwatch]$DeadlineStopwatch,
  [int]$TimeoutMilliseconds
) {
  $expandedSnapshots = @(Merge-P34EProcessSnapshots $TrackedSnapshots)
  $script:remoteTrackedProcessTrees[$RootProcessId] = $expandedSnapshots
  while ($true) {
    if (
      (Get-P34ERemainingMilliseconds `
        $DeadlineStopwatch `
        $TimeoutMilliseconds) -le 0
    ) {
      throw "P34_E_PROCESS_TREE_DISCOVERY_TIMEOUT"
    }
    $discoveredSnapshots = @(
      Get-P34EDirectProcessDescendantSnapshots $expandedSnapshots
    )
    $previousCount = $expandedSnapshots.Count
    $expandedSnapshots = @(
      Merge-P34EProcessSnapshots (
        $expandedSnapshots + $discoveredSnapshots
      )
    )
    $script:remoteTrackedProcessTrees[$RootProcessId] = $expandedSnapshots
    if (
      (Get-P34ERemainingMilliseconds `
        $DeadlineStopwatch `
        $TimeoutMilliseconds) -le 0
    ) {
      throw "P34_E_PROCESS_TREE_DISCOVERY_TIMEOUT"
    }
    if ($expandedSnapshots.Count -eq $previousCount) {
      return [object[]]$expandedSnapshots
    }
  }
}

function Get-P34EProcessCreationIdentityTicks([datetime]$CreationDate) {
  # CIM and System.Diagnostics expose the same Windows creation timestamp at
  # slightly different sub-millisecond precision. Normalize both before the
  # identity comparison, then retain the verified Windows process handle.
  $ticks = [int64]$CreationDate.ToUniversalTime().Ticks
  return $ticks - ($ticks % [TimeSpan]::TicksPerMillisecond)
}

function Test-P34EProcessSnapshotAlive([object]$Snapshot) {
  $boundProcess = $Snapshot.Process
  if ($null -eq $boundProcess) {
    throw "P34_E_PROCESS_HANDLE_IDENTITY_UNPROVABLE"
  }
  try {
    if ([int]$boundProcess.Id -ne [int]$Snapshot.ProcessId) {
      throw "P34_E_PROCESS_HANDLE_IDENTITY_UNPROVABLE"
    }
    if ($boundProcess.HasExited) {
      return $false
    }
    $observedCreationUtcTicks = Get-P34EProcessCreationIdentityTicks `
      $boundProcess.StartTime
    if ($observedCreationUtcTicks -ne [int64]$Snapshot.CreationUtcTicks) {
      throw "P34_E_PROCESS_HANDLE_IDENTITY_UNPROVABLE"
    }
    return $true
  } catch {
    try {
      $boundProcess.Refresh()
      if ($boundProcess.HasExited) {
        return $false
      }
    } catch {
      # A bound handle that cannot prove exit remains an unsafe live identity.
    }
    throw "P34_E_PROCESS_HANDLE_IDENTITY_UNPROVABLE"
  }
}

function Merge-P34EProcessSnapshots([object[]]$Snapshots) {
  $byIdentity = @{}
  foreach ($snapshot in @($Snapshots)) {
    $identity = "{0}:{1}" -f
      ([int]$snapshot.ProcessId),
      ([int64]$snapshot.CreationUtcTicks)
    if ($byIdentity.ContainsKey($identity)) {
      $retainedSnapshot = $byIdentity[$identity]
      if (-not [object]::ReferenceEquals(
        $retainedSnapshot.Process,
        $snapshot.Process
      )) {
        $snapshot.Process.Dispose()
      }
    } else {
      $byIdentity[$identity] = $snapshot
    }
  }
  return [object[]]@($byIdentity.Values)
}

function Register-P34EProcessTree([Diagnostics.Process]$Process) {
  if ($script:homelabHostExecution -and -not $IsWindows) {
    return
  }
  try {
    $rootProcessId = [int]$Process.Id
    [void]$Process.Handle
    $rootStartTicks = Get-P34EProcessCreationIdentityTicks `
      $Process.StartTime
    $combinedSnapshots = @()
    if ($script:remoteTrackedProcessTrees.ContainsKey($rootProcessId)) {
      $combinedSnapshots += @(
        $script:remoteTrackedProcessTrees[$rootProcessId]
      )
    }
    $combinedSnapshots += [pscustomobject][ordered]@{
      ProcessId = $rootProcessId
      CreationUtcTicks = $rootStartTicks
      Process = $Process
    }
    $combinedSnapshots = @(Merge-P34EProcessSnapshots $combinedSnapshots)
    $script:remoteTrackedProcessTrees[$rootProcessId] = $combinedSnapshots
    $registrationDeadline = [Diagnostics.Stopwatch]::StartNew()
    try {
      $script:remoteTrackedProcessTrees[$rootProcessId] = @(
        Expand-P34ETrackedProcessTree `
          $rootProcessId `
          $combinedSnapshots `
          $registrationDeadline `
          5000
      )
    } finally {
      $registrationDeadline.Stop()
    }
  } catch {
    $script:remoteProofProcessTerminationUnconfirmed = $true
    throw "P34_E_PROCESS_TREE_REGISTRATION_FAILED"
  }
}

function Stop-ExactProcessTree(
  [System.Diagnostics.Process]$Process,
  [int]$TimeoutMilliseconds
) {
  $stopwatch = [Diagnostics.Stopwatch]::StartNew()
  $rootProcessId = [int]$Process.Id
  $treeWasPreviouslyTracked = `
    $script:remoteTrackedProcessTrees.ContainsKey($rootProcessId)
  $trackedSnapshots = @()
  if ($treeWasPreviouslyTracked) {
    $trackedSnapshots += @(
      $script:remoteTrackedProcessTrees[$rootProcessId]
    )
  }
  $rootSnapshot = @($trackedSnapshots | Where-Object {
    [int]$_.ProcessId -eq $rootProcessId -and
    [object]::ReferenceEquals($_.Process, $Process)
  } | Select-Object -First 1)
  try {
    if ($rootSnapshot.Count -eq 0) {
      [void]$Process.Handle
      $rootStartTicks = Get-P34EProcessCreationIdentityTicks `
        $Process.StartTime
      $rootSnapshot = @([pscustomobject][ordered]@{
        ProcessId = $rootProcessId
        CreationUtcTicks = $rootStartTicks
        Process = $Process
      })
    } else {
      $rootStartTicks = [int64]$rootSnapshot[0].CreationUtcTicks
    }
    $trackedSnapshots += $rootSnapshot
    $trackedSnapshots = @(Merge-P34EProcessSnapshots $trackedSnapshots)
    $script:remoteTrackedProcessTrees[$rootProcessId] = $trackedSnapshots
    if (-not $treeWasPreviouslyTracked) {
      $trackedSnapshots = @(
        Expand-P34ETrackedProcessTree `
          $rootProcessId `
          $trackedSnapshots `
          $stopwatch `
          $TimeoutMilliseconds
      )
    }
  } catch {
    $stopwatch.Stop()
    return $false
  }
  if (Test-P34EProcessSnapshotAlive $rootSnapshot[0]) {
    try {
      $rootSnapshot[0].Process.Kill()
    } catch {
      if (Test-P34EProcessSnapshotAlive $rootSnapshot[0]) {
        $stopwatch.Stop()
        return $false
      }
    }
  }
  while ($true) {
    try {
      if (Test-P34EProcessSnapshotAlive $rootSnapshot[0]) {
        $remainingMilliseconds = Get-P34ERemainingMilliseconds `
          $stopwatch `
          $TimeoutMilliseconds
        if (
          $remainingMilliseconds -le 0 -or
          -not $rootSnapshot[0].Process.WaitForExit(
            [Math]::Min(100, $remainingMilliseconds)
          )
        ) {
          if (
            (Get-P34ERemainingMilliseconds `
              $stopwatch `
              $TimeoutMilliseconds) -le 0
          ) {
            $stopwatch.Stop()
            return $false
          }
        }
      }
      $trackedSnapshots = @(
        Expand-P34ETrackedProcessTree `
          $rootProcessId `
          $trackedSnapshots `
          $stopwatch `
          $TimeoutMilliseconds
      )
      $aliveDescendants = @($trackedSnapshots | Where-Object {
        [int]$_.ProcessId -ne $rootProcessId -and
        (Test-P34EProcessSnapshotAlive $_)
      })
    } catch {
      $stopwatch.Stop()
      return $false
    }
    if (
      -not (Test-P34EProcessSnapshotAlive $rootSnapshot[0]) -and
      $aliveDescendants.Count -eq 0
    ) {
      foreach ($snapshot in @($trackedSnapshots | Where-Object {
        [int]$_.ProcessId -ne $rootProcessId
      })) {
        try {
          $snapshot.Process.Dispose()
        } catch {
          $stopwatch.Stop()
          return $false
        }
      }
      [void]$script:remoteTrackedProcessTrees.Remove($rootProcessId)
      $stopwatch.Stop()
      return $true
    }
    foreach ($snapshot in $aliveDescendants) {
      if (
        (Get-P34ERemainingMilliseconds `
          $stopwatch `
          $TimeoutMilliseconds) -le 0
      ) {
        $stopwatch.Stop()
        return $false
      }
      try {
        $snapshot.Process.Kill()
      } catch {
        if (Test-P34EProcessSnapshotAlive $snapshot) {
          $stopwatch.Stop()
          return $false
        }
      }
    }
  }
}

function Confirm-P34EProcessTreeTermination(
  [System.Diagnostics.Process]$Process,
  [int]$TimeoutMilliseconds
) {
  $terminationConfirmed = $false
  try {
    $terminationConfirmed = [bool](
      Stop-ExactProcessTree $Process $TimeoutMilliseconds
    )
  } catch {
    $terminationConfirmed = $false
  }
  if (-not $terminationConfirmed) {
    $script:remoteProofProcessTerminationUnconfirmed = $true
  }
  return $terminationConfirmed
}

function Get-P34ERemainingMilliseconds(
  [Diagnostics.Stopwatch]$Stopwatch,
  [int]$BudgetMilliseconds
) {
  $remaining = [int64]$BudgetMilliseconds - $Stopwatch.ElapsedMilliseconds
  if ($remaining -le 0) {
    return 0
  }
  return [int][Math]::Min($remaining, [int]::MaxValue)
}

function ConvertTo-P34EProcessArgument([AllowNull()][string]$Value) {
  if ($null -eq $Value -or $Value.Length -eq 0) {
    return '""'
  }
  if ($Value -notmatch '[\s"]') {
    return $Value
  }
  $builder = [Text.StringBuilder]::new()
  [void]$builder.Append('"')
  $backslashCount = 0
  foreach ($character in $Value.ToCharArray()) {
    if ($character -eq '\') {
      $backslashCount++
      continue
    }
    if ($character -eq '"') {
      if ($backslashCount -gt 0) {
        [void]$builder.Append(('\' * ($backslashCount * 2)))
      }
      [void]$builder.Append('\"')
      $backslashCount = 0
      continue
    }
    if ($backslashCount -gt 0) {
      [void]$builder.Append(('\' * $backslashCount))
      $backslashCount = 0
    }
    [void]$builder.Append($character)
  }
  if ($backslashCount -gt 0) {
    [void]$builder.Append(('\' * ($backslashCount * 2)))
  }
  [void]$builder.Append('"')
  return $builder.ToString()
}

function Stop-P34ERemoteProcess(
  [AllowNull()][Diagnostics.Process]$Process,
  [int]$TimeoutMilliseconds = 5000
) {
  if ($null -eq $Process) {
    return $true
  }
  $stopped = Confirm-P34EProcessTreeTermination `
    $Process `
    $TimeoutMilliseconds
  if ($stopped) {
    try {
      $Process.Dispose()
    } catch {
      $stopped = $false
    }
  }
  if (-not $stopped) {
    $script:remoteProofProcessTerminationUnconfirmed = $true
  }
  return [bool]$stopped
}

function Test-P34ERemoteCarrierAlive {
  try {
    return (
      $null -ne $script:remoteCarrier -and
      $null -ne $script:remoteCarrier.Process -and
      -not $script:remoteCarrier.Process.HasExited -and
      @($script:remoteInnerSshArguments).Count -gt 0 -and
      @($script:remoteInnerTunnelArguments).Count -gt 0
    )
  } catch {
    return $false
  }
}

function New-P34ERemoteFrameResult(
  [ValidateSet("REMOTE_COMPLETED", "PRE_DISPATCH_FAILED", "AMBIGUOUS")]
    [string]$TransportState,
  [int]$ExitCode,
  [string[]]$Output,
  [int]$AttemptCount,
  [bool]$ProcessTerminationConfirmed = $true
) {
  return [pscustomobject][ordered]@{
    TransportState = $TransportState
    ExitCode = $ExitCode
    Output = @($Output)
    AttemptCount = $AttemptCount
    ProcessTerminationConfirmed = $ProcessTerminationConfirmed
  }
}

function Invoke-P34ERemoteFramedAttempt(
  [string]$Command,
  [AllowNull()][string]$InputText,
  [int]$TimeoutMilliseconds,
  [int]$AttemptCount
) {
  if ($script:remoteProofProcessTerminationUnconfirmed) {
    return New-P34ERemoteFrameResult `
      "AMBIGUOUS" `
      255 `
      @() `
      $AttemptCount `
      $false
  }
  if (
    -not (Test-P34ERemoteCarrierAlive) -or
    [string]::IsNullOrWhiteSpace($Command) -or
    $Command.Length -gt 24000 -or
    $TimeoutMilliseconds -le 0
  ) {
    return New-P34ERemoteFrameResult `
      "PRE_DISPATCH_FAILED" `
      255 `
      @() `
      $AttemptCount
  }
  $nonceBytes = New-CryptoRandomBytes 16
  $nonce = ([BitConverter]::ToString($nonceBytes)).Replace(
    "-",
    ""
  ).ToLowerInvariant()
  [Array]::Clear($nonceBytes, 0, $nonceBytes.Length)
  $readyFrame = "JNBK_P34E_READY_$nonce"
  $goFrame = "JNBK_P34E_GO_$nonce"
  $doneFrame = "JNBK_P34E_DONE_$nonce"
  $isolatedCommand =
    "export LC_ALL=C; unset DOCKER_HOST DOCKER_CONTEXT DOCKER_TLS_VERIFY " +
    "DOCKER_CERT_PATH; $Command"
  $wrappedCommand =
    "printf '%s\n' '$readyFrame'; " +
    "IFS= read -r frame_go || exit 254; " +
    "test `"`$frame_go`" = '$goFrame' || exit 253; " +
    "( $isolatedCommand ); frame_rc=`$?; " +
    "printf '\n%s:%s\n' '$doneFrame' `"`$frame_rc`"; exit 0"
  $arguments = @($script:remoteInnerSshArguments) + @(
    "-o", "ClearAllForwardings=yes",
    "proof-host",
    $wrappedCommand
  )
  $argumentText = @($arguments | ForEach-Object {
    ConvertTo-P34EProcessArgument ([string]$_)
  }) -join " "
  if ($argumentText.Length -gt 30000) {
    return New-P34ERemoteFrameResult `
      "PRE_DISPATCH_FAILED" `
      255 `
      @() `
      $AttemptCount
  }
  try {
    $sshExecutable = (
      Get-Command ssh.exe -CommandType Application -ErrorAction Stop |
        Select-Object -First 1
    ).Source
  } catch {
    return New-P34ERemoteFrameResult `
      "PRE_DISPATCH_FAILED" `
      255 `
      @() `
      $AttemptCount
  }
  $process = [Diagnostics.Process]::new()
  $processStarted = $false
  $readyObserved = $false
  $deadline = [Diagnostics.Stopwatch]::StartNew()
  $stderrTask = $null
  $readyTask = $null
  $remainingTask = $null
  $writeTask = $null
  $wireBytes = $null
  $frameResult = $null
  $terminationConfirmed = $true
  try {
    $process.StartInfo = [Diagnostics.ProcessStartInfo]::new()
    $process.StartInfo.FileName = $sshExecutable
    $process.StartInfo.Arguments = $argumentText
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.RedirectStandardInput = $true
    $process.StartInfo.RedirectStandardOutput = $true
    $process.StartInfo.RedirectStandardError = $true
    $process.StartInfo.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
    $process.StartInfo.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
    Initialize-P34EProcessInventory
    if (-not $process.Start()) {
      throw "P34_E_REMOTE_FRAME_START_FAILED"
    }
    $processStarted = $true
    Register-P34EProcessTree $process
    $stderrTask = $process.StandardError.ReadToEndAsync()
    $readyTask = $process.StandardOutput.ReadLineAsync()
    $remainingMilliseconds = Get-P34ERemainingMilliseconds `
      $deadline `
      $TimeoutMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $readyTask.Wait($remainingMilliseconds)
    ) {
      throw "P34_E_REMOTE_FRAME_READY_FAILED"
    }
    $readyLine = [string]$readyTask.GetAwaiter().GetResult()
    if ($readyLine -cne $readyFrame) {
      throw "P34_E_REMOTE_FRAME_READY_FAILED"
    }
    $readyObserved = $true
    Register-P34EProcessTree $process
    $remainingTask = $process.StandardOutput.ReadToEndAsync()
    $wireText = "$goFrame`n"
    if ($null -ne $InputText) {
      $wireText += $InputText
      if (-not $wireText.EndsWith("`n")) {
        $wireText += "`n"
      }
    }
    $wireBytes = [Text.UTF8Encoding]::new($false).GetBytes($wireText)
    if ($wireBytes.Length -gt 131072) {
      throw "P34_E_REMOTE_FRAME_INPUT_INVALID"
    }
    $writeTask = $process.StandardInput.BaseStream.WriteAsync(
      $wireBytes,
      0,
      $wireBytes.Length
    )
    $remainingMilliseconds = Get-P34ERemainingMilliseconds `
      $deadline `
      $TimeoutMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $writeTask.Wait($remainingMilliseconds)
    ) {
      throw "P34_E_REMOTE_FRAME_WRITE_FAILED"
    }
    [void]$writeTask.GetAwaiter().GetResult()
    $process.StandardInput.BaseStream.Close()
    $remainingMilliseconds = Get-P34ERemainingMilliseconds `
      $deadline `
      $TimeoutMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $process.WaitForExit($remainingMilliseconds)
    ) {
      throw "P34_E_REMOTE_FRAME_EXIT_FAILED"
    }
    $remainingMilliseconds = Get-P34ERemainingMilliseconds `
      $deadline `
      $TimeoutMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $remainingTask.Wait($remainingMilliseconds)
    ) {
      throw "P34_E_REMOTE_FRAME_OUTPUT_FAILED"
    }
    $remainingMilliseconds = Get-P34ERemainingMilliseconds `
      $deadline `
      $TimeoutMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $stderrTask.Wait($remainingMilliseconds)
    ) {
      throw "P34_E_REMOTE_FRAME_OUTPUT_FAILED"
    }
    $remainingText = [string]$remainingTask.GetAwaiter().GetResult()
    [void]$stderrTask.GetAwaiter().GetResult()
    $lines = @($remainingText -split "\r?\n")
    while (
      $lines.Count -gt 0 -and
      [string]::IsNullOrEmpty([string]$lines[$lines.Count - 1])
    ) {
      if ($lines.Count -eq 1) {
        $lines = @()
      } else {
        $lines = @($lines[0..($lines.Count - 2)])
      }
    }
    if ($lines.Count -lt 1) {
      throw "P34_E_REMOTE_FRAME_DONE_FAILED"
    }
    $doneLine = [string]$lines[$lines.Count - 1]
    if ($doneLine -cnotmatch "^$doneFrame`:([0-9]{1,3})$") {
      throw "P34_E_REMOTE_FRAME_DONE_FAILED"
    }
    $remoteExitCode = [int]$Matches[1]
    if ($remoteExitCode -gt 255) {
      throw "P34_E_REMOTE_FRAME_DONE_FAILED"
    }
    $commandOutput = if ($lines.Count -gt 1) {
      @($lines[0..($lines.Count - 2)] | Where-Object {
        -not [string]::IsNullOrWhiteSpace([string]$_)
      })
    } else {
      @()
    }
    $frameResult = New-P34ERemoteFrameResult `
      "REMOTE_COMPLETED" `
      $remoteExitCode `
      $commandOutput `
      $AttemptCount
  } catch {
    $transportState = if ($readyObserved) {
      "AMBIGUOUS"
    } else {
      "PRE_DISPATCH_FAILED"
    }
    $frameResult = New-P34ERemoteFrameResult `
      $transportState `
      255 `
      @() `
      $AttemptCount
  } finally {
    if ($processStarted) {
      try {
        if (-not (Confirm-P34EProcessTreeTermination $process 1000)) {
          $terminationConfirmed = $false
        }
      } catch {
        $terminationConfirmed = $false
      }
    }
    if (
      $null -ne $writeTask -and
      -not $writeTask.IsCompleted
    ) {
      try {
        [void]$writeTask.Wait(1000)
      } catch {
        # A completed faulted pipe write is safe to release and clear.
      }
    }
    if ($null -ne $wireBytes) {
      if ($null -eq $writeTask -or $writeTask.IsCompleted) {
        [Array]::Clear($wireBytes, 0, $wireBytes.Length)
      } else {
        $terminationConfirmed = $false
      }
    }
    $wireBytes = $null
    $wireText = $null
    $stderrTask = $null
    $readyTask = $null
    $remainingTask = $null
    $writeTask = $null
    $deadline.Stop()
    if ($terminationConfirmed) {
      try {
        $process.Dispose()
      } catch {
        $terminationConfirmed = $false
      }
    }
  }
  if ($script:remoteProofProcessTerminationUnconfirmed) {
    $terminationConfirmed = $false
  }
  if (-not $terminationConfirmed) {
    $script:remoteProofProcessTerminationUnconfirmed = $true
    return New-P34ERemoteFrameResult `
      "AMBIGUOUS" `
      255 `
      @() `
      $AttemptCount `
      $false
  }
  return $frameResult
}

function Invoke-P34ERemoteFramedResult(
  [string]$Command,
  [AllowNull()][string]$InputText,
  [bool]$IsMutation,
  [int]$MaxAttempts,
  [int]$TimeoutMilliseconds
) {
  if ($script:remoteProofProcessTerminationUnconfirmed) {
    return New-P34ERemoteFrameResult `
      "AMBIGUOUS" `
      255 `
      @() `
      0 `
      $false
  }
  $overallDeadline = [Diagnostics.Stopwatch]::StartNew()
  $lastResult = New-P34ERemoteFrameResult `
    "PRE_DISPATCH_FAILED" `
    255 `
    @() `
    0
  try {
    for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
      $remainingMilliseconds = Get-P34ERemainingMilliseconds `
        $overallDeadline `
        $TimeoutMilliseconds
      if ($remainingMilliseconds -le 0) {
        break
      }
      $lastResult = Invoke-P34ERemoteFramedAttempt `
        $Command `
        $InputText `
        $remainingMilliseconds `
        $attempt
      if (
        $script:remoteProofProcessTerminationUnconfirmed -or
        -not $lastResult.ProcessTerminationConfirmed
      ) {
        return New-P34ERemoteFrameResult `
          "AMBIGUOUS" `
          255 `
          @() `
          $lastResult.AttemptCount `
          $false
      }
      if ($lastResult.TransportState -eq "REMOTE_COMPLETED") {
        return $lastResult
      }
      if ($IsMutation -and $lastResult.TransportState -eq "AMBIGUOUS") {
        return $lastResult
      }
      if ($attempt -lt $MaxAttempts) {
        $remainingMilliseconds = Get-P34ERemainingMilliseconds `
          $overallDeadline `
          $TimeoutMilliseconds
        if ($remainingMilliseconds -le 250) {
          break
        }
        Start-Sleep -Milliseconds ([Math]::Min(500, $remainingMilliseconds))
      }
    }
    return $lastResult
  } finally {
    $overallDeadline.Stop()
  }
}

function Invoke-P34ERemoteMutation(
  [string]$Command,
  [AllowNull()][string]$InputText = $null,
  [int]$TimeoutMilliseconds = 25000,
  [ValidateRange(1, 2)][int]$MaxAttempts = 2
) {
  if ($script:homelabHostExecution) {
    return Invoke-HomelabHostShell $Command $InputText $TimeoutMilliseconds
  }
  if (
    -not (Test-P34ERemoteCarrierAlive) -or
    [bool]$script:remoteCarrier.CleanupOnly
  ) {
    throw "P34_E_REMOTE_MUTATION_CARRIER_REFUSED"
  }
  $script:remoteMutationBoundaryCrossed = $true
  return Invoke-P34ERemoteFramedResult `
    $Command `
    $InputText `
    $true `
    $MaxAttempts `
    $TimeoutMilliseconds
}

function Invoke-P34ERemoteCleanupMutation(
  [string]$Command,
  [int]$TimeoutMilliseconds = 30000
) {
  if (
    -not $script:remoteCleanupPhaseActive -or
    -not (Test-P34ERemoteCarrierAlive)
  ) {
    throw "P34_E_REMOTE_CLEANUP_CARRIER_REFUSED"
  }
  return Invoke-P34ERemoteFramedResult `
    $Command `
    $null `
    $true `
    2 `
    $TimeoutMilliseconds
}

function Get-P34ERemoteHostKeyAlias {
  $configuration = Invoke-NativeResult "ssh" @("-G", "proof-host")
  if ($configuration.ExitCode -ne 0) {
    throw "P34_E_SSH_CONFIGURATION_INVALID"
  }
  $hostNames = @($configuration.Output | ForEach-Object {
    if ([string]$_ -match "^hostname\s+(\S+)$") {
      $Matches[1]
    }
  })
  $users = @($configuration.Output | ForEach-Object {
    if ([string]$_ -match "^user\s+(\S+)$") { $Matches[1] }
  })
  $ports = @($configuration.Output | ForEach-Object {
    if ([string]$_ -match "^port\s+(\d+)$") { $Matches[1] }
  })
  $proxyCommands = @($configuration.Output | ForEach-Object {
    if ([string]$_ -match "^proxycommand\s+(.+)$") { $Matches[1] }
  })
  if (
    $hostNames.Count -ne 1 -or
    ([string]$hostNames[0]).ToLowerInvariant() -cne "ssh.example.com" -or
    $users.Count -ne 1 -or
    [string]$users[0] -cne "fhd" -or
    $ports.Count -ne 1 -or
    [string]$ports[0] -cne "22" -or
    $proxyCommands.Count -ne 1 -or
    [string]$proxyCommands[0] -cne
      "cloudflared access ssh --hostname %h" -or
    @($configuration.Output | Where-Object {
      [string]$_ -match "^(?:localforward|remoteforward|dynamicforward)\s+"
    }).Count -ne 0
  ) {
    throw "P34_E_SSH_CONFIGURATION_INVALID"
  }
  return [string]$hostNames[0]
}

function Stop-P34ERemoteCarrier {
  $carrier = $script:remoteCarrier
  if ($null -eq $carrier) {
    return $true
  }
  if (-not (Stop-P34ERemoteProcess $carrier.Process 5000)) {
    return $false
  }
  $script:remoteCarrier = $null
  $script:remoteInnerSshArguments = @()
  $script:remoteInnerTunnelArguments = @()
  return $true
}

function Start-P34ERemoteCarrier([switch]$CleanupOnly) {
  if ($script:remoteProofProcessTerminationUnconfirmed) {
    throw "P34_E_SSH_PROCESS_TERMINATION_UNCONFIRMED"
  }
  if (Test-P34ERemoteCarrierAlive) {
    return $script:remoteCarrier
  }
  if ($CleanupOnly) {
    if ($script:cleanupCarrierRecreationAttempted) {
      throw "P34_E_CLEANUP_CARRIER_REUSE_REFUSED"
    }
    $script:cleanupCarrierRecreationAttempted = $true
  } elseif ($script:remoteMutationBoundaryCrossed) {
    throw "P34_E_REMOTE_CARRIER_RECREATE_REFUSED"
  }
  if (-not (Stop-P34ERemoteCarrier)) {
    $script:remoteProofProcessTerminationUnconfirmed = $true
    throw "P34_E_REMOTE_CARRIER_TERMINATION_UNCONFIRMED"
  }
  $hostKeyAlias = Get-P34ERemoteHostKeyAlias
  $maxAttempts = if ($CleanupOnly) { 1 } else { 2 }
  for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
    $carrierPort = New-LoopbackPort
    $carrierArguments = @($sshOptions) + @(
      "-o", "StrictHostKeyChecking=yes",
      "-o", "ControlMaster=no",
      "-o", "ControlPath=none",
      "-o", "RequestTTY=no",
      "-o", "ForkAfterAuthentication=no",
      "-o", "StdinNull=yes",
      "-o", "RemoteCommand=none",
      "-n",
      "-o", "ExitOnForwardFailure=yes",
      "-T",
      "-N",
      "-L", "127.0.0.1:${carrierPort}:127.0.0.1:22",
      "proof-host"
    )
    $carrierProcess = $null
    try {
      $carrierProcess = Start-LocalTunnel `
        $carrierArguments `
        $carrierPort `
        20000
      $script:remoteCarrier = [pscustomobject][ordered]@{
        Process = $carrierProcess
        Port = $carrierPort
        CleanupOnly = [bool]$CleanupOnly
      }
      $innerSshBaseArguments = @($sshOptions) + @(
        "-o", "HostName=127.0.0.1",
        "-o", "Port=$carrierPort",
        "-o", "ProxyCommand=none",
        "-o", "ProxyJump=none",
        "-o", "HostKeyAlias=$hostKeyAlias",
        "-o", "StrictHostKeyChecking=yes",
        "-o", "ControlMaster=no",
        "-o", "ControlPath=none",
        "-o", "RequestTTY=no",
        "-o", "ForkAfterAuthentication=no"
      )
      $script:remoteInnerSshArguments = @($innerSshBaseArguments) + @(
        "-o", "StdinNull=no",
        "-o", "RemoteCommand=none",
        "-T"
      )
      $script:remoteInnerTunnelArguments = @($innerSshBaseArguments) + @(
        "-o", "StdinNull=yes",
        "-o", "RemoteCommand=none",
        "-n",
        "-T"
      )
      $probeToken = New-SafeToken 24
      $probe = Invoke-P34ERemoteFramedResult `
        "printf '%s\n' '$probeToken'" `
        $null `
        $false `
        1 `
        10000
      if (
        $probe.TransportState -ne "REMOTE_COMPLETED" -or
        $probe.ExitCode -ne 0 -or
        @($probe.Output).Count -ne 1 -or
        [string]$probe.Output[0] -cne $probeToken
      ) {
        throw "P34_E_REMOTE_CARRIER_PROBE_FAILED"
      }
      return $script:remoteCarrier
    } catch {
      if (-not (Stop-P34ERemoteCarrier)) {
        throw "P34_E_REMOTE_CARRIER_TERMINATION_UNCONFIRMED"
      }
      if ($script:remoteProofProcessTerminationUnconfirmed) {
        throw "P34_E_REMOTE_PROCESS_TERMINATION_UNCONFIRMED"
      }
      if ($attempt -lt $maxAttempts) {
        Start-Sleep -Milliseconds 500
      }
    }
  }
  throw "P34_E_REMOTE_CARRIER_START_FAILED"
}

function Invoke-P34ERemoteCleanupOrchestration(
  [string]$CleanupCommand,
  [scriptblock]$Readback,
  [int]$TimeoutMilliseconds = 30000
) {
  if ($script:homelabHostExecution) {
    $cleanupResult = Invoke-HomelabHostShell `
      $CleanupCommand `
      $null `
      $TimeoutMilliseconds
    & $Readback
    return $cleanupResult
  }
  $script:remoteCleanupPhaseActive = $true
  try {
    if (-not (Test-P34ERemoteCarrierAlive)) {
      [void](Start-P34ERemoteCarrier -CleanupOnly)
    }
    $cleanupResult = Invoke-P34ERemoteCleanupMutation `
      $CleanupCommand `
      $TimeoutMilliseconds
    if (
      $cleanupResult.TransportState -eq "PRE_DISPATCH_FAILED" -and
      -not [bool]$script:remoteCarrier.CleanupOnly
    ) {
      if (-not (Stop-P34ERemoteCarrier)) {
        throw "P34_E_REMOTE_CARRIER_TERMINATION_UNCONFIRMED"
      }
      [void](Start-P34ERemoteCarrier -CleanupOnly)
      $cleanupResult = Invoke-P34ERemoteCleanupMutation `
        $CleanupCommand `
        $TimeoutMilliseconds
    }
    try {
      & $Readback
    } catch {
      if ($script:cleanupCarrierRecreationAttempted) {
        throw
      }
      if (-not (Stop-P34ERemoteCarrier)) {
        throw "P34_E_REMOTE_CARRIER_TERMINATION_UNCONFIRMED"
      }
      [void](Start-P34ERemoteCarrier -CleanupOnly)
      & $Readback
    }
    return $cleanupResult
  } finally {
    $script:remoteCleanupPhaseActive = $false
  }
}

function Invoke-P34EChildPhase(
  [System.Diagnostics.ProcessStartInfo]$StartInfo,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [ValidateSet("claim", "resume")][string]$Phase,
  [AllowNull()][System.Diagnostics.Process]$Tunnel,
  [int]$TunnelPort,
  [System.Collections.Generic.List[string]]$CleanupFailures
) {
  $phaseProcess = [System.Diagnostics.Process]::new()
  $phaseProcessStarted = $false
  $phaseTreeTerminationConfirmed = $true
  $StartInfo.Arguments = "scripts/service-media-p3-4-physical-proof-cli.cjs --wave E --proof-run-id $ProofRunId --owner-confirm owner-confirm-disposable-mongo --owner-auth-action DISPOSABLE_MONGO --original-upload-evidence FIXTURE_SEEDED_ORIGINAL --e03-phase $Phase"
  $phaseProcess.StartInfo = $StartInfo
  try {
    if (-not $phaseProcess.Start()) {
      throw "P34_E_CHILD_START_FAILED"
    }
    $phaseProcessStarted = $true
    $stdoutTask = $phaseProcess.StandardOutput.ReadToEndAsync()
    $stderrTask = $phaseProcess.StandardError.ReadToEndAsync()
    $childDeadline = [DateTime]::UtcNow.AddMinutes(12)
    while (-not $phaseProcess.WaitForExit(500)) {
      if (
        $null -ne $Tunnel -and
        ($Tunnel.HasExited -or -not (Test-LocalTunnel $TunnelPort))
      ) {
        $phaseTreeTerminationConfirmed = Confirm-P34EProcessTreeTermination `
          $phaseProcess `
          10000
        if (-not $phaseTreeTerminationConfirmed) {
          $CleanupFailures.Add("CHILD_PROCESS_TERMINATION_FAILED")
        }
        throw "P34_E_SSH_TUNNEL_LOST"
      }
      if ([DateTime]::UtcNow -ge $childDeadline) {
        $phaseTreeTerminationConfirmed = Confirm-P34EProcessTreeTermination `
          $phaseProcess `
          10000
        if (-not $phaseTreeTerminationConfirmed) {
          $CleanupFailures.Add("CHILD_PROCESS_TERMINATION_FAILED")
        }
        throw "P34_E_CHILD_TIMEOUT"
      }
    }
    return [pscustomobject]@{
      ExitCode = [int]$phaseProcess.ExitCode
      ProcessId = [int]$phaseProcess.Id
      Stdout = $stdoutTask.GetAwaiter().GetResult()
      Stderr = $stderrTask.GetAwaiter().GetResult()
    }
  } finally {
    if ($phaseProcessStarted -and -not $phaseProcess.HasExited) {
      $phaseTreeTerminationConfirmed = Confirm-P34EProcessTreeTermination `
        $phaseProcess `
        10000
      if (-not $phaseTreeTerminationConfirmed) {
        $CleanupFailures.Add("CHILD_PROCESS_TERMINATION_FAILED")
      }
    }
    if ($phaseTreeTerminationConfirmed) {
      $phaseProcess.Dispose()
    }
  }
}

function Invoke-P34ERecoveryCleanupPhase(
  [System.Diagnostics.ProcessStartInfo]$StartInfo,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [System.Collections.Generic.List[string]]$CleanupFailures
) {
  $recoveryProcess = [System.Diagnostics.Process]::new()
  $recoveryProcessStarted = $false
  $recoveryTreeTerminationConfirmed = $true
  $StartInfo.Arguments = "scripts/service-media-p3-4-physical-proof-cli.cjs --wave E --proof-run-id $ProofRunId --owner-confirm owner-confirm-proof-data-cleanup --owner-auth-action PROOF_DATA_CLEANUP --e05-recovery-cleanup"
  $recoveryProcess.StartInfo = $StartInfo
  try {
    if (-not $recoveryProcess.Start()) {
      throw "P34_E05_RECOVERY_CHILD_START_FAILED"
    }
    $recoveryProcessStarted = $true
    $stdoutTask = $recoveryProcess.StandardOutput.ReadToEndAsync()
    $stderrTask = $recoveryProcess.StandardError.ReadToEndAsync()
    $deadline = [DateTime]::UtcNow.AddMinutes(5)
    while (-not $recoveryProcess.WaitForExit(500)) {
      if ([DateTime]::UtcNow -ge $deadline) {
        $recoveryTreeTerminationConfirmed = `
          Confirm-P34EProcessTreeTermination $recoveryProcess 10000
        if (-not $recoveryTreeTerminationConfirmed) {
          $CleanupFailures.Add("RECOVERY_PROCESS_TERMINATION_FAILED")
        }
        throw "P34_E05_RECOVERY_CHILD_TIMEOUT"
      }
    }
    return [pscustomobject]@{
      ExitCode = [int]$recoveryProcess.ExitCode
      ProcessId = [int]$recoveryProcess.Id
      Stdout = $stdoutTask.GetAwaiter().GetResult()
      Stderr = $stderrTask.GetAwaiter().GetResult()
    }
  } finally {
    if ($recoveryProcessStarted -and -not $recoveryProcess.HasExited) {
      $recoveryTreeTerminationConfirmed = `
        Confirm-P34EProcessTreeTermination $recoveryProcess 10000
      if (-not $recoveryTreeTerminationConfirmed) {
        $CleanupFailures.Add("RECOVERY_PROCESS_TERMINATION_FAILED")
      }
    }
    if ($recoveryTreeTerminationConfirmed) {
      $recoveryProcess.Dispose()
    }
  }
}

function Set-P34EChildProcessEnvironment(
  [System.Diagnostics.ProcessStartInfo]$StartInfo
) {
  $environmentNames = @(
    "Path",
    "PATH",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "ComSpec",
    "PATHEXT",
    "HOME",
    "LANG",
    "LC_ALL"
  )
  foreach ($environmentName in $environmentNames) {
    if ($StartInfo.EnvironmentVariables.ContainsKey($environmentName)) {
      continue
    }
    $environmentValue = [Environment]::GetEnvironmentVariable(
      $environmentName,
      [EnvironmentVariableTarget]::Process
    )
    if ($null -ne $environmentValue) {
      $StartInfo.EnvironmentVariables[$environmentName] = $environmentValue
    }
  }
  if (
    $script:homelabHostExecution -and
    -not $IsWindows -and
    -not $StartInfo.EnvironmentVariables.ContainsKey("PATH")
  ) {
    $pathValue = [Environment]::GetEnvironmentVariable(
      "PATH",
      [EnvironmentVariableTarget]::Process
    )
    if ([string]::IsNullOrWhiteSpace($pathValue)) {
      $pathValue = [Environment]::GetEnvironmentVariable(
        "Path",
        [EnvironmentVariableTarget]::Process
      )
    }
    if (-not [string]::IsNullOrWhiteSpace($pathValue)) {
      $StartInfo.EnvironmentVariables["PATH"] = $pathValue
    }
  }
}

function Resolve-P34EFailureCode(
  [System.Management.Automation.ErrorRecord]$ErrorRecord
) {
  $candidates = @([string]$ErrorRecord.Exception.Message)
  if ($null -ne $ErrorRecord.ErrorDetails -and $ErrorRecord.ErrorDetails.Message) {
    $candidates += [string]$ErrorRecord.ErrorDetails.Message
  }
  if ($null -ne $ErrorRecord.Exception.InnerException) {
    $candidates += [string]$ErrorRecord.Exception.InnerException.Message
  }
  foreach ($candidate in $candidates) {
    $normalized = $candidate.Trim()
    if ($normalized -match '^(P34_E[A-Z0-9_]+)$') {
      return $Matches[1]
    }
  }
  return $null
}

function Test-P34EUnsafeChildOutputText(
  [string]$Text,
  [string[]]$SensitiveValues
) {
  foreach ($sensitiveValue in @($SensitiveValues)) {
    if ($sensitiveValue -and $Text.Contains($sensitiveValue)) {
      return $true
    }
  }
  if (
    $Text -match
      "(?i)mongodb(?:\+srv)?://|X-Amz-(?:Credential|Signature)=|p3\.service-media\.source\.[0-9a-f]{64}"
  ) {
    return $true
  }
  return $false
}

function Get-P34EDurableChildStageEvidence(
  [string]$DirectoryPath,
  [string]$FileName
) {
  $stagePath = Join-Path $DirectoryPath $FileName
  if (-not (Test-Path -LiteralPath $stagePath)) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $stage = [IO.File]::ReadAllText($stagePath) | ConvertFrom-Json
  if ($null -eq $stage -or $null -eq $stage.evidence) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  return $stage.evidence
}

function Resolve-P34ERestartReceiptEvidence(
  [string]$DirectoryPath,
  [object]$StdoutRestartReceipt
) {
  try {
    return Get-P34EDurableChildStageEvidence $DirectoryPath "40-e03-resume.json"
  } catch {
    return $StdoutRestartReceipt
  }
}

function ConvertFrom-SafeChildOutput(
  [pscustomobject]$Execution,
  [string[]]$SensitiveValues,
  [System.Collections.Generic.List[string]]$CleanupFailures
) {
  try {
    if ($null -eq $Execution) {
      throw "P34_E_CHILD_OUTPUT_INVALID"
    }
    $stdout = [string]$Execution.Stdout
    $stderr = [string]$Execution.Stderr
    if (
      (Test-P34EUnsafeChildOutputText $stdout $SensitiveValues) -or
      (Test-P34EUnsafeChildOutputText $stderr $SensitiveValues)
    ) {
      if ($null -ne $CleanupFailures) {
        $CleanupFailures.Add("SENSITIVE_CHILD_OUTPUT_DETECTED")
      }
      throw "P34_E_CHILD_OUTPUT_REFUSED"
    }
    try {
      $payload = $stdout | ConvertFrom-Json
    } catch {
      throw "P34_E_CHILD_OUTPUT_INVALID"
    }
    if ($null -eq $payload -or $payload -is [array]) {
      throw "P34_E_CHILD_OUTPUT_INVALID"
    }
    return $payload
  } catch {
    $resolvedCode = Resolve-P34EFailureCode $_
    if ($null -ne $resolvedCode) {
      throw $resolvedCode
    }
    throw "P34_E_CHILD_OUTPUT_INVALID"
  }
}

function Test-P34EOwnerOnlyPath(
  [string]$Path,
  [ValidateSet("Directory", "File")][string]$Kind
) {
  try {
    $info = if ($Kind -eq "Directory") {
      [IO.DirectoryInfo]::new($Path)
    } else {
      [IO.FileInfo]::new($Path)
    }
    if (
      -not $info.Exists -or
      ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0
    ) {
      return $false
    }
    if ($script:homelabHostExecution -and -not $IsWindows) {
      return $true
    }
    $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    if ($null -eq $currentSid) {
      return $false
    }
    $acl = $info.GetAccessControl()
    if (
      -not $acl.AreAccessRulesProtected -or
      $acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $currentSid
    ) {
      return $false
    }
    $rules = @($acl.GetAccessRules(
      $true,
      $true,
      [Security.Principal.SecurityIdentifier]
    ))
    return (
      $rules.Count -eq 1 -and
      $rules[0].IdentityReference -eq $currentSid -and
      $rules[0].AccessControlType -eq
        [Security.AccessControl.AccessControlType]::Allow -and
      ($rules[0].FileSystemRights -band
        [Security.AccessControl.FileSystemRights]::FullControl) -eq
        [Security.AccessControl.FileSystemRights]::FullControl
    )
  } catch {
    return $false
  }
}

function Set-P34EOwnerOnlyAcl(
  [string]$Path,
  [ValidateSet("Directory", "File")][string]$Kind,
  [ValidateSet(
    "P34_E_DURABLE_RECEIPT_ACL_FAILED",
    "P34_E_R2_RECOVERY_ACL_FAILED"
  )][string]$FailureCode
) {
  if ($script:homelabHostExecution -and -not $IsWindows) {
    $mode = if ($Kind -eq "Directory") { "700" } else { "600" }
    $chmodResult = Invoke-NativeResult "chmod" @($mode, $Path)
    if ($chmodResult.ExitCode -ne 0) {
      throw $FailureCode
    }
    return
  }
  $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  if ($null -eq $currentSid) {
    throw $FailureCode
  }
  $grant = if ($Kind -eq "Directory") {
    "*$($currentSid.Value):(OI)(CI)F"
  } else {
    "*$($currentSid.Value):F"
  }
  $aclResult = Invoke-NativeResult "icacls.exe" @(
    $Path,
    "/inheritance:r",
    "/grant:r",
    $grant
  )
  if (
    $aclResult.ExitCode -ne 0 -or
    -not (Test-P34EOwnerOnlyPath $Path $Kind)
  ) {
    throw $FailureCode
  }
}

function Protect-P34EOwnerOnlyFile([string]$Path) {
  $fileInfo = [IO.FileInfo]::new($Path)
  if (
    -not $fileInfo.Exists -or
    ($fileInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0
  ) {
    throw "P34_E_DURABLE_RECEIPT_ACL_FAILED"
  }
  Set-P34EOwnerOnlyAcl `
    $Path `
    "File" `
    "P34_E_DURABLE_RECEIPT_ACL_FAILED"
}

function Write-P34EPrivateAtomicJson(
  [string]$DirectoryPath,
  [string]$FileName,
  [object]$Payload,
  [string[]]$SensitiveValues = @()
) {
  if ($FileName -notmatch "^[0-9]{2}-[a-z0-9-]+\.json$") {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $finalPath = [IO.Path]::GetFullPath((Join-Path $DirectoryPath $FileName))
  $pendingPath = [IO.Path]::GetFullPath(
    (Join-Path $DirectoryPath ".$FileName.pending")
  )
  $directoryWithSeparator = $DirectoryPath.TrimEnd(
    [IO.Path]::DirectorySeparatorChar,
    [IO.Path]::AltDirectorySeparatorChar
  ) + [IO.Path]::DirectorySeparatorChar
  if (
    -not $finalPath.StartsWith(
      $directoryWithSeparator,
      [StringComparison]::OrdinalIgnoreCase
    ) -or
    -not $pendingPath.StartsWith(
      $directoryWithSeparator,
      [StringComparison]::OrdinalIgnoreCase
    ) -or
    (Test-Path -LiteralPath $finalPath) -or
    (Test-Path -LiteralPath $pendingPath) -or
    -not (Test-P34EOwnerOnlyPath $DirectoryPath "Directory")
  ) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $serialized = ($Payload | ConvertTo-Json -Compress -Depth 32) + "`n"
  foreach ($sensitiveValue in $SensitiveValues) {
    if ($sensitiveValue -and $serialized.Contains($sensitiveValue)) {
      throw "P34_E_DURABLE_RECEIPT_SENSITIVE_VALUE"
    }
  }
  if (
    $serialized.Length -gt 65536 -or
    $serialized -match
      "(?i)mongodb(?:\+srv)?://|X-Amz-(?:Credential|Signature)=|https?://|p3\.service-media\.source\.[0-9a-f]{64}"
  ) {
    throw "P34_E_DURABLE_RECEIPT_SENSITIVE_VALUE"
  }
  $bytes = [Text.UTF8Encoding]::new($false).GetBytes($serialized)
  $stream = $null
  $moved = $false
  try {
    $stream = [IO.FileStream]::new(
      $pendingPath,
      [IO.FileMode]::CreateNew,
      [IO.FileAccess]::ReadWrite,
      [IO.FileShare]::None,
      4096,
      [IO.FileOptions]::WriteThrough
    )
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush($true)
    $stream.Dispose()
    $stream = $null
    Set-P34EOwnerOnlyAcl `
      $pendingPath `
      "File" `
      "P34_E_DURABLE_RECEIPT_ACL_FAILED"
    # The two-argument overload is available in Windows PowerShell 5.1 and
    # refuses an existing destination, preserving write-once publication.
    [IO.File]::Move($pendingPath, $finalPath)
    $moved = $true
    if (-not (Test-P34EOwnerOnlyPath $finalPath "File")) {
      throw "P34_E_DURABLE_RECEIPT_ACL_FAILED"
    }
  } finally {
    if ($null -ne $stream) {
      $stream.Dispose()
    }
    [Array]::Clear($bytes, 0, $bytes.Length)
    if (-not $moved -and (Test-Path -LiteralPath $pendingPath)) {
      Remove-Item -LiteralPath $pendingPath -Force
    }
  }
  return $finalPath
}

function Test-P34EWindowsHost() {
  return $PSVersionTable.PSEdition -eq "Desktop" -or $IsWindows
}

function Resolve-P34ENodeExecutable() {
  if (Test-P34EWindowsHost) {
    $nodeExecutable = (
      Get-Command node.exe -CommandType Application -ErrorAction Stop |
        Select-Object -First 1
    ).Source
    if (
      [string]::IsNullOrWhiteSpace($nodeExecutable) -or
      -not [IO.Path]::IsPathRooted($nodeExecutable) -or
      [IO.Path]::GetExtension($nodeExecutable) -ne ".exe"
    ) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    return $nodeExecutable
  }
  $nodeExecutable = (Get-Command node -ErrorAction Stop).Source
  if (
    [string]::IsNullOrWhiteSpace($nodeExecutable) -or
    -not [IO.Path]::IsPathRooted($nodeExecutable)
  ) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  return $nodeExecutable
}

function Get-P34ENormalizedReceiptDigest([object]$Value) {
  $inputJson = $Value | ConvertTo-Json -Compress -Depth 32
  $inputBytes = [Text.UTF8Encoding]::new($false).GetBytes($inputJson)
  if (
    [string]::IsNullOrWhiteSpace($inputJson) -or
    $inputBytes.Length -gt 65536
  ) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  try {
    $nodeExecutable = (Resolve-P34ENodeExecutable)
  } catch {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  # Windows PowerShell 5 writes a byte order mark to the child's stdin when the
  # system code page is UTF-8, so the script drops it before parsing.
  $canonicalDigestScript =
    "const fs=require('node:fs');const crypto=require('node:crypto');" +
    "const canonicalizeObject=(value)=>{if(Array.isArray(value))" +
    "return value.map(canonicalizeObject);if(value===null||" +
    "typeof value!=='object')return value;return Object.fromEntries(" +
    "Object.entries(value).sort(([left],[right])=>" +
    "left.localeCompare(right)).map(([key,entry])=>" +
    "[key,canonicalizeObject(entry)]));};const input=JSON.parse(" +
    "fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''));process.stdout.write(crypto.createHash(" +
    "'sha256').update(JSON.stringify(canonicalizeObject(input)))" +
    ".digest('hex'));"
  $process = [Diagnostics.Process]::new()
  $processStarted = $false
  $deadline = $null
  $stdinTask = $null
  $stdoutTask = $null
  $stderrTask = $null
  try {
    $process.StartInfo = [Diagnostics.ProcessStartInfo]::new()
    $process.StartInfo.FileName = $nodeExecutable
    $process.StartInfo.Arguments = "-e `"$canonicalDigestScript`""
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.RedirectStandardInput = $true
    $process.StartInfo.RedirectStandardOutput = $true
    $process.StartInfo.RedirectStandardError = $true
    $process.StartInfo.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
    $process.StartInfo.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
    $process.StartInfo.EnvironmentVariables.Clear()
    Set-P34EChildProcessEnvironment $process.StartInfo
    if (-not $process.Start()) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    $processStarted = $true
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    $stdinTask = $process.StandardInput.BaseStream.WriteAsync(
      $inputBytes,
      0,
      $inputBytes.Length
    )
    $remainingMilliseconds = 5000 - [int]$deadline.ElapsedMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $stdinTask.Wait($remainingMilliseconds)
    ) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    [void]$stdinTask.GetAwaiter().GetResult()
    $process.StandardInput.BaseStream.Close()
    $remainingMilliseconds = 5000 - [int]$deadline.ElapsedMilliseconds
    if (
      $remainingMilliseconds -le 0 -or
      -not $process.WaitForExit($remainingMilliseconds)
    ) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    $stdout = [string]$stdoutTask.GetAwaiter().GetResult()
    $stderr = [string]$stderrTask.GetAwaiter().GetResult()
    if (
      $process.ExitCode -ne 0 -or
      $stderr.Length -ne 0 -or
      $stdout.Length -ne 64 -or
      $stdout -notmatch "^[0-9a-f]{64}$"
    ) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    return $stdout
  } catch {
    if ($processStarted) {
      try {
        if (-not $process.HasExited) {
          $process.Kill()
          [void]$process.WaitForExit(1000)
        }
      } catch {
        # Failure to observe termination cannot weaken the sanitized refusal.
      }
    }
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  } finally {
    if ($null -ne $deadline) {
      $deadline.Stop()
    }
    $stdinTaskCompleted = $null -eq $stdinTask -or $stdinTask.IsCompleted
    $stdinTask = $null
    $stdoutTask = $null
    $stderrTask = $null
    if ($stdinTaskCompleted) {
      [Array]::Clear($inputBytes, 0, $inputBytes.Length)
    }
    $inputBytes = $null
    $inputJson = $null
    $canonicalDigestScript = $null
    $process.Dispose()
  }
}

function Remove-P34EIncompleteDurableReceipt(
  [string]$DirectoryPath,
  [string]$TempRoot,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId
) {
  $normalizedTempRoot = [IO.Path]::GetFullPath($TempRoot).TrimEnd(
    [IO.Path]::DirectorySeparatorChar,
    [IO.Path]::AltDirectorySeparatorChar
  )
  $expectedDirectory = [IO.Path]::GetFullPath(
    (Join-Path $normalizedTempRoot "$durableReceiptDirectoryPrefix$ProofRunId")
  )
  $normalizedDirectory = [IO.Path]::GetFullPath($DirectoryPath).TrimEnd(
    [IO.Path]::DirectorySeparatorChar,
    [IO.Path]::AltDirectorySeparatorChar
  )
  if (
    -not $normalizedDirectory.Equals(
      $expectedDirectory,
      [StringComparison]::OrdinalIgnoreCase
    ) -or
    [IO.Path]::GetFileName($normalizedDirectory) -ne
      "$durableReceiptDirectoryPrefix$ProofRunId"
  ) {
    throw "P34_E_DURABLE_RECEIPT_PARTIAL_CLEANUP_REFUSED"
  }
  if (-not (Test-Path -LiteralPath $normalizedDirectory)) {
    return
  }
  $directoryInfo = [IO.DirectoryInfo]::new($normalizedDirectory)
  if (
    -not $directoryInfo.Exists -or
    ($directoryInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0
  ) {
    throw "P34_E_DURABLE_RECEIPT_PARTIAL_CLEANUP_REFUSED"
  }
  if (-not (Test-P34EOwnerOnlyPath $normalizedDirectory "Directory")) {
    throw "P34_E_DURABLE_RECEIPT_PARTIAL_CLEANUP_OWNERSHIP_UNCONFIRMED"
  }
  $allowedNames = @(
    $durableReceiptManifestFile,
    ".$durableReceiptManifestFile.pending"
  )
  $entries = @([IO.Directory]::EnumerateFileSystemEntries($normalizedDirectory))
  foreach ($entry in $entries) {
    $normalizedEntry = [IO.Path]::GetFullPath($entry)
    if (
      -not ([IO.Path]::GetDirectoryName($normalizedEntry)).Equals(
        $normalizedDirectory,
        [StringComparison]::OrdinalIgnoreCase
      ) -or
      [IO.Path]::GetFileName($normalizedEntry) -notin $allowedNames
    ) {
      throw "P34_E_DURABLE_RECEIPT_PARTIAL_CLEANUP_REFUSED"
    }
    $fileInfo = [IO.FileInfo]::new($normalizedEntry)
    if (
      -not $fileInfo.Exists -or
      ($fileInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0
    ) {
      throw "P34_E_DURABLE_RECEIPT_PARTIAL_CLEANUP_REFUSED"
    }
  }
  foreach ($allowedName in $allowedNames) {
    $allowedPath = [IO.Path]::GetFullPath(
      (Join-Path $normalizedDirectory $allowedName)
    )
    if (Test-Path -LiteralPath $allowedPath) {
      [IO.File]::Delete($allowedPath)
    }
  }
  [IO.Directory]::Delete($normalizedDirectory, $false)
  if (Test-Path -LiteralPath $normalizedDirectory) {
    throw "P34_E_DURABLE_RECEIPT_PARTIAL_CLEANUP_FAILED"
  }
}

function Add-P34ECleanupFailure(
  [System.Collections.Generic.List[string]]$CleanupFailures,
  [string]$Code
) {
  try {
    if (
      $null -ne $CleanupFailures -and
      -not $CleanupFailures.Contains($Code)
    ) {
      $CleanupFailures.Add($Code)
    }
  } catch {
    # Cleanup reporting must never surface an underlying path or ACL error.
  }
}

function Get-P34EConservativePathProbe([string]$Path) {
  try {
    return [pscustomobject][ordered]@{
      accessible = $true
      exists = [bool](Test-Path -LiteralPath $Path -ErrorAction Stop)
    }
  } catch {
    return [pscustomobject][ordered]@{
      accessible = $false
      exists = $true
    }
  }
}

function Resolve-P34EIncompleteDurableReceiptCreation(
  [string]$DirectoryPath,
  [string]$TempRoot,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [bool]$CreationAttempted,
  [bool]$ReceiptCreated,
  [System.Collections.IDictionary]$CreationState,
  [System.Collections.Generic.List[string]]$CleanupFailures
) {
  if (-not $CreationAttempted -or $ReceiptCreated) {
    return
  }
  try {
    $createdByRun = (
      $null -ne $CreationState -and
      $CreationState.Contains("directoryCreatedByRun") -and
      $CreationState["directoryCreatedByRun"] -eq $true
    )
    $initialProbe = Get-P34EConservativePathProbe $DirectoryPath
    if (-not $initialProbe.accessible) {
      Add-P34ECleanupFailure `
        $CleanupFailures `
        "DURABLE_RECEIPT_RESOLUTION_CHECK_FAILED"
      return
    }
    if (-not $createdByRun) {
      if ($initialProbe.exists) {
        Add-P34ECleanupFailure `
          $CleanupFailures `
          "DURABLE_RECEIPT_OWNERSHIP_UNCONFIRMED"
      }
      return
    }
    if ($initialProbe.exists) {
      try {
        Remove-P34EIncompleteDurableReceipt `
          $DirectoryPath `
          $TempRoot `
          $ProofRunId
        $CreationState["directoryCreatedByRun"] = $false
      } catch {
        if (
          [string]$_.Exception.Message -eq
            "P34_E_DURABLE_RECEIPT_PARTIAL_CLEANUP_OWNERSHIP_UNCONFIRMED"
        ) {
          Add-P34ECleanupFailure `
            $CleanupFailures `
            "DURABLE_RECEIPT_OWNERSHIP_UNCONFIRMED"
        }
        Add-P34ECleanupFailure `
          $CleanupFailures `
          "DURABLE_RECEIPT_PARTIAL_CLEANUP_FAILED"
      }
    } else {
      $CreationState["directoryCreatedByRun"] = $false
    }
  } catch {
    Add-P34ECleanupFailure `
      $CleanupFailures `
      "DURABLE_RECEIPT_RESOLUTION_CHECK_FAILED"
  } finally {
    $finalProbe = Get-P34EConservativePathProbe $DirectoryPath
    if (-not $finalProbe.accessible) {
      Add-P34ECleanupFailure `
        $CleanupFailures `
        "DURABLE_RECEIPT_RESOLUTION_CHECK_FAILED"
    }
    if (-not $finalProbe.accessible -or $finalProbe.exists) {
      Add-P34ECleanupFailure `
        $CleanupFailures `
        "DURABLE_RECEIPT_CREATION_INCOMPLETE"
    }
  }
}

function New-P34EExclusiveReceiptDirectory(
  [string]$DirectoryPath,
  [System.Collections.IDictionary]$CreationState
) {
  if ($script:homelabHostExecution -and -not $IsWindows) {
    if (Test-Path -LiteralPath $DirectoryPath) {
      throw "P34_E_DURABLE_RECEIPT_ALREADY_EXISTS"
    }
    $mkdirResult = Invoke-NativeResult "mkdir" @("-m", "700", $DirectoryPath)
    if ($mkdirResult.ExitCode -ne 0) {
      if (Test-Path -LiteralPath $DirectoryPath) {
        throw "P34_E_DURABLE_RECEIPT_ALREADY_EXISTS"
      }
      throw "P34_E_DURABLE_RECEIPT_CREATE_FAILED"
    }
    $CreationState["directoryCreatedByRun"] = $true
    $directoryInfo = [IO.DirectoryInfo]::new($DirectoryPath)
    if (-not $directoryInfo.Exists) {
      throw "P34_E_DURABLE_RECEIPT_CREATE_FAILED"
    }
    return $directoryInfo
  }
  if ($null -eq ("JnbkP34EExclusiveDirectory" -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class JnbkP34EExclusiveDirectory
{
    [DllImport("kernel32.dll", EntryPoint = "CreateDirectoryW",
        CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool Create(
        string path,
        IntPtr securityAttributes);
}
"@
  }
  $created = [JnbkP34EExclusiveDirectory]::Create(
    $DirectoryPath,
    [IntPtr]::Zero
  )
  if (-not $created) {
    $nativeError = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
    if ($nativeError -eq 183) {
      throw "P34_E_DURABLE_RECEIPT_ALREADY_EXISTS"
    }
    throw "P34_E_DURABLE_RECEIPT_CREATE_FAILED"
  }
  $CreationState["directoryCreatedByRun"] = $true
  $directoryInfo = [IO.DirectoryInfo]::new($DirectoryPath)
  if (
    -not $directoryInfo.Exists -or
    ($directoryInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0
  ) {
    throw "P34_E_DURABLE_RECEIPT_CREATE_FAILED"
  }
  return $directoryInfo
}

function New-P34EDurableReceipt(
  [string]$DirectoryPath,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [ValidatePattern("^[0-9a-f]{40}$")][string]$RepositorySha,
  [string]$RepositoryBranch,
  [string]$TargetClassification,
  [System.Collections.IDictionary]$CreationState
) {
  if (
    $null -eq $CreationState -or
    $CreationState.Count -ne 1 -or
    -not $CreationState.Contains("directoryCreatedByRun") -or
    $CreationState["directoryCreatedByRun"] -ne $false
  ) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $directoryInfo = New-P34EExclusiveReceiptDirectory `
    $DirectoryPath `
    $CreationState
  Set-P34EOwnerOnlyAcl `
    $directoryInfo.FullName `
    "Directory" `
    "P34_E_DURABLE_RECEIPT_ACL_FAILED"
  $manifest = [ordered]@{
    schemaVersion = 1
    receiptType = "P34_E_PARENT_OWNED_DURABLE_RECEIPT"
    proofRunId = $ProofRunId
    repositorySha = $RepositorySha
    repositoryBranch = $RepositoryBranch
    targetClassification = $TargetClassification
    owner = "OUTER_WINDOWS_WRAPPER"
    retention = "UNTIL_SANITIZED_FINAL_EVIDENCE_CAPTURE"
  }
  [void](Write-P34EPrivateAtomicJson `
    $DirectoryPath `
    $durableReceiptManifestFile `
    $manifest)
}

function Assert-P34EDurableChildStages(
  [string]$DirectoryPath,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [string[]]$RequiredFiles,
  [string[]]$SensitiveValues
) {
  foreach ($fileName in $RequiredFiles) {
    if (-not $durableReceiptChildStages.Contains($fileName)) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    $expectedStage = $durableReceiptChildStages[$fileName]
    $filePath = Join-Path $DirectoryPath $fileName
    Protect-P34EOwnerOnlyFile $filePath
    if (-not (Test-P34EOwnerOnlyPath $filePath "File")) {
      throw "P34_E_DURABLE_RECEIPT_ACL_FAILED"
    }
    $text = [IO.File]::ReadAllText($filePath)
    foreach ($sensitiveValue in $SensitiveValues) {
      if ($sensitiveValue -and $text.Contains($sensitiveValue)) {
        throw "P34_E_DURABLE_RECEIPT_SENSITIVE_VALUE"
      }
    }
    if (
      $text.Length -gt 65536 -or
      $text -match
        "(?i)mongodb(?:\+srv)?://|X-Amz-(?:Credential|Signature)=|https?://|p3\.service-media\.source\.[0-9a-f]{64}"
    ) {
      throw "P34_E_DURABLE_RECEIPT_SENSITIVE_VALUE"
    }
    try {
      $stage = $text | ConvertFrom-Json
    } catch {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    $expectedFields = @(
      "schemaVersion",
      "receiptType",
      "proofRunId",
      "executionOrder",
      "logicalPhase",
      "checkpoint",
      "result",
      "evidence",
      "privacy",
      "deliveryFences",
      "normalizedReceiptDigest"
    )
    if (
      $null -eq $stage -or
      $stage -is [array] -or
      @($stage.PSObject.Properties).Count -ne $expectedFields.Count -or
      @($expectedFields | Where-Object {
        $_ -notin $stage.PSObject.Properties.Name
      }).Count -ne 0 -or
      $stage.schemaVersion -ne 1 -or
      $stage.receiptType -ne "P34_E_DURABLE_STAGE" -or
      $stage.proofRunId -ne $ProofRunId -or
      $stage.executionOrder -ne $expectedStage.order -or
      $stage.logicalPhase -ne $expectedStage.phase -or
      $stage.checkpoint -ne $expectedStage.checkpoint -or
      $stage.result -ne "PASS" -or
      $stage.normalizedReceiptDigest -notmatch "^[0-9a-f]{64}$" -or
      $stage.privacy.credentials -ne "ABSENT" -or
      $stage.privacy.mongoUri -ne "ABSENT" -or
      $stage.privacy.r2Key -ne "ABSENT" -or
      $stage.privacy.rawObjectKey -ne "ABSENT" -or
      $stage.privacy.rawProviderPayload -ne "ABSENT" -or
      $stage.privacy.rawFixtureBytes -ne "ABSENT" -or
      -not (Test-P34EDeliveryFences $stage.deliveryFences)
    ) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    $unsigned = [ordered]@{
      schemaVersion = $stage.schemaVersion
      receiptType = $stage.receiptType
      proofRunId = $stage.proofRunId
      executionOrder = $stage.executionOrder
      logicalPhase = $stage.logicalPhase
      checkpoint = $stage.checkpoint
      result = $stage.result
      evidence = $stage.evidence
      privacy = $stage.privacy
      deliveryFences = $stage.deliveryFences
    }
    if (
      $stage.normalizedReceiptDigest -ne
        (Get-P34ENormalizedReceiptDigest $unsigned)
    ) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
  }
}

function New-P34EDurableParentStageEnvelope(
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [string]$FileName,
  [int]$ExecutionOrder,
  [ValidateSet("P34-E05", "P34-E06", "FINAL")][string]$LogicalPhase,
  [ValidateSet("RECOVERY_CONFIRMED", "OUTER_CLEANUP_COMPLETE", "CAPTURE_READY")]
    [string]$Checkpoint,
  [ValidateSet("PASS", "BLOCKED")][string]$Result,
  [object]$Evidence
) {
  if (-not $durableReceiptParentStages.Contains($FileName)) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $expectedStage = $durableReceiptParentStages[$FileName]
  if (
    $ExecutionOrder -ne $expectedStage.order -or
    $LogicalPhase -ne $expectedStage.phase -or
    $Checkpoint -ne $expectedStage.checkpoint -or
    $Result -notin $expectedStage.results -or
    $null -eq $Evidence -or
    $Evidence -is [array]
  ) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $unsigned = [ordered]@{
    schemaVersion = 1
    receiptType = "P34_E_PARENT_DURABLE_STAGE"
    proofRunId = $ProofRunId
    executionOrder = $ExecutionOrder
    logicalPhase = $LogicalPhase
    checkpoint = $Checkpoint
    result = $Result
    evidence = $Evidence
    privacy = [ordered]@{
      credentials = "ABSENT"
      mongoUri = "ABSENT"
      r2Key = "ABSENT"
      rawObjectKey = "ABSENT"
      rawProviderPayload = "ABSENT"
      rawFixtureBytes = "ABSENT"
    }
    deliveryFences = [ordered]@{
      PUBLIC_OBJECT_DELIVERY = "NO"
      PUBLIC_BINDING = "NO"
      PUBLICATION_READY = "NO"
      PUBLIC_SERVICE_LISTING_MUTATION = "NO"
      DISPLAY_REFERENCE = $null
    }
  }
  $payload = [ordered]@{}
  foreach ($key in $unsigned.Keys) {
    $payload[$key] = $unsigned[$key]
  }
  $payload["normalizedReceiptDigest"] =
    Get-P34ENormalizedReceiptDigest $unsigned
  return $payload
}

function Assert-P34EDurableParentStage(
  [string]$DirectoryPath,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [string]$FileName,
  [ValidateSet("PASS", "BLOCKED")][string]$ExpectedResult,
  [object]$ExpectedEvidence,
  [string[]]$SensitiveValues = @()
) {
  if (-not $durableReceiptParentStages.Contains($FileName)) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $expectedStage = $durableReceiptParentStages[$FileName]
  $filePath = Join-Path $DirectoryPath $FileName
  Protect-P34EOwnerOnlyFile $filePath
  if (-not (Test-P34EOwnerOnlyPath $filePath "File")) {
    throw "P34_E_DURABLE_RECEIPT_ACL_FAILED"
  }
  $text = [IO.File]::ReadAllText($filePath)
  foreach ($sensitiveValue in $SensitiveValues) {
    if ($sensitiveValue -and $text.Contains($sensitiveValue)) {
      throw "P34_E_DURABLE_RECEIPT_SENSITIVE_VALUE"
    }
  }
  if (
    $text.Length -gt 65536 -or
    $text -match
      "(?i)mongodb(?:\+srv)?://|X-Amz-(?:Credential|Signature)=|https?://|p3\.service-media\.source\.[0-9a-f]{64}"
  ) {
    throw "P34_E_DURABLE_RECEIPT_SENSITIVE_VALUE"
  }
  try {
    $stage = $text | ConvertFrom-Json
  } catch {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $expectedFields = @(
    "schemaVersion",
    "receiptType",
    "proofRunId",
    "executionOrder",
    "logicalPhase",
    "checkpoint",
    "result",
    "evidence",
    "privacy",
    "deliveryFences",
    "normalizedReceiptDigest"
  )
  $expectedPrivacyFields = @(
    "credentials",
    "mongoUri",
    "r2Key",
    "rawObjectKey",
    "rawProviderPayload",
    "rawFixtureBytes"
  )
  if (
    $null -eq $stage -or
    $stage -is [array] -or
    @($stage.PSObject.Properties).Count -ne $expectedFields.Count -or
    @($expectedFields | Where-Object {
      $_ -notin $stage.PSObject.Properties.Name
    }).Count -ne 0 -or
    $stage.schemaVersion -ne 1 -or
    $stage.receiptType -ne "P34_E_PARENT_DURABLE_STAGE" -or
    $stage.proofRunId -ne $ProofRunId -or
    $stage.executionOrder -ne $expectedStage.order -or
    $stage.logicalPhase -ne $expectedStage.phase -or
    $stage.checkpoint -ne $expectedStage.checkpoint -or
    $stage.result -ne $ExpectedResult -or
    $stage.result -notin $expectedStage.results -or
    $null -eq $stage.evidence -or
    $stage.evidence -is [array] -or
    $null -eq $stage.privacy -or
    @($stage.privacy.PSObject.Properties).Count -ne
      $expectedPrivacyFields.Count -or
    @($expectedPrivacyFields | Where-Object {
      $_ -notin $stage.privacy.PSObject.Properties.Name
    }).Count -ne 0 -or
    $stage.privacy.credentials -ne "ABSENT" -or
    $stage.privacy.mongoUri -ne "ABSENT" -or
    $stage.privacy.r2Key -ne "ABSENT" -or
    $stage.privacy.rawObjectKey -ne "ABSENT" -or
    $stage.privacy.rawProviderPayload -ne "ABSENT" -or
    $stage.privacy.rawFixtureBytes -ne "ABSENT" -or
    -not (Test-P34EDeliveryFences $stage.deliveryFences) -or
    $stage.normalizedReceiptDigest -notmatch "^[0-9a-f]{64}$"
  ) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $unsigned = [ordered]@{
    schemaVersion = $stage.schemaVersion
    receiptType = $stage.receiptType
    proofRunId = $stage.proofRunId
    executionOrder = $stage.executionOrder
    logicalPhase = $stage.logicalPhase
    checkpoint = $stage.checkpoint
    result = $stage.result
    evidence = $stage.evidence
    privacy = $stage.privacy
    deliveryFences = $stage.deliveryFences
  }
  $expectedEnvelope = New-P34EDurableParentStageEnvelope `
    $ProofRunId `
    $FileName `
    $expectedStage.order `
    $expectedStage.phase `
    $expectedStage.checkpoint `
    $ExpectedResult `
    $ExpectedEvidence
  if (
    $stage.normalizedReceiptDigest -ne
      (Get-P34ENormalizedReceiptDigest $unsigned) -or
    $stage.normalizedReceiptDigest -ne
      $expectedEnvelope.normalizedReceiptDigest
  ) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
}

function Write-P34EDurableParentStage(
  [string]$DirectoryPath,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [string]$FileName,
  [int]$ExecutionOrder,
  [ValidateSet("P34-E05", "P34-E06", "FINAL")][string]$LogicalPhase,
  [ValidateSet("RECOVERY_CONFIRMED", "OUTER_CLEANUP_COMPLETE", "CAPTURE_READY")]
    [string]$Checkpoint,
  [ValidateSet("PASS", "BLOCKED")][string]$Result,
  [object]$Evidence,
  [string[]]$SensitiveValues = @()
) {
  $payload = New-P34EDurableParentStageEnvelope `
    $ProofRunId `
    $FileName `
    $ExecutionOrder `
    $LogicalPhase `
    $Checkpoint `
    $Result `
    $Evidence
  [void](Write-P34EPrivateAtomicJson `
    $DirectoryPath `
    $FileName `
    $payload `
    $SensitiveValues)
  Assert-P34EDurableParentStage `
    $DirectoryPath `
    $ProofRunId `
    $FileName `
    $Result `
    $Evidence `
    $SensitiveValues
}

function Assert-P34EDurableReceiptStageSet(
  [string]$DirectoryPath,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [System.Collections.IDictionary]$ExpectedParentStages,
  [string[]]$SensitiveValues = @()
) {
  if (
    $null -eq $ExpectedParentStages -or
    $ExpectedParentStages.Count -ne $durableReceiptParentStages.Count -or
    @($durableReceiptParentStages.Keys | Where-Object {
      -not $ExpectedParentStages.Contains($_)
    }).Count -ne 0 -or
    -not (Test-P34EOwnerOnlyPath $DirectoryPath "Directory")
  ) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  $expectedNames = @(
    $durableReceiptManifestFile
    $durableReceiptChildStages.Keys
    $durableReceiptParentStages.Keys
  )
  $entries = @([IO.Directory]::EnumerateFileSystemEntries($DirectoryPath))
  if ($entries.Count -ne $expectedNames.Count) {
    throw "P34_E_DURABLE_RECEIPT_INVALID"
  }
  foreach ($entry in $entries) {
    $normalizedEntry = [IO.Path]::GetFullPath($entry)
    $fileInfo = [IO.FileInfo]::new($normalizedEntry)
    if (
      -not ([IO.Path]::GetDirectoryName($normalizedEntry)).Equals(
        $DirectoryPath,
        [StringComparison]::OrdinalIgnoreCase
      ) -or
      [IO.Path]::GetFileName($normalizedEntry) -notin $expectedNames -or
      -not $fileInfo.Exists -or
      ($fileInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0
    ) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
  }
  Protect-P34EOwnerOnlyFile (Join-Path `
    $DirectoryPath `
    $durableReceiptManifestFile)
  Assert-P34EDurableChildStages `
    $DirectoryPath `
    $ProofRunId `
    @($durableReceiptChildStages.Keys) `
    $SensitiveValues
  foreach ($fileName in $durableReceiptParentStages.Keys) {
    $expectation = $ExpectedParentStages[$fileName]
    if (
      $null -eq $expectation -or
      $expectation -is [array] -or
      $expectation.Count -ne 2 -or
      -not $expectation.Contains("result") -or
      -not $expectation.Contains("evidence")
    ) {
      throw "P34_E_DURABLE_RECEIPT_INVALID"
    }
    Assert-P34EDurableParentStage `
      $DirectoryPath `
      $ProofRunId `
      $fileName `
      $expectation["result"] `
      $expectation["evidence"] `
      $SensitiveValues
  }
}

function Clear-P34EIncompleteRecoveryWitness(
  [string]$DirectoryPath,
  [string]$FilePath,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId
) {
  if (-not (Test-Path -LiteralPath $DirectoryPath)) {
    return
  }
  if (-not (Test-Path -LiteralPath $FilePath)) {
    Remove-Item -LiteralPath $DirectoryPath -Recurse -Force
    return
  }
  try {
    $lines = [IO.File]::ReadAllLines($FilePath)
    if ($lines.Count -gt 3) {
      throw "P34_E_R2_RECOVERY_PATH_ALREADY_EXISTS"
    }
    $armed = $lines[0] | ConvertFrom-Json
    if ($armed.proofRunId -ne $ProofRunId -or $armed.recordType -ne "ARMED") {
      throw "P34_E_R2_RECOVERY_PATH_ALREADY_EXISTS"
    }
    Remove-Item -LiteralPath $FilePath -Force
    [IO.Directory]::Delete($DirectoryPath, $false)
  } catch {
    if ([string]$_.Exception.Message -eq "P34_E_R2_RECOVERY_PATH_ALREADY_EXISTS") {
      throw
    }
    throw "P34_E_R2_RECOVERY_PATH_ALREADY_EXISTS"
  }
}

function New-P34ERecoveryWitness(
  [string]$DirectoryPath,
  [string]$FilePath,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId
) {
  if (
    (Test-Path -LiteralPath $DirectoryPath) -or
    (Test-Path -LiteralPath $FilePath)
  ) {
    throw "P34_E_R2_RECOVERY_PATH_ALREADY_EXISTS"
  }
  if (-not ($script:homelabHostExecution -and -not $IsWindows)) {
    $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    if ($null -eq $currentSid) {
      throw "P34_E_R2_RECOVERY_ACL_FAILED"
    }
  }
  $directoryInfo = [IO.Directory]::CreateDirectory($DirectoryPath)
  Set-P34EOwnerOnlyAcl `
    $directoryInfo.FullName `
    "Directory" `
    "P34_E_R2_RECOVERY_ACL_FAILED"

  $nonceBytes = New-CryptoRandomBytes 32
  $recoveryAuthorityNonce = (
    [BitConverter]::ToString($nonceBytes).Replace("-", "").ToLowerInvariant()
  )
  $armedRecord = [ordered]@{
    schemaVersion = 1
    recordType = "ARMED"
    sequence = 0
    proofRunId = $ProofRunId
    recoveryAuthorityNonce = $recoveryAuthorityNonce
  }
  $armedBytes = [Text.UTF8Encoding]::new($false).GetBytes(
    ($armedRecord | ConvertTo-Json -Compress) + "`n"
  )
  $stream = [IO.FileStream]::new(
    $FilePath,
    [IO.FileMode]::CreateNew,
    [IO.FileAccess]::ReadWrite,
    [IO.FileShare]::None,
    4096,
    [IO.FileOptions]::WriteThrough
  )
  try {
    $stream.Write($armedBytes, 0, $armedBytes.Length)
    $stream.Flush($true)
  } finally {
    $stream.Dispose()
    [Array]::Clear($armedBytes, 0, $armedBytes.Length)
    [Array]::Clear($nonceBytes, 0, $nonceBytes.Length)
  }
  Set-P34EOwnerOnlyAcl `
    $FilePath `
    "File" `
    "P34_E_R2_RECOVERY_ACL_FAILED"
  if (-not (Test-P34ERecoveryWitnessOwnership `
    $DirectoryPath `
    $FilePath `
    $ProofRunId `
    $recoveryAuthorityNonce)) {
    throw "P34_E_R2_RECOVERY_ACL_FAILED"
  }
  return $recoveryAuthorityNonce
}

function Test-P34ERecoveryWitnessOwnership(
  [string]$DirectoryPath,
  [string]$FilePath,
  [ValidatePattern("^[0-9a-f]{32}$")][string]$ProofRunId,
  [ValidatePattern("^[0-9a-f]{64}$")][string]$RecoveryAuthorityNonce
) {
  try {
    $directoryInfo = [IO.DirectoryInfo]::new($DirectoryPath)
    $fileInfo = [IO.FileInfo]::new($FilePath)
    if (
      -not $directoryInfo.Exists -or
      -not $fileInfo.Exists -or
      ($directoryInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0 -or
      ($fileInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0
    ) {
      return $false
    }
    if ($script:homelabHostExecution -and -not $IsWindows) {
      if (-not (Test-P34EOwnerOnlyPath $DirectoryPath "Directory")) {
        return $false
      }
      if (-not (Test-P34EOwnerOnlyPath $FilePath "File")) {
        return $false
      }
    } else {
      $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
      $directoryAcl = $directoryInfo.GetAccessControl()
      $fileAcl = $fileInfo.GetAccessControl()
      foreach ($acl in @($directoryAcl, $fileAcl)) {
        if (
          -not $acl.AreAccessRulesProtected -or
          $acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $currentSid
        ) {
          return $false
        }
        $rules = @($acl.GetAccessRules(
          $true,
          $true,
          [Security.Principal.SecurityIdentifier]
        ))
        if (
          $rules.Count -ne 1 -or
          $rules[0].IdentityReference -ne $currentSid -or
          $rules[0].AccessControlType -ne
            [Security.AccessControl.AccessControlType]::Allow -or
          ($rules[0].FileSystemRights -band
            [Security.AccessControl.FileSystemRights]::FullControl) -ne
            [Security.AccessControl.FileSystemRights]::FullControl
        ) {
          return $false
        }
      }
    }
    $reader = [IO.StreamReader]::new(
      [IO.FileStream]::new(
        $FilePath,
        [IO.FileMode]::Open,
        [IO.FileAccess]::Read,
        [IO.FileShare]::Read
      ),
      [Text.UTF8Encoding]::new($false, $true),
      $false,
      4096,
      $false
    )
    try {
      $firstRecord = $reader.ReadLine() | ConvertFrom-Json
    } finally {
      $reader.Dispose()
    }
    $expectedFields = @(
      "schemaVersion",
      "recordType",
      "sequence",
      "proofRunId",
      "recoveryAuthorityNonce"
    )
    return (
      $null -ne $firstRecord -and
      @($firstRecord.PSObject.Properties).Count -eq $expectedFields.Count -and
      @($expectedFields | Where-Object {
        $_ -notin $firstRecord.PSObject.Properties.Name
      }).Count -eq 0 -and
      $firstRecord.schemaVersion -eq 1 -and
      $firstRecord.recordType -eq "ARMED" -and
      $firstRecord.sequence -eq 0 -and
      $firstRecord.proofRunId -eq $ProofRunId -and
      $firstRecord.recoveryAuthorityNonce -eq $RecoveryAuthorityNonce
    )
  } catch {
    return $false
  }
}

function Test-P34EDeliveryFences([AllowNull()][object]$DeliveryFences) {
  $expectedKeys = @(
    "PUBLIC_OBJECT_DELIVERY",
    "PUBLIC_BINDING",
    "PUBLICATION_READY",
    "PUBLIC_SERVICE_LISTING_MUTATION",
    "DISPLAY_REFERENCE"
  )
  if (
    $null -eq $DeliveryFences -or
    @($DeliveryFences.PSObject.Properties).Count -ne $expectedKeys.Count -or
    @($expectedKeys | Where-Object {
      $_ -notin $DeliveryFences.PSObject.Properties.Name
    }).Count -ne 0
  ) {
    return $false
  }
  return (
    $DeliveryFences.PUBLIC_OBJECT_DELIVERY -eq "NO" -and
    $DeliveryFences.PUBLIC_BINDING -eq "NO" -and
    $DeliveryFences.PUBLICATION_READY -eq "NO" -and
    $DeliveryFences.PUBLIC_SERVICE_LISTING_MUTATION -eq "NO" -and
    $null -eq $DeliveryFences.DISPLAY_REFERENCE
  )
}

function Get-RequiredProcessEnvironment([string]$Name) {
  $value = [Environment]::GetEnvironmentVariable(
    $Name,
    [EnvironmentVariableTarget]::Process
  )
  if ([string]::IsNullOrWhiteSpace($value)) {
    throw "P34_E_R2_CONFIG_MISSING"
  }
  if ($value.Length -gt 256 -or $value -notmatch "^[\x21-\x7e]+$") {
    throw "P34_E_R2_CONFIG_INVALID"
  }
  return $value
}

function Get-LocalProtectedContainerState([string]$Name) {
  $result = Invoke-LocalDocker @(
    "container", "inspect", "--format",
    "{{.Id}}|{{if .State.Running}}running{{else}}stopped{{end}}|{{.RestartCount}}|{{.State.StartedAt}}|{{.State.FinishedAt}}",
    $Name
  )
  if ($result.ExitCode -ne 0) {
    $absenceResult = Invoke-LocalDocker @(
      "container", "ls", "--all",
      "--filter", "name=$Name",
      "--format", "{{.Names}}"
    )
    if (
      $absenceResult.ExitCode -ne 0 -or
      @($absenceResult.Output | Where-Object {
        -not [string]::IsNullOrWhiteSpace([string]$_)
      }).Count -ne 0
    ) {
      throw "P34_E_PROTECTED_CONTAINER_STATE_UNKNOWN"
    }
    return "absent"
  }
  if (@($result.Output).Count -ne 1) {
    throw "P34_E_PROTECTED_CONTAINER_STATE_UNKNOWN"
  }
  return ([string]$result.Output[0]).Trim()
}

function Get-RemoteProtectedContainerState([string]$Name) {
  if ($Name -notmatch "^jnbk-(?:app|nginx)$") {
    throw "P34_E_PROTECTED_CONTAINER_NAME_REFUSED"
  }
  $command = "sudo -n docker version --format '{{.Server.Version}}' >/dev/null || exit 50; state=`$(sudo -n docker container inspect --format '{{.Id}}|{{if .State.Running}}running{{else}}stopped{{end}}|{{.RestartCount}}|{{.State.StartedAt}}|{{.State.FinishedAt}}' -- '$Name' 2>/dev/null); inspect_code=`$?; if [ `"`$inspect_code`" = 0 ]; then printf '%s\n' `"`$state`"; else matches=`$(sudo -n docker container ls --all --filter 'name=$Name' --format '{{.Names}}') || exit 51; test -z `"`$matches`" || exit 52; printf absent; fi"
  $result = Invoke-RemoteRead $command
  if ($result.ExitCode -ne 0 -or @($result.Output).Count -ne 1) {
    throw "P34_E_PROTECTED_CONTAINER_STATE_UNKNOWN"
  }
  return ([string]$result.Output[0]).Trim()
}

function Test-LocalDockerTarget {
  if ($null -eq (Get-Command docker -ErrorAction SilentlyContinue)) {
    return $false
  }
  foreach ($overrideName in @(
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH"
  )) {
    if ([Environment]::GetEnvironmentVariable($overrideName)) {
      return $false
    }
  }
  $contextResult = Invoke-LocalDocker @("context", "inspect")
  if ($contextResult.ExitCode -ne 0) {
    return $false
  }
  try {
    $contexts = @((($contextResult.Output -join "`n") | ConvertFrom-Json))
    if ($contexts.Count -ne 1) {
      return $false
    }
    $endpoint = [string]$contexts[0].Endpoints.docker.Host
  } catch {
    return $false
  }
  if ($endpoint -notmatch "^(?:npipe|unix)://") {
    return $false
  }
  $engineResult = Invoke-LocalDocker @(
    "version", "--format", "{{.Server.Os}}|{{.Server.Arch}}"
  )
  if ($engineResult.ExitCode -ne 0 -or @($engineResult.Output).Count -ne 1) {
    return $false
  }
  return ([string]$engineResult.Output[0]).Trim() -match "^linux\|(?:amd64|arm64)$"
}

function Assert-LocalResourcesAbsent(
  [System.Collections.IDictionary]$Resources,
  [string]$TempDirectory
) {
  foreach ($entry in @(
    @("container", "ls", "--all", "--filter", "name=$($Resources.container)", "--format", "{{.Names}}"),
    @("network", "ls", "--filter", "name=$($Resources.network)", "--format", "{{.Name}}"),
    @("volume", "ls", "--filter", "name=$($Resources.volume)", "--format", "{{.Name}}")
  )) {
    $result = Invoke-LocalDocker @($entry)
    if ($result.ExitCode -ne 0) {
      throw "P34_E_RUN_RESOURCE_ABSENCE_UNPROVABLE"
    }
    if (
      @($result.Output | Where-Object {
        -not [string]::IsNullOrWhiteSpace([string]$_)
      }).Count -ne 0
    ) {
      throw "P34_E_RUN_RESOURCE_ALREADY_EXISTS"
    }
  }
  if (Test-Path -LiteralPath $TempDirectory) {
    throw "P34_E_RUN_RESOURCE_ALREADY_EXISTS"
  }
}

function Assert-HomelabHostResourcesAbsent(
  [System.Collections.IDictionary]$Resources,
  [string]$TempDirectory
) {
  $command =
    "sudo -n docker version --format '{{.Server.Version}}' >/dev/null || exit 60; " +
    "if sudo -n docker container inspect -- '$($Resources.container)' >/dev/null 2>&1; then exit 62; fi; " +
    "if sudo -n docker network inspect -- '$($Resources.network)' >/dev/null 2>&1; then exit 64; fi; " +
    "if sudo -n docker volume inspect -- '$($Resources.volume)' >/dev/null 2>&1; then exit 66; fi; " +
    "test ! -e '$TempDirectory' || exit 67"
  $result = Invoke-HomelabHostShell $command $null 60000
  if (
    $result.TransportState -eq "AMBIGUOUS" -or
    $result.TransportState -ne "REMOTE_COMPLETED"
  ) {
    throw "P34_E_RUN_RESOURCE_ABSENCE_UNPROVABLE"
  }
  if ($result.ExitCode -eq 0) {
    return
  }
  if ($result.ExitCode -in @(62, 64, 66, 67)) {
    throw "P34_E_RUN_RESOURCE_ALREADY_EXISTS"
  }
  throw "P34_E_RUN_RESOURCE_ABSENCE_UNPROVABLE"
}

function Assert-RemoteResourcesAbsent(
  [System.Collections.IDictionary]$Resources,
  [string]$TempDirectory
) {
  $command = "sudo -n docker version --format '{{.Server.Version}}' >/dev/null || exit 60; container_matches=`$(sudo -n docker container ls --all --filter 'name=$($Resources.container)' --format '{{.Names}}') || exit 61; test -z `"`$container_matches`" || exit 62; network_matches=`$(sudo -n docker network ls --filter 'name=$($Resources.network)' --format '{{.Name}}') || exit 63; test -z `"`$network_matches`" || exit 64; volume_matches=`$(sudo -n docker volume ls --filter 'name=$($Resources.volume)' --format '{{.Name}}') || exit 65; test -z `"`$volume_matches`" || exit 66; test ! -e '$TempDirectory' || exit 67"
  $result = Invoke-RemoteRead $command
  if ($result.ExitCode -ne 0) {
    throw "P34_E_RUN_RESOURCE_ALREADY_EXISTS_OR_UNPROVABLE"
  }
}

function Assert-P34ERemoteProvisionedState(
  [System.Collections.IDictionary]$Resources,
  [string]$TempDirectory,
  [string]$RunId,
  [System.Collections.IDictionary]$ExpectedDigests
) {
  $fileNames = @(
    "ownership",
    "keyfile",
    "root-password",
    "ping.js",
    "initiate.js",
    "primary.js",
    "drop.js"
  )
  $digestFileNames = @(
    "ownership",
    "ping.js",
    "initiate.js",
    "primary.js",
    "drop.js"
  )
  $secretFileSizes = [ordered]@{
    "keyfile" = 128
    "root-password" = 48
  }
  if (
    @($ExpectedDigests.Keys).Count -ne $digestFileNames.Count -or
    @($digestFileNames | Where-Object {
      -not $ExpectedDigests.Contains($_) -or
      [string]$ExpectedDigests[$_] -notmatch "^[0-9a-f]{64}$"
    }).Count -ne 0
  ) {
    throw "P34_E_REMOTE_PROVISION_DIGEST_SET_INVALID"
  }
  $fileChecks = @($fileNames | ForEach-Object {
    $fileName = $_
    $fileCheck = "sudo -n test -f '$TempDirectory/$fileName' && " +
      "test `"`$(sudo -n stat -c '%u:%g|%a|%F' -- '$TempDirectory/$fileName')`" = " +
      "'0:0|400|regular file'"
    if ($secretFileSizes.Contains($fileName)) {
      $fileCheck += " && test `"`$(sudo -n stat -c '%s' -- '$TempDirectory/$fileName')`" = '$($secretFileSizes[$fileName])'"
    } else {
      $fileCheck += " && test `"`$(sudo -n sha256sum -- '$TempDirectory/$fileName' | cut -d ' ' -f 1)`" = '$($ExpectedDigests[$fileName])'"
    }
    $fileCheck
  })
  $commandParts = @(
    "sudo -n test -d '$TempDirectory'",
    "test `"`$(sudo -n stat -c '%u:%g|%a|%F' -- '$TempDirectory')`" = '0:0|700|directory'",
    "test `"`$(sudo -n find '$TempDirectory' -mindepth 1 -maxdepth 1 -printf . | wc -c | tr -d ' ')`" = 7"
  ) + @($fileChecks) + @(
    "test `"`$(sudo -n cat -- '$TempDirectory/ownership')`" = '$RunId'",
    "! sudo -n docker container inspect -- '$($Resources.container)' >/dev/null 2>&1",
    "network_owner=`$(sudo -n docker network inspect --format '{{.Internal}}|{{index .Labels `"com.jnbk.disposable`"}}|{{index .Labels `"com.jnbk.run-id`"}}' -- '$($Resources.network)')",
    "test `"`$network_owner`" = 'true|service-media-p3-4-e|$RunId'",
    "volume_owner=`$(sudo -n docker volume inspect --format '{{index .Labels `"com.jnbk.disposable`"}}|{{index .Labels `"com.jnbk.run-id`"}}' -- '$($Resources.volume)')",
    "test `"`$volume_owner`" = 'service-media-p3-4-e|$RunId'",
    "printf 'PROVISIONED\n'"
  )
  $command = $commandParts -join " && "
  $result = Invoke-RemoteRead $command 1 20000
  if (
    $result.TransportState -ne "REMOTE_COMPLETED" -or
    $result.ExitCode -ne 0 -or
    @($result.Output).Count -ne 1 -or
    [string]$result.Output[0] -cne "PROVISIONED"
  ) {
    throw "P34_E_REMOTE_PROVISION_READBACK_FAILED"
  }
}

function Assert-LocalOwnedResource(
  [string]$Kind,
  [string]$Name,
  [string]$RunId
) {
  $labelsPath = if ($Kind -eq "container") {
    ".Config.Labels"
  } else {
    ".Labels"
  }
  $result = Invoke-LocalDocker @(
    $Kind,
    "inspect",
    "--format",
    "{{index $labelsPath `"com.jnbk.disposable`"}}|{{index $labelsPath `"com.jnbk.run-id`"}}",
    $Name
  )
  if ($result.ExitCode -ne 0) {
    return $false
  }
  if (@($result.Output).Count -ne 1) {
    throw "P34_E_RESOURCE_OWNERSHIP_UNPROVABLE"
  }
  if (([string]$result.Output[0]).Trim() -ne "service-media-p3-4-e|$RunId") {
    throw "P34_E_RESOURCE_OWNERSHIP_MISMATCH"
  }
  return $true
}

$runId = Resolve-ProofRunId $ProofRunId $DryRun.IsPresent
$resourceNames = [ordered]@{
  container = "jnbk-p3-4-mongo-$runId"
  network = "jnbk-p3-4-mongo-net-$runId"
  volume = "jnbk-p3-4-mongo-data-$runId"
  database = "jnbk_p3_4_$runId"
  temp = "jnbk-p3-4-$runId"
}
$databaseUser = "p34e_$runId"

foreach ($resourceName in $resourceNames.Values) {
  if (
    $resourceName -in @("jnbk-app", "jnbk-nginx", "jnbk_v2_prod") -or
    $resourceName.Contains("*") -or
    $resourceName.Contains("?") -or
    $resourceName.Contains("..") -or
    $resourceName -notmatch "^[a-z0-9_-]+$"
  ) {
    Write-Refusal "RUN_RESOURCE_OWNERSHIP_INVALID" $runId $null
  }
}

if ($DryRun) {
  $plan = [ordered]@{
    status = "DRY_RUN"
    wave = "E"
    proofRunId = $runId
    requestedTarget = $Target.ToUpperInvariant()
    targetResolution = if ($Target -eq "Auto") {
      "LOCAL_FIRST_THEN_HOMELAB"
    } else {
      $Target.ToUpperInvariant()
    }
    actions = @(
      [ordered]@{ action = "target-read-only-classification"; mutation = $false; network = $false },
      [ordered]@{ action = "protected-container-snapshot"; mutation = $false; network = ($Target -notin @("Local", "HomelabHost")) },
      [ordered]@{ action = "exact-resource-collision-check"; mutation = $false; network = ($Target -notin @("Local", "HomelabHost")) },
      [ordered]@{ action = "parent-owned-durable-stage-receipt"; mutation = $true; network = $false },
      [ordered]@{ action = "disposable-mongo-start"; mutation = $true; network = $true },
      [ordered]@{ action = "reserved-index-apply"; mutation = $true; network = $false },
      [ordered]@{ action = "transaction-cas-idempotency"; mutation = $true; network = $false },
      [ordered]@{ action = "durable-restart-resume"; mutation = $true; network = $false },
      [ordered]@{ action = "production-coordinator-hard-off"; mutation = $false; network = $false },
      [ordered]@{ action = "owner-only-armed-r2-recovery-witness"; mutation = $true; network = $false },
      [ordered]@{ action = "one-private-source-r2-object"; mutation = $true; network = $true },
      [ordered]@{ action = "fresh-process-exact-r2-recovery-cleanup"; mutation = $true; network = $true },
      [ordered]@{ action = "exact-cleanup-and-protected-container-compare"; mutation = $true; network = $true }
    )
    runOwnedResources = $resourceNames
    mongoImage = $mongoImage
    imagePullAllowed = $false
    mongoNetworkInternal = $true
    protectedContainers = @("jnbk-app", "jnbk-nginx")
    requiredOwnerConfirmations = @($ownerTokens.Values)
    childEnvironmentAllowlist = @(
      "APP_ENV",
      "NODE_ENV",
      "JNBK_REPOSITORY_SHA",
      "JNBK_REPOSITORY_BRANCH",
      "JNBK_P3_4_PROOF_RUN_ID",
      "JNBK_P3_4_E_MONGODB_URI",
      "JNBK_P3_4_E_MONGODB_DB_NAME",
      "JNBK_P3_4_E_TARGET_CLASSIFICATION",
      "JNBK_P3_4_E_OWNER_CONFIRM_SSH",
      "JNBK_P3_4_E_OWNER_CONFIRM_DOCKER",
      "JNBK_P3_4_E_OWNER_CONFIRM_MONGO",
      "JNBK_P3_4_E_OWNER_CONFIRM_INDEX",
      "JNBK_P3_4_E_OWNER_CONFIRM_R2",
      "JNBK_P3_4_E_OWNER_CONFIRM_CLEANUP",
      "JNBK_P3_4_E_R2_RECOVERY_FILE_PATH",
      "JNBK_P3_4_E_DURABLE_RECEIPT_DIRECTORY_PATH"
    ) + $runtimeFalseFlags + $r2InputNames
    processPhases = @(
      [ordered]@{
        phase = "claim"
        freshOsProcess = $true
        r2Config = "ABSENT"
      },
      [ordered]@{
        phase = "resume"
        freshOsProcess = $true
        r2Config = "EXACT_SIX_SOURCE_ONLY_VALUES"
        recoveryWitness = "OWNER_ONLY_ARMED_THEN_FSYNCED_KEY_JOURNAL"
      },
      [ordered]@{
        phase = "recovery-cleanup"
        freshOsProcess = $true
        mongoConfig = "ABSENT"
        r2CreateAndList = "FORBIDDEN"
      }
    )
    envLocalLoaded = $false
    atlasTarget = $false
    productionDatabaseTarget = $false
    productionEnvironmentInherited = $false
    mongodbSrvAllowed = $false
    externalMongoHostAllowed = $false
    finiteResourceManifest = "PASS"
    finiteCleanupManifest = "PASS"
    exactR2ObjectCount = 1
    wildcardCleanup = $false
    defaultMongoUri = $null
    deliveryFences = [ordered]@{
      PUBLIC_OBJECT_DELIVERY = "NO"
      PUBLIC_BINDING = "NO"
      PUBLICATION_READY = "NO"
      PUBLIC_SERVICE_LISTING_MUTATION = "NO"
      DISPLAY_REFERENCE = $null
    }
  }
  $plan | ConvertTo-Json -Depth 12
  exit 0
}

if ($Target -eq "Auto") {
  Write-Refusal "P34_E_EXPLICIT_TARGET_REQUIRED" $runId $null
}

if ($DockerOwnerConfirm -ne $ownerTokens.docker) {
  Write-Refusal "DOCKER_LIFECYCLE_OWNER_CONFIRM_REQUIRED" $runId $null
}
if ($MongoOwnerConfirm -ne $ownerTokens.mongo) {
  Write-Refusal "PHYSICAL_WAVE_REQUIRES_OWNER_CONFIRM" $runId $null
}
if ($IndexOwnerConfirm -ne $ownerTokens.index) {
  Write-Refusal "INDEX_APPLY_OWNER_CONFIRM_REQUIRED" $runId $null
}
if ($R2OwnerConfirm -ne $ownerTokens.r2) {
  Write-Refusal "LIVE_R2_ISOLATED_PROOF_OWNER_CONFIRM_REQUIRED" $runId $null
}
if ($CleanupOwnerConfirm -ne $ownerTokens.cleanup) {
  Write-Refusal "PROOF_DATA_CLEANUP_OWNER_CONFIRM_REQUIRED" $runId $null
}

$r2Environment = @{}
try {
  foreach ($name in $r2InputNames) {
    $r2Environment[$name] = Get-RequiredProcessEnvironment $name
  }
  if (
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID"] -notmatch "^[a-z0-9]{16,64}$" -or
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_JURISDICTION"] -notin @("default", "eu", "fedramp", "us") -or
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_BUCKET"] -ne "jnbk-uploads-private" -or
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID"].Length -gt 128 -or
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY"].Length -gt 128 -or
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION"] -ne $r2ResourceClassification
  ) {
    throw "P34_E_R2_CONFIG_INVALID"
  }
} catch {
  Write-Refusal "P34_E_R2_CONFIG_INVALID_OR_MISSING" $runId $null
}

$targetClassification = $null
$localDockerReady = $false
if ($Target -in @("Auto", "Local")) {
  $localDockerReady = Test-LocalDockerTarget
}
if ($Target -eq "HomelabHost") {
  if ($SshOwnerConfirm -ne $ownerTokens.ssh) {
    Write-Refusal "HOMELAB_SSH_OWNER_CONFIRM_REQUIRED" $runId $null
  }
  if ($DockerOwnerConfirm -ne $ownerTokens.docker) {
    Write-Refusal "DOCKER_LIFECYCLE_OWNER_CONFIRM_REQUIRED" $runId $null
  }
  if (-not (Test-HomelabHostTarget)) {
    Write-Refusal "P34_E_HOMELAB_HOST_TARGET_NOT_ISOLATED" $runId $null
  }
  $script:homelabHostExecution = $true
  $targetClassification = "HOMELAB_EPHEMERAL_DOCKER"
} elseif ($localDockerReady) {
  $targetClassification = "LOCAL_WINDOWS_DOCKER_LOOPBACK"
} elseif ($Target -eq "Local") {
  Write-Refusal "P34_E_LOCAL_DOCKER_TARGET_NOT_ISOLATED" $runId $null
} else {
  if ($SshOwnerConfirm -ne $ownerTokens.ssh) {
    Write-Refusal "HOMELAB_SSH_OWNER_CONFIRM_REQUIRED" $runId $null
  }
  if ($null -eq (Get-Command ssh -ErrorAction SilentlyContinue)) {
    Write-Refusal "P34_E_HOMELAB_SSH_UNAVAILABLE" $runId $null
  }
  try {
    [void](Start-P34ERemoteCarrier)
  } catch {
    Write-Refusal "P34_E_REMOTE_CARRIER_START_FAILED" $runId $null
  }
  $remoteTargetResult = Invoke-RemoteRead 'test "$(uname -s)" = Linux && machine="$(uname -m)" && { test "$machine" = x86_64 || test "$machine" = aarch64; } && sudo -n docker version --format ''{{.Server.Os}}|{{.Server.Arch}}'''
  if (
    $remoteTargetResult.TransportState -ne "REMOTE_COMPLETED" -or
    $remoteTargetResult.ExitCode -ne 0 -or
    @($remoteTargetResult.Output).Count -ne 1 -or
    ([string]$remoteTargetResult.Output[0]).Trim() -notmatch "^linux\|(?:amd64|arm64)$"
  ) {
    Write-Refusal "P34_E_HOMELAB_TARGET_NOT_ISOLATED" $runId $null
  }
  $targetClassification = "HOMELAB_EPHEMERAL_DOCKER"
}

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
$cliPath = Join-Path $repoRoot "scripts\service-media-p3-4-physical-proof-cli.cjs"
if (-not (Test-Path -LiteralPath $cliPath -PathType Leaf)) {
  Write-Refusal "P34_E_PROOF_CLI_MISSING" $runId $targetClassification
}
$repositorySha = $null
$repositoryBranch = $null
if ($script:homelabHostExecution) {
  $repositoryShaCandidate = [Environment]::GetEnvironmentVariable(
    "JNBK_REPOSITORY_SHA",
    [EnvironmentVariableTarget]::Process
  )
  $repositoryBranchCandidate = [Environment]::GetEnvironmentVariable(
    "JNBK_REPOSITORY_BRANCH",
    [EnvironmentVariableTarget]::Process
  )
  if (
    [string]::IsNullOrWhiteSpace($repositoryShaCandidate) -or
    $repositoryShaCandidate -notmatch "^[0-9a-f]{40}$" -or
    [string]::IsNullOrWhiteSpace($repositoryBranchCandidate) -or
    $repositoryBranchCandidate -notmatch "^(?![-/.])(?!.*\.\.)(?!.*//)[A-Za-z0-9._/-]{1,128}$"
  ) {
    Write-Refusal "P34_E_REPOSITORY_IDENTITY_INVALID" $runId $targetClassification
  }
  $repositorySha = $repositoryShaCandidate.Trim()
  $repositoryBranch = $repositoryBranchCandidate.Trim()
} else {
  $repositoryShaResult = Invoke-NativeResult "git" @(
    "-C", $repoRoot, "rev-parse", "HEAD"
  )
  $repositoryBranchResult = Invoke-NativeResult "git" @(
    "-C", $repoRoot, "branch", "--show-current"
  )
  if (
    $repositoryShaResult.ExitCode -ne 0 -or
    @($repositoryShaResult.Output).Count -ne 1 -or
    ([string]$repositoryShaResult.Output[0]).Trim() -notmatch "^[0-9a-f]{40}$" -or
    $repositoryBranchResult.ExitCode -ne 0 -or
    @($repositoryBranchResult.Output).Count -ne 1 -or
    ([string]$repositoryBranchResult.Output[0]).Trim() -notmatch "^(?![-/.])(?!.*\.\.)(?!.*//)[A-Za-z0-9._/-]{1,128}$"
  ) {
    Write-Refusal "P34_E_REPOSITORY_IDENTITY_INVALID" $runId $targetClassification
  }
  $repositorySha = ([string]$repositoryShaResult.Output[0]).Trim()
  $repositoryBranch = ([string]$repositoryBranchResult.Output[0]).Trim()
}

$localTempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$localTempDirectory = [IO.Path]::GetFullPath(
  (Join-Path $localTempRoot $resourceNames.temp)
)
$localRecoveryDirectoryName = "jnbk-p3-4-r2-recovery-$runId"
$localRecoveryDirectory = [IO.Path]::GetFullPath(
  (Join-Path $localTempRoot $localRecoveryDirectoryName)
)
$localRecoveryFile = [IO.Path]::GetFullPath(
  (Join-Path $localRecoveryDirectory "e05-exact-key-recovery.json")
)
$localDurableReceiptDirectoryName = "$durableReceiptDirectoryPrefix$runId"
$localDurableReceiptDirectory = [IO.Path]::GetFullPath(
  (Join-Path $localTempRoot $localDurableReceiptDirectoryName)
)
$localTempRootWithSeparator = $localTempRoot.TrimEnd(
  [IO.Path]::DirectorySeparatorChar,
  [IO.Path]::AltDirectorySeparatorChar
) + [IO.Path]::DirectorySeparatorChar
if (
  -not $localTempDirectory.StartsWith(
    $localTempRootWithSeparator,
    [StringComparison]::OrdinalIgnoreCase
  ) -or
  -not $localRecoveryDirectory.StartsWith(
    $localTempRootWithSeparator,
    [StringComparison]::OrdinalIgnoreCase
  ) -or
  -not $localDurableReceiptDirectory.StartsWith(
    $localTempRootWithSeparator,
    [StringComparison]::OrdinalIgnoreCase
  ) -or
  [IO.Path]::GetFileName($localDurableReceiptDirectory) -ne
    $localDurableReceiptDirectoryName -or
  [IO.Path]::GetFileName($localRecoveryDirectory) -ne
    $localRecoveryDirectoryName -or
  [IO.Path]::GetFileName($localRecoveryFile) -ne
    "e05-exact-key-recovery.json"
) {
  Write-Refusal "P34_E_TEMP_PATH_REFUSED" $runId $targetClassification
}
$remoteTempDirectory = "/tmp/$($resourceNames.temp)"

try {
  if (
    (Test-Path -LiteralPath $localRecoveryDirectory) -or
    (Test-Path -LiteralPath $localRecoveryFile) -or
    (Test-Path -LiteralPath $localDurableReceiptDirectory)
  ) {
    throw "P34_E_R2_RECOVERY_PATH_ALREADY_EXISTS"
  }
  if ($targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK") {
    Assert-LocalResourcesAbsent $resourceNames $localTempDirectory
    $imageResult = Invoke-LocalDocker @(
      "image", "inspect", "--format", "{{.Id}}", $mongoImage
    )
    if (
      $imageResult.ExitCode -ne 0 -or
      @($imageResult.Output).Count -ne 1 -or
      ([string]$imageResult.Output[0]).Trim() -notmatch "^sha256:[0-9a-f]{64}$"
    ) {
      throw "P34_E_PINNED_MONGO_IMAGE_NOT_CACHED"
    }
    $initialAppState = Get-LocalProtectedContainerState "jnbk-app"
    $initialNginxState = Get-LocalProtectedContainerState "jnbk-nginx"
  } elseif ($script:homelabHostExecution) {
    Assert-HomelabHostResourcesAbsent $resourceNames $remoteTempDirectory
    $imageResult = Invoke-HomelabHostShell `
      "sudo -n docker image inspect --format '{{.Id}}' -- '$mongoImage'" `
      $null `
      60000
    if (
      $imageResult.TransportState -ne "REMOTE_COMPLETED" -or
      $imageResult.ExitCode -ne 0 -or
      @($imageResult.Output).Count -ne 1 -or
      ([string]$imageResult.Output[0]).Trim() -notmatch "^sha256:[0-9a-f]{64}$"
    ) {
      throw "P34_E_PINNED_MONGO_IMAGE_NOT_CACHED"
    }
    $initialAppState = Get-RemoteProtectedContainerState "jnbk-app"
    $initialNginxState = Get-RemoteProtectedContainerState "jnbk-nginx"
  } else {
    Assert-RemoteResourcesAbsent $resourceNames $remoteTempDirectory
    $imageResult = Invoke-RemoteRead "sudo -n docker image inspect --format '{{.Id}}' -- '$mongoImage'"
    if (
      $imageResult.ExitCode -ne 0 -or
      @($imageResult.Output).Count -ne 1 -or
      ([string]$imageResult.Output[0]).Trim() -notmatch "^sha256:[0-9a-f]{64}$"
    ) {
      throw "P34_E_PINNED_MONGO_IMAGE_NOT_CACHED"
    }
    $initialAppState = Get-RemoteProtectedContainerState "jnbk-app"
    $initialNginxState = Get-RemoteProtectedContainerState "jnbk-nginx"
  }
} catch {
  $candidateFailure = Resolve-P34EFailureCode $_
  if ($null -eq $candidateFailure -and [string]$_.Exception.Message -match "(P34_E_[A-Z0-9_]+)") {
    $candidateFailure = $Matches[1]
  }
  if ($null -ne $candidateFailure) {
    Write-Refusal $candidateFailure $runId $targetClassification
  } else {
    Write-Refusal "P34_E_PREMUTATION_ISOLATION_FAILED" $runId $targetClassification
  }
}

$databasePassword = New-SafeToken 48
$keyBytes = New-CryptoRandomBytes 96
$keyBase64 = [Convert]::ToBase64String($keyBytes)
$portBytes = New-CryptoRandomBytes 40
$localPort = New-LoopbackPort
$remotePort = $null
$remoteMongoHost = "127.0.0.1"
$remoteMongoPort = $null
$mongoScheme = "mongodb:"
$containerAdminUri = $mongoScheme + "//${databaseUser}:${databasePassword}@127.0.0.1:27017/admin?authSource=admin&directConnection=true"
$pingScript = "const admin = connect('$containerAdminUri'); if (admin.adminCommand({ ping: 1 }).ok !== 1) quit(1);"
$initiateScript = "const admin = connect('$containerAdminUri'); try { const status = admin.adminCommand({ replSetGetStatus: 1 }); if (status.ok === 1) quit(0); if (status.code !== 94) quit(1); } catch (error) { if (error.code !== 94) quit(1); } const result = admin.adminCommand({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.2:27017' }] } }); if (result.ok !== 1) quit(1);"
$primaryScript = "const admin = connect('$containerAdminUri'); if (admin.adminCommand({ hello: 1 }).isWritablePrimary !== true) quit(1);"
$dropScript = "const target = connect('$containerAdminUri').getSiblingDB('$($resourceNames.database)'); const result = target.dropDatabase(); if (result.ok !== 1) quit(1); const admin = connect('$containerAdminUri'); const names = admin.adminCommand({ listDatabases: 1, nameOnly: true }).databases.map((entry) => entry.name); if (names.includes('$($resourceNames.database)')) quit(2);"
$scriptPayloads = [ordered]@{
  "ping.js" = $pingScript
  "initiate.js" = $initiateScript
  "primary.js" = $primaryScript
  "drop.js" = $dropScript
}
$tunnel = $null
$proofPayload = $null
$runFailureCode = $null
$cleanupFailures = [System.Collections.Generic.List[string]]::new()
$resourceMutationAttempted = $false
$childCleanupConfirmed = $false
$recoveryWitnessCreationAttempted = $false
$recoveryWitnessCreated = $false
$recoveryCleanupConfirmed = $false
$recoveryAuthorityNonce = $null
$recoveryPayload = $null
$durableReceiptCreationAttempted = $false
$durableReceiptCreationState = [ordered]@{
  directoryCreatedByRun = $false
}
$durableReceiptCreated = $false

try {
  $durableReceiptCreationAttempted = $true
  New-P34EDurableReceipt `
    $localDurableReceiptDirectory `
    $runId `
    $repositorySha `
    $repositoryBranch `
    $targetClassification `
    $durableReceiptCreationState
  $durableReceiptCreated = $true
  if ($targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK") {
    $resourceMutationAttempted = $true
    [void][IO.Directory]::CreateDirectory($localTempDirectory)
    $utf8 = [Text.UTF8Encoding]::new($false)
    [IO.File]::WriteAllText((Join-Path $localTempDirectory "ownership"), $runId, $utf8)
    [IO.File]::WriteAllText((Join-Path $localTempDirectory "keyfile"), $keyBase64, $utf8)
    [IO.File]::WriteAllText((Join-Path $localTempDirectory "root-password"), $databasePassword, $utf8)
    foreach ($scriptEntry in $scriptPayloads.GetEnumerator()) {
      [IO.File]::WriteAllText(
        (Join-Path $localTempDirectory $scriptEntry.Key),
        [string]$scriptEntry.Value,
        $utf8
      )
    }
    $networkCreate = Invoke-LocalDocker @(
      "network", "create", "--driver", "bridge", "--internal",
      "--label", "com.jnbk.disposable=service-media-p3-4-e",
      "--label", "com.jnbk.run-id=$runId",
      $resourceNames.network
    )
    if ($networkCreate.ExitCode -ne 0) {
      throw "P34_E_MONGO_NETWORK_CREATE_FAILED"
    }
    $volumeCreate = Invoke-LocalDocker @(
      "volume", "create",
      "--label", "com.jnbk.disposable=service-media-p3-4-e",
      "--label", "com.jnbk.run-id=$runId",
      $resourceNames.volume
    )
    if ($volumeCreate.ExitCode -ne 0) {
      throw "P34_E_MONGO_VOLUME_CREATE_FAILED"
    }
    if (
      -not (Assert-LocalOwnedResource "network" $resourceNames.network $runId) -or
      -not (Assert-LocalOwnedResource "volume" $resourceNames.volume $runId)
    ) {
      throw "P34_E_RUN_RESOURCE_CREATION_UNPROVABLE"
    }
    $networkIsolation = Invoke-LocalDocker @(
      "network", "inspect", "--format", "{{.Internal}}", $resourceNames.network
    )
    if (
      $networkIsolation.ExitCode -ne 0 -or
      @($networkIsolation.Output).Count -ne 1 -or
      ([string]$networkIsolation.Output[0]).Trim() -ne "true"
    ) {
      throw "P34_E_MONGO_NETWORK_NOT_INTERNAL"
    }

    $mountRoot = $localTempDirectory.Replace("\", "/")
    $runResult = Invoke-LocalDocker @(
      "run", "--pull", "never", "-d",
      "--name", $resourceNames.container,
      "--network", $resourceNames.network,
      "--label", "com.jnbk.disposable=service-media-p3-4-e",
      "--label", "com.jnbk.run-id=$runId",
      "--restart", "no",
      "--memory", "768m",
      "--cpus", "1.0",
      "--pids-limit", "256",
      "--security-opt", "no-new-privileges",
      "--publish", "127.0.0.1:${localPort}:27017",
      "--env", "MONGO_INITDB_ROOT_USERNAME=$databaseUser",
      "--env", "MONGO_INITDB_ROOT_PASSWORD_FILE=/run/jnbk-root-password",
      "--mount", "type=volume,source=$($resourceNames.volume),target=/data/db",
      "--mount", "type=bind,source=$mountRoot/keyfile,target=/run/jnbk-key-source,readonly",
      "--mount", "type=bind,source=$mountRoot/root-password,target=/run/jnbk-root-password,readonly",
      "--mount", "type=bind,source=$mountRoot/ping.js,target=/run/jnbk-ping.js,readonly",
      "--mount", "type=bind,source=$mountRoot/initiate.js,target=/run/jnbk-initiate.js,readonly",
      "--mount", "type=bind,source=$mountRoot/primary.js,target=/run/jnbk-primary.js,readonly",
      "--mount", "type=bind,source=$mountRoot/drop.js,target=/run/jnbk-drop.js,readonly",
      "--entrypoint", "/bin/bash",
      $mongoImage,
      "-c",
      "cp /run/jnbk-key-source /tmp/jnbk-keyfile && cp /run/jnbk-root-password /tmp/jnbk-root-password && chown 999:999 /tmp/jnbk-keyfile /tmp/jnbk-root-password && chmod 400 /tmp/jnbk-keyfile /tmp/jnbk-root-password && exec /usr/local/bin/docker-entrypoint.sh mongod --replSet rs0 --bind_ip_all --auth --keyFile /tmp/jnbk-keyfile"
    )
    if ($runResult.ExitCode -ne 0) {
      throw "P34_E_MONGO_CONTAINER_START_FAILED"
    }
    if (-not (Assert-LocalOwnedResource "container" $resourceNames.container $runId)) {
      throw "P34_E_MONGO_CONTAINER_OWNERSHIP_UNPROVABLE"
    }
  } else {
    $encodedScripts = @{}
    foreach ($scriptEntry in $scriptPayloads.GetEnumerator()) {
      $encodedScripts[$scriptEntry.Key] = [Convert]::ToBase64String(
        [Text.Encoding]::UTF8.GetBytes([string]$scriptEntry.Value)
      )
    }
    $remoteProvisionDigests = [ordered]@{
      "ownership" = Get-P34EUtf8Sha256 $runId
      "ping.js" = Get-P34EUtf8Sha256 $pingScript
      "initiate.js" = Get-P34EUtf8Sha256 $initiateScript
      "primary.js" = Get-P34EUtf8Sha256 $primaryScript
      "drop.js" = Get-P34EUtf8Sha256 $dropScript
    }
    $provisionCommand = "test ! -e '$remoteTempDirectory' && ! sudo -n docker container inspect -- '$($resourceNames.container)' >/dev/null 2>&1 && ! sudo -n docker network inspect -- '$($resourceNames.network)' >/dev/null 2>&1 && ! sudo -n docker volume inspect -- '$($resourceNames.volume)' >/dev/null 2>&1 && IFS= read -r owner_material && IFS= read -r key_material && IFS= read -r password_material && IFS= read -r ping_material && IFS= read -r initiate_material && IFS= read -r primary_material && IFS= read -r drop_material && sudo -n mkdir -- '$remoteTempDirectory' && sudo -n chmod 700 -- '$remoteTempDirectory' && printf '%s' " + '"$owner_material"' + " | tr -d '\r' | sudo -n tee -- '$remoteTempDirectory/ownership' >/dev/null && printf '%s' " + '"$key_material"' + " | tr -d '\r' | sudo -n tee -- '$remoteTempDirectory/keyfile' >/dev/null && printf '%s' " + '"$password_material"' + " | tr -d '\r' | sudo -n tee -- '$remoteTempDirectory/root-password' >/dev/null && printf '%s' " + '"$ping_material"' + " | tr -d '\r' | base64 -d | sudo -n tee -- '$remoteTempDirectory/ping.js' >/dev/null && printf '%s' " + '"$initiate_material"' + " | tr -d '\r' | base64 -d | sudo -n tee -- '$remoteTempDirectory/initiate.js' >/dev/null && printf '%s' " + '"$primary_material"' + " | tr -d '\r' | base64 -d | sudo -n tee -- '$remoteTempDirectory/primary.js' >/dev/null && printf '%s' " + '"$drop_material"' + " | tr -d '\r' | base64 -d | sudo -n tee -- '$remoteTempDirectory/drop.js' >/dev/null && test `"`$(sudo -n cat -- '$remoteTempDirectory/ownership')`" = `"`$owner_material`" && test `"`$(sudo -n cat -- '$remoteTempDirectory/keyfile')`" = `"`$key_material`" && test `"`$(sudo -n cat -- '$remoteTempDirectory/root-password')`" = `"`$password_material`" && test `"`$(sudo -n base64 -w 0 -- '$remoteTempDirectory/ping.js')`" = `"`$ping_material`" && test `"`$(sudo -n base64 -w 0 -- '$remoteTempDirectory/initiate.js')`" = `"`$initiate_material`" && test `"`$(sudo -n base64 -w 0 -- '$remoteTempDirectory/primary.js')`" = `"`$primary_material`" && test `"`$(sudo -n base64 -w 0 -- '$remoteTempDirectory/drop.js')`" = `"`$drop_material`" && unset owner_material key_material password_material ping_material initiate_material primary_material drop_material && sudo -n chmod 400 -- '$remoteTempDirectory/ownership' '$remoteTempDirectory/keyfile' '$remoteTempDirectory/root-password' '$remoteTempDirectory/ping.js' '$remoteTempDirectory/initiate.js' '$remoteTempDirectory/primary.js' '$remoteTempDirectory/drop.js' && sudo -n docker network create --driver bridge --internal --label 'com.jnbk.disposable=service-media-p3-4-e' --label 'com.jnbk.run-id=$runId' -- '$($resourceNames.network)' >/dev/null && sudo -n docker volume create --label 'com.jnbk.disposable=service-media-p3-4-e' --label 'com.jnbk.run-id=$runId' -- '$($resourceNames.volume)' >/dev/null && network_owner=`$(sudo -n docker network inspect --format '{{.Internal}}|{{index .Labels `"com.jnbk.disposable`"}}|{{index .Labels `"com.jnbk.run-id`"}}' -- '$($resourceNames.network)') && test `"`$network_owner`" = 'true|service-media-p3-4-e|$runId' && volume_owner=`$(sudo -n docker volume inspect --format '{{index .Labels `"com.jnbk.disposable`"}}|{{index .Labels `"com.jnbk.run-id`"}}' -- '$($resourceNames.volume)') && test `"`$volume_owner`" = 'service-media-p3-4-e|$runId'"
    $provisionInput = "$runId`n$keyBase64`n$databasePassword`n$($encodedScripts['ping.js'])`n$($encodedScripts['initiate.js'])`n$($encodedScripts['primary.js'])`n$($encodedScripts['drop.js'])`n"
    $resourceMutationAttempted = $true
    $script:p34EWrapperStage = "REMOTE_PROVISION"
    $provisionResult = Invoke-P34ERemoteMutation `
      $provisionCommand `
      $provisionInput `
      120000
    if ($provisionResult.TransportState -eq "AMBIGUOUS") {
      throw "P34_E_REMOTE_PROVISION_AMBIGUOUS"
    }
    if ($provisionResult.TransportState -ne "REMOTE_COMPLETED") {
      throw "P34_E_REMOTE_PROVISION_TRANSPORT_FAILED"
    }
    if ($provisionResult.ExitCode -ne 0) {
      throw "P34_E_REMOTE_PROVISION_FAILED"
    }
    Assert-P34ERemoteProvisionedState `
      $resourceNames `
      $remoteTempDirectory `
      $runId `
      $remoteProvisionDigests

    $remoteStartCommand =
      "sudo -n docker run --pull never -d --name '$($resourceNames.container)' " +
      "--network '$($resourceNames.network)' " +
      "--label 'com.jnbk.disposable=service-media-p3-4-e' --label 'com.jnbk.run-id=$runId' " +
      "--restart no --memory 768m --cpus 1.0 --pids-limit 256 --security-opt no-new-privileges " +
      "-e MONGO_INITDB_ROOT_USERNAME='$databaseUser' " +
      "-e MONGO_INITDB_ROOT_PASSWORD_FILE=/tmp/jnbk-root-password " +
      "-v '$($resourceNames.volume):/data/db' " +
      "-v '$remoteTempDirectory/keyfile:/run/jnbk-key-source:ro' " +
      "-v '$remoteTempDirectory/root-password:/run/jnbk-root-password:ro' " +
      "-v '$remoteTempDirectory/ping.js:/run/jnbk-ping.js:ro' " +
      "-v '$remoteTempDirectory/initiate.js:/run/jnbk-initiate.js:ro' " +
      "-v '$remoteTempDirectory/primary.js:/run/jnbk-primary.js:ro' " +
      "-v '$remoteTempDirectory/drop.js:/run/jnbk-drop.js:ro' " +
      "--entrypoint /bin/bash '$mongoImage' -c " +
      "'cp /run/jnbk-key-source /tmp/jnbk-keyfile && cp /run/jnbk-root-password /tmp/jnbk-root-password && " +
      "chown 999:999 /tmp/jnbk-keyfile /tmp/jnbk-root-password && chmod 400 /tmp/jnbk-keyfile /tmp/jnbk-root-password && " +
      "exec /usr/local/bin/docker-entrypoint.sh mongod --replSet rs0 --bind_ip_all --auth --keyFile /tmp/jnbk-keyfile' " +
      ">/dev/null || exit 76"
    $startResult = Invoke-P34ERemoteMutation $remoteStartCommand $null 120000
    if ($startResult.TransportState -eq "AMBIGUOUS") {
      throw "P34_E_MONGO_CONTAINER_START_AMBIGUOUS"
    }
    if ($startResult.TransportState -ne "REMOTE_COMPLETED") {
      throw "P34_E_MONGO_CONTAINER_START_TRANSPORT_FAILED"
    }
    if ($startResult.ExitCode -ne 0) {
      throw "P34_E_MONGO_CONTAINER_START_FAILED"
    }
    $containerOwnership = Invoke-RemoteRead "sudo -n docker container inspect --format '{{index .Config.Labels `"com.jnbk.disposable`"}}|{{index .Config.Labels `"com.jnbk.run-id`"}}' -- '$($resourceNames.container)'"
    if (
      $containerOwnership.ExitCode -ne 0 -or
      @($containerOwnership.Output).Count -ne 1 -or
      ([string]$containerOwnership.Output[0]).Trim() -ne
        "service-media-p3-4-e|$runId"
    ) {
      throw "P34_E_MONGO_CONTAINER_OWNERSHIP_UNPROVABLE"
    }
  }

  $expectedPublishedPort = if (
    $targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK"
  ) {
    "127.0.0.1:$localPort"
  } else {
    "127.0.0.1:$remotePort"
  }
  if ($script:homelabHostExecution -or $targetClassification -eq "HOMELAB_EPHEMERAL_DOCKER") {
    $script:p34EWrapperStage = "MONGO_INTERNAL_ENDPOINT"
    $endpointCommand =
      "network_ip=`$(sudo -n docker inspect --format '{{(index .NetworkSettings.Networks `"$($resourceNames.network)`").IPAddress}}' -- '$($resourceNames.container)') && " +
      "if test -z `"`$network_ip`" -o `"`$network_ip`" = '<no value>'; then exit 81; fi; " +
      "case `"`$network_ip`" in 172.*) printf '%s' `"`$network_ip`" ;; *) exit 82 ;; esac"
    $endpointDeadline = [Diagnostics.Stopwatch]::StartNew()
    $endpointResult = $null
    while ((Get-P34ERemainingMilliseconds $endpointDeadline 20000) -gt 0) {
      $candidateEndpointResult = Invoke-RemoteRead `
        $endpointCommand `
        1 `
        5000
      if (
        $candidateEndpointResult.TransportState -eq "REMOTE_COMPLETED" -and
        $candidateEndpointResult.ExitCode -eq 0 -and
        @($candidateEndpointResult.Output).Count -eq 1 -and
        ([string]$candidateEndpointResult.Output[0]).Trim() -match
          '^172\.(?:1[6-9]|2[0-9]|3[01])\.\d{1,3}\.\d{1,3}$'
      ) {
        $endpointResult = $candidateEndpointResult
        break
      }
      Start-Sleep -Milliseconds 750
    }
    if ($null -eq $endpointResult) {
      $endpointResult = Invoke-RemoteRead $endpointCommand
    }
    if (
      $endpointResult.TransportState -ne "REMOTE_COMPLETED" -or
      $endpointResult.ExitCode -ne 0 -or
      @($endpointResult.Output).Count -ne 1 -or
      ([string]$endpointResult.Output[0]).Trim() -notmatch
        '^172\.(?:1[6-9]|2[0-9]|3[01])\.\d{1,3}\.\d{1,3}$'
    ) {
      throw "P34_E_MONGO_LOOPBACK_BINDING_UNPROVEN"
    }
    $remoteMongoHost = ([string]$endpointResult.Output[0]).Trim()
    $remoteMongoPort = 27017
    $publishedPortResult = New-P34ERemoteFrameResult `
      "REMOTE_COMPLETED" `
      0 `
      @("${remoteMongoHost}:${remoteMongoPort}") `
      1
  } elseif ($targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK") {
    $publishedPortResult = Invoke-LocalDocker @(
      "container", "port", $resourceNames.container, "27017/tcp"
    )
  }
  if (
    $publishedPortResult.TransportState -ne "REMOTE_COMPLETED" -and
    $targetClassification -ne "LOCAL_WINDOWS_DOCKER_LOOPBACK"
  ) {
    throw "P34_E_MONGO_LOOPBACK_BINDING_UNPROVEN"
  }
  if ($targetClassification -eq "HOMELAB_EPHEMERAL_DOCKER") {
    if (
      $publishedPortResult.ExitCode -ne 0 -or
      @($publishedPortResult.Output).Count -ne 1 -or
      ([string]$publishedPortResult.Output[0]).Trim() -ne
        "${remoteMongoHost}:${remoteMongoPort}"
    ) {
      throw "P34_E_MONGO_LOOPBACK_BINDING_UNPROVEN"
    }
  } elseif (
    $publishedPortResult.ExitCode -ne 0 -or
    @($publishedPortResult.Output).Count -ne 1 -or
    ([string]$publishedPortResult.Output[0]).Trim() -ne $expectedPublishedPort
  ) {
    throw "P34_E_MONGO_LOOPBACK_BINDING_UNPROVEN"
  }

  $startupDeadline = [Diagnostics.Stopwatch]::StartNew()
  $mongoReady = $false
  while ((Get-P34ERemainingMilliseconds $startupDeadline 60000) -gt 0) {
    if ($targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK") {
      $stateResult = Invoke-LocalDocker @("container", "inspect", "--format", "{{.State.Status}}", $resourceNames.container)
      $state = if (@($stateResult.Output).Count -eq 1) {
        ([string]$stateResult.Output[0]).Trim()
      } else {
        "unknown"
      }
      if (
        $stateResult.ExitCode -ne 0 -or
        $state -in @("exited", "dead", "unknown")
      ) {
        throw "P34_E_MONGO_STARTUP_FAILED"
      }
      $pingResult = Invoke-LocalDocker @("exec", "--user", "0:0", $resourceNames.container, "mongosh", "--quiet", "--nodb", "--file", "/run/jnbk-ping.js")
      if ($pingResult.ExitCode -eq 0) {
        $mongoReady = $true
        break
      }
    } else {
      if (
        -not $script:homelabHostExecution -and
        -not (Test-P34ERemoteCarrierAlive)
      ) {
        throw "P34_E_REMOTE_CARRIER_LOST"
      }
      $startupCommand = "state=`$(sudo -n docker container inspect --format '{{.State.Status}}' -- '$($resourceNames.container)') || exit 70; case `"`$state`" in running) ;; exited|dead) exit 71 ;; *) exit 72 ;; esac; sudo -n docker exec --user 0:0 '$($resourceNames.container)' mongosh --quiet --nodb --file /run/jnbk-ping.js >/dev/null 2>&1"
      $startupRemaining = Get-P34ERemainingMilliseconds `
        $startupDeadline `
        60000
      $startupResult = Invoke-RemoteRead `
        $startupCommand `
        1 `
        ([Math]::Min(5000, $startupRemaining))
      if (
        $startupResult.TransportState -eq "REMOTE_COMPLETED" -and
        $startupResult.ExitCode -in @(70, 71)
      ) {
        throw "P34_E_MONGO_STARTUP_FAILED"
      }
      if (
        $startupResult.TransportState -eq "REMOTE_COMPLETED" -and
        $startupResult.ExitCode -eq 0
      ) {
        $mongoReady = $true
        break
      }
    }
    $startupRemaining = Get-P34ERemainingMilliseconds $startupDeadline 60000
    if ($startupRemaining -gt 0) {
      Start-Sleep -Milliseconds ([Math]::Min(1000, $startupRemaining))
    }
  }
  $startupDeadline.Stop()
  if (-not $mongoReady) {
    throw "P34_E_MONGO_STARTUP_TIMEOUT"
  }

  if ($script:homelabHostExecution) {
    $homelabMemberHost = "${remoteMongoHost}:27017"
    $homelabInitiateScript =
      "const admin = connect('$containerAdminUri'); " +
      "try { const status = admin.adminCommand({ replSetGetStatus: 1 }); " +
      "if (status.ok === 1) quit(0); if (status.code !== 94) quit(1); " +
      "} catch (error) { if (error.code !== 94) quit(1); } " +
      "const result = admin.adminCommand({ replSetInitiate: { _id: 'rs0', " +
      "members: [{ _id: 0, host: '$homelabMemberHost' }] } }); " +
      "if (result.ok !== 1) quit(1);"
    $homelabInitiateBase64 = [Convert]::ToBase64String(
      [Text.Encoding]::UTF8.GetBytes($homelabInitiateScript)
    )
    $rewriteInitiateCommand =
      "printf '%s' '$homelabInitiateBase64' | base64 -d | " +
      "sudo -n tee -- '$remoteTempDirectory/initiate.js' >/dev/null && " +
      "sudo -n chmod 400 -- '$remoteTempDirectory/initiate.js'"
    $rewriteInitiateResult = Invoke-P34ERemoteMutation `
      $rewriteInitiateCommand `
      $null `
      30000 `
      1
    if (
      $rewriteInitiateResult.TransportState -ne "REMOTE_COMPLETED" -or
      $rewriteInitiateResult.ExitCode -ne 0
    ) {
      throw "P34_E_MONGO_REPLICA_SET_INIT_FAILED"
    }
  }

  if ($targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK") {
    $passwordRemoval = Invoke-LocalDocker @("exec", "--user", "0:0", $resourceNames.container, "rm", "-f", "--", "/tmp/jnbk-root-password")
    if ($passwordRemoval.ExitCode -ne 0) {
      throw "P34_E_MONGO_PASSWORD_REMOVAL_FAILED"
    }
    $initResult = Invoke-LocalDocker @("exec", "--user", "0:0", $resourceNames.container, "mongosh", "--quiet", "--nodb", "--file", "/run/jnbk-initiate.js")
    if ($initResult.ExitCode -ne 0) {
      throw "P34_E_MONGO_REPLICA_SET_INIT_FAILED"
    }
  } else {
    $credentialInitCommand = "sudo -n docker exec --user 0:0 '$($resourceNames.container)' rm -f -- /tmp/jnbk-root-password && sudo -n docker exec --user 0:0 '$($resourceNames.container)' mongosh --quiet --nodb --file /run/jnbk-initiate.js >/dev/null 2>&1"
    $credentialInitResult = Invoke-P34ERemoteMutation `
      $credentialInitCommand `
      $null `
      30000 `
      1
    if (
      $credentialInitResult.TransportState -ne "REMOTE_COMPLETED" -or
      $credentialInitResult.ExitCode -ne 0
    ) {
      throw "P34_E_MONGO_REPLICA_SET_INIT_FAILED"
    }
  }

  $primaryReady = $false
  $primaryDeadline = [Diagnostics.Stopwatch]::StartNew()
  while ((Get-P34ERemainingMilliseconds $primaryDeadline 60000) -gt 0) {
    if ($targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK") {
      $primaryResult = Invoke-LocalDocker @("exec", "--user", "0:0", $resourceNames.container, "mongosh", "--quiet", "--nodb", "--file", "/run/jnbk-primary.js")
    } else {
      if (
        -not $script:homelabHostExecution -and
        -not (Test-P34ERemoteCarrierAlive)
      ) {
        throw "P34_E_REMOTE_CARRIER_LOST"
      }
      $primaryCommand = "state=`$(sudo -n docker container inspect --format '{{.State.Status}}' -- '$($resourceNames.container)') || exit 70; case `"`$state`" in running) ;; exited|dead) exit 71 ;; *) exit 72 ;; esac; sudo -n docker exec --user 0:0 '$($resourceNames.container)' mongosh --quiet --nodb --file /run/jnbk-primary.js >/dev/null 2>&1"
      $primaryRemaining = Get-P34ERemainingMilliseconds `
        $primaryDeadline `
        60000
      $primaryResult = Invoke-RemoteRead `
        $primaryCommand `
        1 `
        ([Math]::Min(5000, $primaryRemaining))
      if (
        $primaryResult.TransportState -eq "REMOTE_COMPLETED" -and
        $primaryResult.ExitCode -in @(70, 71)
      ) {
        throw "P34_E_MONGO_PRIMARY_STATE_FAILED"
      }
    }
    if (
      $primaryResult.ExitCode -eq 0 -and
      ($targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK" -or
        $primaryResult.TransportState -eq "REMOTE_COMPLETED")
    ) {
      $primaryReady = $true
      break
    }
    $primaryRemaining = Get-P34ERemainingMilliseconds $primaryDeadline 60000
    if ($primaryRemaining -gt 0) {
      Start-Sleep -Milliseconds ([Math]::Min(1000, $primaryRemaining))
    }
  }
  $primaryDeadline.Stop()
  if (-not $primaryReady) {
    throw "P34_E_MONGO_PRIMARY_TIMEOUT"
  }

  $script:p34EWrapperStage = "CHILD_ENVIRONMENT"
  if (
    $targetClassification -eq "HOMELAB_EPHEMERAL_DOCKER" -and
    -not $script:homelabHostExecution
  ) {
    if (
      $remoteMongoHost -notmatch '^172\.(?:1[6-9]|2[0-9]|3[01])\.\d{1,3}\.\d{1,3}$' -or
      $remoteMongoPort -ne 27017
    ) {
      throw "P34_E_MONGO_LOOPBACK_BINDING_UNPROVEN"
    }
    $tunnelArguments = @($script:remoteInnerTunnelArguments) + @(
      "-o", "ExitOnForwardFailure=yes",
      "-N",
      "-L", "127.0.0.1:${localPort}:${remoteMongoHost}:${remoteMongoPort}",
      "proof-host"
    )
    $tunnel = Start-LocalTunnel $tunnelArguments $localPort
  } elseif ($script:homelabHostExecution) {
    $localPort = [int]$remoteMongoPort
  }

  $childMongoHost = if ($script:homelabHostExecution) {
    $remoteMongoHost
  } else {
    "127.0.0.1"
  }
  $childMongoPort = if ($script:homelabHostExecution) {
    [int]$remoteMongoPort
  } else {
    [int]$localPort
  }
  $childMongoUri = $mongoScheme + "//${databaseUser}:${databasePassword}@${childMongoHost}:${childMongoPort}/$($resourceNames.database)?authSource=admin&replicaSet=rs0&directConnection=true"
  $childMongoHostPattern = if ($script:homelabHostExecution) {
    "172\.(?:1[6-9]|2[0-9]|3[01])\.\d{1,3}\.\d{1,3}"
  } else {
    "127\.0\.0\.1"
  }
  $childMongoUriPattern = "^" + [regex]::Escape($mongoScheme) + "//[A-Za-z0-9_]+:[A-Za-z0-9]+@${childMongoHostPattern}:[0-9]{4,5}/jnbk_p3_4_[0-9a-f]{32}\?authSource=admin&replicaSet=rs0&directConnection=true$"
  if ($childMongoUri -match "mongodb\+srv" -or $childMongoUri -notmatch $childMongoUriPattern) {
    throw "P34_E_MONGO_TARGET_INVALID"
  }

  $childInfo = [System.Diagnostics.ProcessStartInfo]::new()
  $childInfo.FileName = (Get-Command node -ErrorAction Stop).Source
  $childInfo.UseShellExecute = $false
  $childInfo.RedirectStandardOutput = $true
  $childInfo.RedirectStandardError = $true
  $childInfo.WorkingDirectory = $repoRoot
  $childInfo.EnvironmentVariables.Clear()
  Set-P34EChildProcessEnvironment $childInfo
  $childInfo.EnvironmentVariables["TEMP"] = $localTempRoot
  $childInfo.EnvironmentVariables["TMP"] = $localTempRoot
  $childInfo.EnvironmentVariables["NODE_ENV"] = "test"
  $childInfo.EnvironmentVariables["APP_ENV"] = "test"
  $childInfo.EnvironmentVariables["AWS_EC2_METADATA_DISABLED"] = "true"
  $childInfo.EnvironmentVariables["JNBK_REPOSITORY_SHA"] = $repositorySha
  $childInfo.EnvironmentVariables["JNBK_REPOSITORY_BRANCH"] = $repositoryBranch
  $childInfo.EnvironmentVariables["JNBK_P3_4_PROOF_RUN_ID"] = $runId
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_MONGODB_URI"] = $childMongoUri
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_MONGODB_DB_NAME"] = $resourceNames.database
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_TARGET_CLASSIFICATION"] = $targetClassification
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_DURABLE_RECEIPT_DIRECTORY_PATH"] =
    $localDurableReceiptDirectory
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_OWNER_CONFIRM_SSH"] = if (
    $targetClassification -eq "HOMELAB_EPHEMERAL_DOCKER"
  ) {
    $ownerTokens.ssh
  } else {
    ""
  }
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_OWNER_CONFIRM_DOCKER"] = $ownerTokens.docker
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_OWNER_CONFIRM_MONGO"] = $ownerTokens.mongo
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_OWNER_CONFIRM_INDEX"] = $ownerTokens.index
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_OWNER_CONFIRM_R2"] = $ownerTokens.r2
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_OWNER_CONFIRM_CLEANUP"] = $ownerTokens.cleanup
  foreach ($flagName in $runtimeFalseFlags) {
    $childInfo.EnvironmentVariables[$flagName] = "false"
  }

  if ($childInfo.EnvironmentVariables.ContainsKey("MONGODB_URI") -or $childInfo.EnvironmentVariables.ContainsKey("MONGODB_DB_NAME") -or $childInfo.EnvironmentVariables.ContainsKey("SERVICE_MEDIA_R2_DERIVATIVE_BUCKET") -or $childInfo.EnvironmentVariables.ContainsKey("SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_KEY")) {
    throw "P34_E_CHILD_ENVIRONMENT_REFUSED"
  }
  foreach ($name in $r2InputNames) {
    if ($childInfo.EnvironmentVariables.ContainsKey($name)) {
      throw "P34_E03_CLAIM_R2_ENVIRONMENT_PRESENT"
    }
  }
  if ($childInfo.EnvironmentVariables.ContainsKey("JNBK_P3_4_E_R2_RECOVERY_FILE_PATH")) {
    throw "P34_E03_CLAIM_RECOVERY_WITNESS_PRESENT"
  }

  $sensitiveValues = @(
    $databasePassword,
    $containerAdminUri,
    $childMongoUri,
    $localRecoveryFile,
    $localDurableReceiptDirectory,
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID"],
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID"],
    $r2Environment["JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY"]
  ) | ForEach-Object { [string]$_ }

  $script:p34EWrapperStage = "E03_CLAIM"
  $claimExecution = Invoke-P34EChildPhase `
    $childInfo `
    $runId `
    "claim" `
    $tunnel `
    $localPort `
    $cleanupFailures
  $script:p34EWrapperStage = "E03_CLAIM_OUTPUT"
  $claimPayload = ConvertFrom-SafeChildOutput `
    $claimExecution `
    $sensitiveValues `
    $cleanupFailures
  $claimFields = @(
    "status",
    "wave",
    "proofRunId",
    "phase",
    "restartWitness",
    "r2ClientConstructions",
    "r2Calls",
    "cleanup",
    "deliveryFences",
    "normalizedReceiptDigest"
  )
  $claimWitnessFields = @(
    "schemaVersion",
    "state",
    "claimProcessIdentityDigest",
    "claimedWorkVersion",
    "leaseStatus",
    "durableStateCount"
  )
  if (
    @($claimPayload.PSObject.Properties).Count -ne $claimFields.Count -or
    @($claimFields | Where-Object {
      $_ -notin $claimPayload.PSObject.Properties.Name
    }).Count -ne 0 -or
    $null -eq $claimPayload.restartWitness -or
    @($claimPayload.restartWitness.PSObject.Properties).Count -ne
      $claimWitnessFields.Count -or
    @($claimWitnessFields | Where-Object {
      $_ -notin $claimPayload.restartWitness.PSObject.Properties.Name
    }).Count -ne 0 -or
    $claimExecution.ExitCode -ne 0 -or
    $claimPayload.status -ne "P34_E03_CLAIM_PERSISTED" -or
    $claimPayload.wave -ne "E" -or
    $claimPayload.proofRunId -ne $runId -or
    $claimPayload.phase -ne "claim" -or
    $claimPayload.restartWitness.schemaVersion -ne 1 -or
    $claimPayload.restartWitness.state -ne "CLAIM_PERSISTED" -or
    $claimPayload.restartWitness.claimProcessIdentityDigest -notmatch "^[0-9a-f]{64}$" -or
    $claimPayload.restartWitness.claimedWorkVersion -ne 2 -or
    $claimPayload.restartWitness.leaseStatus -ne "LEASED" -or
    $claimPayload.restartWitness.durableStateCount -ne 1 -or
    $claimPayload.r2ClientConstructions -ne 0 -or
    $claimPayload.r2Calls -ne 0 -or
    $claimPayload.cleanup -ne "DEFERRED_TO_RESUME" -or
    -not (Test-P34EDeliveryFences $claimPayload.deliveryFences) -or
    $claimPayload.normalizedReceiptDigest -notmatch "^[0-9a-f]{64}$"
  ) {
    throw "P34_E03_CLAIM_PHASE_FAILED"
  }
  $script:p34EWrapperStage = "E03_CLAIM_DURABLE_ASSERT"
  Assert-P34EDurableChildStages `
    $localDurableReceiptDirectory `
    $runId `
    @(
      "10-e04-hard-off.json",
      "20-e01-indexes.json",
      "30-e03-claim.json"
    ) `
    $sensitiveValues

  $recoveryWitnessCreationAttempted = $true
  $script:p34EWrapperStage = "E05_RECOVERY_WITNESS"
  Clear-P34EIncompleteRecoveryWitness `
    $localRecoveryDirectory `
    $localRecoveryFile `
    $runId
  $recoveryAuthorityNonce = New-P34ERecoveryWitness `
    $localRecoveryDirectory `
    $localRecoveryFile `
    $runId
  $recoveryWitnessCreated = $true
  $sensitiveValues += [string]$recoveryAuthorityNonce
  $childInfo.EnvironmentVariables["JNBK_P3_4_E_R2_RECOVERY_FILE_PATH"] =
    $localRecoveryFile
  foreach ($name in $r2InputNames) {
    $childInfo.EnvironmentVariables[$name] = $r2Environment[$name]
  }
  $script:p34EWrapperStage = "E03_RESUME"
  $resumeExecution = Invoke-P34EChildPhase `
    $childInfo `
    $runId `
    "resume" `
    $tunnel `
    $localPort `
    $cleanupFailures
  $proofPayload = ConvertFrom-SafeChildOutput `
    $resumeExecution `
    $sensitiveValues `
    $cleanupFailures
  if (
    $proofPayload.status -eq "REFUSED" -and
    -not [string]::IsNullOrWhiteSpace([string]$proofPayload.refusal)
  ) {
    throw [string]$proofPayload.refusal
  }
  $restartReceipt = Resolve-P34ERestartReceiptEvidence `
    $localDurableReceiptDirectory `
    $proofPayload.durableRestartResume
  $expectedClaimDigest = [string](
    Get-P34EDurableChildStageEvidence $localDurableReceiptDirectory "30-e03-claim.json"
  ).restartWitness.claimProcessIdentityDigest
  $restartReceiptFields = @(
    "durableClaim",
    "leaseOwnership",
    "operationOwnership",
    "disposableProofProcessRestarted",
    "productionProcessRestarted",
    "expiredLeaseReclaimed",
    "staleOwnerContinuation",
    "foreignOwnerContinuation",
    "duplicateProcessingCount",
    "lostDurableStateCount",
    "maxProcessingAttemptCap",
    "processBoundary",
    "claimProcessIdentityDigest",
    "resumeProcessIdentityDifferent"
  )
  if (
    $null -eq $restartReceipt -or
    @($restartReceipt.PSObject.Properties).Count -ne $restartReceiptFields.Count -or
    @($restartReceiptFields | Where-Object {
      $_ -notin $restartReceipt.PSObject.Properties.Name
    }).Count -ne 0 -or
    $restartReceipt.durableClaim -ne "PASS" -or
    $restartReceipt.leaseOwnership -ne "PASS" -or
    $restartReceipt.operationOwnership -ne "PASS" -or
    [int]$restartReceipt.disposableProofProcessRestarted -ne 1 -or
    [int]$restartReceipt.productionProcessRestarted -ne 0 -or
    $restartReceipt.expiredLeaseReclaimed -ne "PASS" -or
    $restartReceipt.staleOwnerContinuation -ne "REJECTED" -or
    $restartReceipt.foreignOwnerContinuation -ne "REJECTED" -or
    [int]$restartReceipt.duplicateProcessingCount -ne 0 -or
    [int]$restartReceipt.lostDurableStateCount -ne 0 -or
    [int]$restartReceipt.maxProcessingAttemptCap -ne 5 -or
    $restartReceipt.processBoundary -ne "FRESH_OS_PROCESS" -or
    $restartReceipt.claimProcessIdentityDigest -ne $expectedClaimDigest -or
    $restartReceipt.resumeProcessIdentityDifferent -ne "YES"
  ) {
    throw "P34_E03_FRESH_PROCESS_UNPROVEN"
  }
  $cleanupReceipt = $proofPayload.cleanupReceipt
  $r2Fixture = $proofPayload.r2Fixture
  $cleanupReceiptFields = @(
    "scope",
    "outerWrapperCleanup",
    "cleanup",
    "ownershipVerified",
    "syntheticMongoDocumentsRemaining",
    "containersRemaining",
    "networksRemaining",
    "volumesRemaining",
    "databasesRemaining",
    "r2ObjectsRemaining",
    "tempPathsRemaining",
    "proofProcessesRemaining",
    "atlasConnections",
    "atlasMutations",
    "productionDatabaseMutations",
    "protectedProductionContainersUnchanged"
  )
  $r2FixtureFields = @(
    "finiteObjectManifest",
    "cleanupManifest",
    "createOnly",
    "exactReadback",
    "sourceBytes",
    "sourceSize",
    "sourceContentType",
    "sourceMetadata",
    "sourceSha256",
    "missingObjectHeadSemantics",
    "missingControlObjectCreated",
    "singleWriterInvariant",
    "deleteMode",
    "conditionalDeleteClaim",
    "e05R2Created",
    "e05R2Cleaned",
    "e05R2Remaining",
    "derivativeObjectsCreated",
    "publicObjectsCreated",
    "preExistingObjectsTouched"
  )
  $cleanupFieldsPresent =
    $null -ne $cleanupReceipt -and
    @($cleanupReceipt.PSObject.Properties).Count -eq $cleanupReceiptFields.Count -and
    @($cleanupReceiptFields | Where-Object {
      $_ -notin $cleanupReceipt.PSObject.Properties.Name
    }).Count -eq 0
  $r2FieldsPresent =
    $null -ne $r2Fixture -and
    @($r2Fixture.PSObject.Properties).Count -eq $r2FixtureFields.Count -and
    @($r2FixtureFields | Where-Object {
      $_ -notin $r2Fixture.PSObject.Properties.Name
    }).Count -eq 0
  $childCleanupConfirmed =
    $cleanupFieldsPresent -and
    $r2FieldsPresent -and
    $cleanupReceipt.scope -eq "CHILD_EXECUTOR_OWNED_RESOURCES_ONLY" -and
    $cleanupReceipt.outerWrapperCleanup -eq "PENDING" -and
    $cleanupReceipt.cleanup -eq "PASS" -and
    $cleanupReceipt.ownershipVerified -eq "YES" -and
    [int]$cleanupReceipt.syntheticMongoDocumentsRemaining -eq 0 -and
    [int]$cleanupReceipt.containersRemaining -eq 0 -and
    [int]$cleanupReceipt.networksRemaining -eq 0 -and
    [int]$cleanupReceipt.volumesRemaining -eq 0 -and
    [int]$cleanupReceipt.databasesRemaining -eq 0 -and
    [int]$cleanupReceipt.r2ObjectsRemaining -eq 0 -and
    [int]$cleanupReceipt.tempPathsRemaining -eq 0 -and
    [int]$cleanupReceipt.proofProcessesRemaining -eq 0 -and
    [int]$cleanupReceipt.atlasConnections -eq 0 -and
    [int]$cleanupReceipt.atlasMutations -eq 0 -and
    [int]$cleanupReceipt.productionDatabaseMutations -eq 0 -and
    $cleanupReceipt.protectedProductionContainersUnchanged -eq
      "OUTER_WRAPPER_PENDING" -and
    $r2Fixture.finiteObjectManifest -eq "1/1 PASS" -and
    $r2Fixture.cleanupManifest -eq "1/1 PASS" -and
    $r2Fixture.createOnly -eq "PASS" -and
    $r2Fixture.exactReadback -eq "PASS" -and
    $r2Fixture.sourceBytes -eq "PASS" -and
    $r2Fixture.sourceSize -eq "PASS" -and
    $r2Fixture.sourceContentType -eq "PASS" -and
    $r2Fixture.sourceMetadata -eq "PASS" -and
    $r2Fixture.sourceSha256 -eq "PASS" -and
    $r2Fixture.missingObjectHeadSemantics -in @(
      "MISSING_RETURNS_404",
      "MISSING_RETURNS_403"
    ) -and
    [int]$r2Fixture.missingControlObjectCreated -eq 0 -and
    $r2Fixture.singleWriterInvariant -eq
      "FRESH_UNPUBLISHED_KEY_EXCLUSIVE_RUN" -and
    $r2Fixture.deleteMode -eq "EXACT_KEY_AFTER_VERIFIED_OWNERSHIP" -and
    $r2Fixture.conditionalDeleteClaim -eq "NOT_MADE" -and
    [int]$r2Fixture.e05R2Created -eq 1 -and
    [int]$r2Fixture.e05R2Cleaned -eq 1 -and
    [int]$r2Fixture.e05R2Remaining -eq 0 -and
    [int]$r2Fixture.derivativeObjectsCreated -eq 0 -and
    [int]$r2Fixture.publicObjectsCreated -eq 0 -and
    [int]$r2Fixture.preExistingObjectsTouched -eq 0
  if (-not $childCleanupConfirmed) {
    throw "P34_E_CHILD_CLEANUP_UNCONFIRMED"
  }
  if (
    $resumeExecution.ExitCode -ne 0 -or
    $proofPayload.status -ne
      "P34_E_RESUME_PROOF_COMPLETE_OUTER_CLEANUP_PENDING" -or
    $proofPayload.wave -ne "E" -or
    $proofPayload.proofRunId -ne $runId -or
    $proofPayload.cleanup -ne "CHILD_SCOPE_PASS_OUTER_PENDING"
  ) {
    throw "P34_E_PHYSICAL_PROOF_FAILED"
  }
  Assert-P34EDurableChildStages `
    $localDurableReceiptDirectory `
    $runId `
    @($durableReceiptChildStages.Keys) `
    $sensitiveValues
} catch {
  $candidateFailure = Resolve-P34EFailureCode $_
  if ($null -eq $candidateFailure -and [string]$_.Exception.Message -match "(P34_E_[A-Z0-9_]+)") {
    $candidateFailure = $Matches[1]
  }
  if ($null -ne $candidateFailure) {
    $runFailureCode = $candidateFailure
  } else {
    $runFailureCode = "P34_E_WRAPPER_EXECUTION_FAILED"
    $script:p34EWrapperDiagnostics = [ordered]@{
      stage = if ($script:p34EWrapperStage) {
        [string]$script:p34EWrapperStage
      } else {
        "UNKNOWN"
      }
      exceptionType = $_.Exception.GetType().FullName
    }
    if ($null -ne $_.Exception.InnerException) {
      $script:p34EWrapperDiagnostics.innerExceptionType =
        $_.Exception.InnerException.GetType().FullName
    }
    if ([string]$_.Exception.Message -match "(P34_E_[A-Z0-9_]+)") {
      $script:p34EWrapperDiagnostics.failureCodeCandidate = $Matches[1]
    }
    if (
      $script:p34EWrapperStage -eq "E03_CLAIM_OUTPUT" -and
      $null -ne $claimExecution
    ) {
      $script:p34EWrapperDiagnostics.claimExitCode = [int]$claimExecution.ExitCode
      $script:p34EWrapperDiagnostics.claimStdoutLength =
        @([string]$claimExecution.Stdout).Length
      $script:p34EWrapperDiagnostics.claimStderrLength =
        @([string]$claimExecution.Stderr).Length
      $combinedProbe =
        [string]$claimExecution.Stdout + [string]$claimExecution.Stderr
      $script:p34EWrapperDiagnostics.claimOutputHasMongoUri = if (
        $combinedProbe -match "(?i)mongodb(?:\+srv)?://"
      ) {
        "YES"
      } else {
        "NO"
      }
    }
  }
} finally {
  Resolve-P34EIncompleteDurableReceiptCreation `
    $localDurableReceiptDirectory `
    $localTempRoot `
    $runId `
    $durableReceiptCreationAttempted `
    $durableReceiptCreated `
    $durableReceiptCreationState `
    $cleanupFailures
  if (
    $recoveryWitnessCreationAttempted -and
    -not $recoveryWitnessCreated -and
    ((Test-Path -LiteralPath $localRecoveryFile) -or
      (Test-Path -LiteralPath $localRecoveryDirectory))
  ) {
    $cleanupFailures.Add("R2_RECOVERY_WITNESS_CREATION_INCOMPLETE")
  }
  if ($recoveryWitnessCreated) {
    if ($cleanupFailures.Contains("CHILD_PROCESS_TERMINATION_FAILED")) {
      $cleanupFailures.Add("R2_RECOVERY_BLOCKED_LIVE_WRITER")
    } else {
      try {
        $recoveryInfo = [System.Diagnostics.ProcessStartInfo]::new()
        $recoveryInfo.FileName = (Resolve-P34ENodeExecutable)
        $recoveryInfo.UseShellExecute = $false
        $recoveryInfo.RedirectStandardOutput = $true
        $recoveryInfo.RedirectStandardError = $true
        $recoveryInfo.WorkingDirectory = $repoRoot
        $recoveryInfo.EnvironmentVariables.Clear()
        Set-P34EChildProcessEnvironment $recoveryInfo
        $recoveryInfo.EnvironmentVariables["TEMP"] = $localTempRoot
        $recoveryInfo.EnvironmentVariables["TMP"] = $localTempRoot
        $recoveryInfo.EnvironmentVariables["NODE_ENV"] = "test"
        $recoveryInfo.EnvironmentVariables["APP_ENV"] = "test"
        $recoveryInfo.EnvironmentVariables["AWS_EC2_METADATA_DISABLED"] = "true"
        $recoveryInfo.EnvironmentVariables["JNBK_REPOSITORY_SHA"] = $repositorySha
        $recoveryInfo.EnvironmentVariables["JNBK_REPOSITORY_BRANCH"] = $repositoryBranch
        $recoveryInfo.EnvironmentVariables["JNBK_P3_4_PROOF_RUN_ID"] = $runId
        $recoveryInfo.EnvironmentVariables["JNBK_P3_4_E_R2_RECOVERY_FILE_PATH"] =
          $localRecoveryFile
        $recoveryInfo.EnvironmentVariables["JNBK_P3_4_E_OWNER_CONFIRM_R2"] =
          $ownerTokens.r2
        $recoveryInfo.EnvironmentVariables["JNBK_P3_4_E_OWNER_CONFIRM_CLEANUP"] =
          $ownerTokens.cleanup
        foreach ($flagName in $runtimeFalseFlags) {
          $recoveryInfo.EnvironmentVariables[$flagName] = "false"
        }
        foreach ($name in $r2InputNames) {
          $recoveryInfo.EnvironmentVariables[$name] = $r2Environment[$name]
        }
        foreach ($forbiddenRecoveryName in @(
          "MONGODB_URI",
          "MONGODB_DB_NAME",
          "JNBK_P3_4_E_MONGODB_URI",
          "JNBK_P3_4_E_MONGODB_DB_NAME",
          "JNBK_P3_4_E_TARGET_CLASSIFICATION",
          "JNBK_P3_4_E_DURABLE_RECEIPT_DIRECTORY_PATH",
          "JNBK_P3_4_E_OWNER_CONFIRM_SSH",
          "JNBK_P3_4_E_OWNER_CONFIRM_DOCKER",
          "JNBK_P3_4_E_OWNER_CONFIRM_MONGO",
          "JNBK_P3_4_E_OWNER_CONFIRM_INDEX"
        )) {
          if ($recoveryInfo.EnvironmentVariables.ContainsKey($forbiddenRecoveryName)) {
            throw "P34_E05_RECOVERY_ENVIRONMENT_REFUSED"
          }
        }

        $recoveryExecution = Invoke-P34ERecoveryCleanupPhase `
          $recoveryInfo `
          $runId `
          $cleanupFailures
        $recoverySensitiveValues = @(
          [string]$localRecoveryFile,
          [string]$recoveryAuthorityNonce,
          [string]$r2Environment["JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID"],
          [string]$r2Environment["JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID"],
          [string]$r2Environment["JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY"]
        )
        $recoveryPayload = ConvertFrom-SafeChildOutput `
          $recoveryExecution `
          $recoverySensitiveValues `
          $cleanupFailures
        $recoveryFields = @(
          "status",
          "wave",
          "proofRunId",
          "mode",
          "witnessState",
          "initialMissingHeadSemantics",
          "exactObjectAbsent",
          "r2ClientConstructions",
          "r2Calls",
          "headCalls",
          "getCalls",
          "putCalls",
          "deleteCalls",
          "listCalls",
          "keyMaterialInReceipt",
          "witnessFileDisposition",
          "cleanup",
          "deliveryFences",
          "normalizedReceiptDigest"
        )
        $recoveryStateSemanticsValid =
          ($recoveryPayload.witnessState -eq "ARMED" -and
            $recoveryPayload.initialMissingHeadSemantics -eq "UNOBSERVED") -or
          ($recoveryPayload.witnessState -ne "ARMED" -and
            $recoveryPayload.initialMissingHeadSemantics -in @(
              "MISSING_RETURNS_404",
              "MISSING_RETURNS_403"
            ))
        $recoveryDeleteStateValid =
          [int]$recoveryPayload.deleteCalls -eq 0 -or
          ([int]$recoveryPayload.deleteCalls -eq 1 -and
            $recoveryPayload.witnessState -in @(
              "KEY_PERSISTED",
              "OWNED_OBJECT_CONFIRMED"
            ))
        $recoveryCountsValid =
          ($recoveryPayload.witnessState -eq "ARMED" -and
            [int]$recoveryPayload.r2ClientConstructions -eq 0 -and
            [int]$recoveryPayload.r2Calls -eq 0 -and
            [int]$recoveryPayload.headCalls -eq 0 -and
            [int]$recoveryPayload.getCalls -eq 0 -and
            [int]$recoveryPayload.deleteCalls -eq 0) -or
          ($recoveryPayload.witnessState -ne "ARMED" -and
            [int]$recoveryPayload.r2ClientConstructions -eq 1 -and (
              ([int]$recoveryPayload.r2Calls -eq 2 -and
                [int]$recoveryPayload.headCalls -eq 2 -and
                [int]$recoveryPayload.getCalls -eq 0 -and
                [int]$recoveryPayload.deleteCalls -eq 0) -or
              ([int]$recoveryPayload.r2Calls -eq 6 -and
                [int]$recoveryPayload.headCalls -eq 4 -and
                [int]$recoveryPayload.getCalls -eq 1 -and
                [int]$recoveryPayload.deleteCalls -eq 1)
            ))
        if (
          $recoveryExecution.ExitCode -ne 0 -or
          $null -eq $recoveryPayload -or
          @($recoveryPayload.PSObject.Properties).Count -ne
            $recoveryFields.Count -or
          @($recoveryFields | Where-Object {
            $_ -notin $recoveryPayload.PSObject.Properties.Name
          }).Count -ne 0 -or
          $recoveryPayload.status -ne
            "P34_E05_RECOVERY_CLEANUP_COMPLETE" -or
          $recoveryPayload.wave -ne "E" -or
          $recoveryPayload.proofRunId -ne $runId -or
          $recoveryPayload.mode -ne "EXACT_RECOVERY_CLEANUP" -or
          $recoveryPayload.witnessState -notin @(
            "ARMED",
            "KEY_PERSISTED",
            "PREEXISTING_OBJECT_REFUSED",
            "PRECONDITION_REFUSED",
            "CREATE_REFUSED",
            "OWNED_OBJECT_CONFIRMED",
            "CHILD_DELETE_CONFIRMED"
          ) -or
          $recoveryPayload.initialMissingHeadSemantics -notin @(
            "UNOBSERVED",
            "MISSING_RETURNS_404",
            "MISSING_RETURNS_403"
          ) -or
          $recoveryPayload.exactObjectAbsent -ne "YES" -or
          [int]$recoveryPayload.r2ClientConstructions -notin @(0, 1) -or
          -not $recoveryCountsValid -or
          -not $recoveryStateSemanticsValid -or
          -not $recoveryDeleteStateValid -or
          [int]$recoveryPayload.putCalls -ne 0 -or
          [int]$recoveryPayload.listCalls -ne 0 -or
          $recoveryPayload.keyMaterialInReceipt -ne "ABSENT" -or
          $recoveryPayload.witnessFileDisposition -ne
            "OUTER_DELETE_REQUIRED" -or
          $recoveryPayload.cleanup -ne "PASS" -or
          -not (Test-P34EDeliveryFences $recoveryPayload.deliveryFences) -or
          $recoveryPayload.normalizedReceiptDigest -notmatch
            "^[0-9a-f]{64}$" -or
          ($recoveryPayload.witnessState -eq "ARMED" -and (
            [int]$recoveryPayload.r2ClientConstructions -ne 0 -or
            [int]$recoveryPayload.r2Calls -ne 0
          )) -or
          -not (Test-P34ERecoveryWitnessOwnership `
            $localRecoveryDirectory `
            $localRecoveryFile `
            $runId `
            $recoveryAuthorityNonce)
        ) {
          throw "P34_E05_RECOVERY_RECEIPT_INVALID"
        }

        Write-P34EDurableParentStage `
          $localDurableReceiptDirectory `
          $runId `
          "80-e05-recovery.json" `
          80 `
          "P34-E05" `
          "RECOVERY_CONFIRMED" `
          "PASS" `
          $recoveryPayload `
          $sensitiveValues
        Remove-Item -LiteralPath $localRecoveryFile -Force
        [IO.Directory]::Delete($localRecoveryDirectory, $false)
        if (
          (Test-Path -LiteralPath $localRecoveryFile) -or
          (Test-Path -LiteralPath $localRecoveryDirectory)
        ) {
          throw "P34_E05_RECOVERY_WITNESS_DELETE_UNCONFIRMED"
        }
        $recoveryCleanupConfirmed = $true
      } catch {
        $cleanupFailures.Add("R2_EXACT_RECOVERY_CLEANUP_FAILED")
      } finally {
        if ($null -ne $recoveryInfo) {
          $recoveryInfo.EnvironmentVariables.Clear()
        }
        $recoveryInfo = $null
        $recoveryExecution = $null
      }
    }
  }
  if ($null -ne $tunnel) {
    try {
      if (Stop-P34ERemoteProcess $tunnel 5000) {
        $tunnel = $null
      } else {
        $cleanupFailures.Add("SSH_TUNNEL_TERMINATION_FAILED")
      }
    } catch {
      $cleanupFailures.Add("SSH_TUNNEL_TERMINATION_FAILED")
    }
  }

  if ($resourceMutationAttempted) {
    if ($targetClassification -eq "LOCAL_WINDOWS_DOCKER_LOOPBACK") {
      try {
        if (Assert-LocalOwnedResource "container" $resourceNames.container $runId) {
          [void](Invoke-LocalDocker @("exec", "--user", "0:0", $resourceNames.container, "mongosh", "--quiet", "--nodb", "--file", "/run/jnbk-drop.js"))
          [void](Invoke-LocalDocker @("stop", "--time", "10", $resourceNames.container))
          $remove = Invoke-LocalDocker @("container", "rm", "--force", $resourceNames.container)
          if ($remove.ExitCode -ne 0) {
            $cleanupFailures.Add("MONGO_CONTAINER_CLEANUP_FAILED")
          }
        }
      } catch {
        $cleanupFailures.Add("MONGO_CONTAINER_OWNERSHIP_OR_CLEANUP_FAILED")
      }
      try {
        if (Assert-LocalOwnedResource "volume" $resourceNames.volume $runId) {
          $remove = Invoke-LocalDocker @("volume", "rm", $resourceNames.volume)
          if ($remove.ExitCode -ne 0) {
            $cleanupFailures.Add("MONGO_VOLUME_CLEANUP_FAILED")
          }
        }
      } catch {
        $cleanupFailures.Add("MONGO_VOLUME_OWNERSHIP_OR_CLEANUP_FAILED")
      }
      try {
        if (Assert-LocalOwnedResource "network" $resourceNames.network $runId) {
          $remove = Invoke-LocalDocker @("network", "rm", $resourceNames.network)
          if ($remove.ExitCode -ne 0) {
            $cleanupFailures.Add("MONGO_NETWORK_CLEANUP_FAILED")
          }
        }
      } catch {
        $cleanupFailures.Add("MONGO_NETWORK_OWNERSHIP_OR_CLEANUP_FAILED")
      }
      try {
        if (Test-Path -LiteralPath $localTempDirectory) {
          $ownershipPath = Join-Path $localTempDirectory "ownership"
          if (-not (Test-Path -LiteralPath $ownershipPath -PathType Leaf) -or [IO.File]::ReadAllText($ownershipPath) -ne $runId) {
            throw "P34_E_TEMP_OWNERSHIP_MISMATCH"
          }
          foreach ($fileName in @("keyfile", "root-password", "ping.js", "initiate.js", "primary.js", "drop.js", "ownership")) {
            $filePath = Join-Path $localTempDirectory $fileName
            if (Test-Path -LiteralPath $filePath) {
              Remove-Item -LiteralPath $filePath -Force
            }
          }
          [IO.Directory]::Delete($localTempDirectory, $false)
        }
      } catch {
        $cleanupFailures.Add("TEMP_PATH_OWNERSHIP_OR_CLEANUP_FAILED")
      }
      try {
        Assert-LocalResourcesAbsent $resourceNames $localTempDirectory
        if ((Get-LocalProtectedContainerState "jnbk-app") -ne $initialAppState -or (Get-LocalProtectedContainerState "jnbk-nginx") -ne $initialNginxState) {
          $cleanupFailures.Add("PROTECTED_CONTAINER_STATE_CHANGED")
        }
      } catch {
        $cleanupFailures.Add("FINAL_LOCAL_CLEANUP_VERIFICATION_FAILED")
      }
    } else {
      $cleanupCommand = @(
        "cleanup_failed=0",
        "if sudo -n docker container inspect -- '$($resourceNames.container)' >/dev/null 2>&1; then container_owner=`$(sudo -n docker container inspect --format '{{index .Config.Labels `"com.jnbk.disposable`"}}|{{index .Config.Labels `"com.jnbk.run-id`"}}' -- '$($resourceNames.container)' 2>/dev/null); if [ `"`$container_owner`" != 'service-media-p3-4-e|$runId' ]; then exit 31; fi; sudo -n docker exec --user 0:0 '$($resourceNames.container)' mongosh --quiet --nodb --file /run/jnbk-drop.js >/dev/null 2>&1 || true; sudo -n docker stop --time 10 -- '$($resourceNames.container)' >/dev/null 2>&1 || true; sudo -n docker container rm --force -- '$($resourceNames.container)' >/dev/null 2>&1 || cleanup_failed=1; fi",
        "if sudo -n docker volume inspect -- '$($resourceNames.volume)' >/dev/null 2>&1; then volume_owner=`$(sudo -n docker volume inspect --format '{{index .Labels `"com.jnbk.disposable`"}}|{{index .Labels `"com.jnbk.run-id`"}}' -- '$($resourceNames.volume)' 2>/dev/null); if [ `"`$volume_owner`" != 'service-media-p3-4-e|$runId' ]; then exit 32; fi; sudo -n docker volume rm -- '$($resourceNames.volume)' >/dev/null 2>&1 || cleanup_failed=1; fi",
        "if sudo -n docker network inspect -- '$($resourceNames.network)' >/dev/null 2>&1; then network_owner=`$(sudo -n docker network inspect --format '{{index .Labels `"com.jnbk.disposable`"}}|{{index .Labels `"com.jnbk.run-id`"}}' -- '$($resourceNames.network)' 2>/dev/null); if [ `"`$network_owner`" != 'service-media-p3-4-e|$runId' ]; then exit 33; fi; sudo -n docker network rm -- '$($resourceNames.network)' >/dev/null 2>&1 || cleanup_failed=1; fi",
        "if [ -e '$remoteTempDirectory' ]; then sudo -n test -f '$remoteTempDirectory/ownership' || exit 34; test `"`$(sudo -n cat -- '$remoteTempDirectory/ownership' 2>/dev/null)`" = '$runId' || exit 35; sudo -n rm -f -- '$remoteTempDirectory/keyfile' '$remoteTempDirectory/root-password' '$remoteTempDirectory/ping.js' '$remoteTempDirectory/initiate.js' '$remoteTempDirectory/primary.js' '$remoteTempDirectory/drop.js' '$remoteTempDirectory/ownership' || cleanup_failed=1; sudo -n rmdir -- '$remoteTempDirectory' 2>/dev/null || cleanup_failed=1; fi",
        "test `"`$cleanup_failed`" = 0 || exit 36",
        "container_matches=`$(sudo -n docker container ls --all --filter 'name=$($resourceNames.container)' --format '{{.Names}}') || exit 37",
        "test -z `"`$container_matches`" || exit 38",
        "volume_matches=`$(sudo -n docker volume ls --filter 'name=$($resourceNames.volume)' --format '{{.Name}}') || exit 39",
        "test -z `"`$volume_matches`" || exit 40",
        "network_matches=`$(sudo -n docker network ls --filter 'name=$($resourceNames.network)' --format '{{.Name}}') || exit 41",
        "test -z `"`$network_matches`" || exit 42",
        "test ! -e '$remoteTempDirectory' || exit 43"
      ) -join "; "
      $remoteCleanupReadback = {
        if ($script:homelabHostExecution) {
          Assert-HomelabHostResourcesAbsent $resourceNames $remoteTempDirectory
        } else {
          Assert-RemoteResourcesAbsent $resourceNames $remoteTempDirectory
        }
        if (
          (Get-RemoteProtectedContainerState "jnbk-app") -ne
            $initialAppState -or
          (Get-RemoteProtectedContainerState "jnbk-nginx") -ne
            $initialNginxState
        ) {
          throw "P34_E_PROTECTED_CONTAINER_STATE_CHANGED"
        }
      }
      try {
        [void](Invoke-P34ERemoteCleanupOrchestration `
          $cleanupCommand `
          $remoteCleanupReadback `
          30000)
      } catch {
        $cleanupFailures.Add("REMOTE_EXACT_CLEANUP_INVOCATION_FAILED")
      }
    }
  }

  if ($null -ne $script:remoteCarrier) {
    try {
      if (-not (Stop-P34ERemoteCarrier)) {
        $cleanupFailures.Add("SSH_CARRIER_TERMINATION_FAILED")
      }
    } catch {
      $cleanupFailures.Add("SSH_CARRIER_TERMINATION_FAILED")
    }
  }

  $databasePassword = $null
  $keyBytes = $null
  $keyBase64 = $null
  $portBytes = $null
  $containerAdminUri = $null
  $childMongoUri = $null
  $pingScript = $null
  $initiateScript = $null
  $primaryScript = $null
  $dropScript = $null
  $scriptPayloads = $null
  $provisionInput = $null
  $sensitiveValues = $null
  $claimExecution = $null
  $resumeExecution = $null
  $recoveryAuthorityNonce = $null
  if ($null -ne $childInfo) {
    $childInfo.EnvironmentVariables.Clear()
  }
  $childInfo = $null
  foreach ($name in $r2InputNames) {
    $r2Environment[$name] = $null
  }
  $r2Environment = $null
}

if ($null -eq $runFailureCode -and -not $recoveryCleanupConfirmed) {
  $cleanupFailures.Add("R2_EXACT_RECOVERY_CLEANUP_UNCONFIRMED")
}
if ($script:remoteProofProcessTerminationUnconfirmed) {
  $cleanupFailures.Add("SSH_COMMAND_PROCESS_TERMINATION_UNCONFIRMED")
}
if (
  $script:remoteTrackedProcessTrees.Count -ne 0 -or
  $null -ne $script:remoteCarrier -or
  $null -ne $tunnel
) {
  $cleanupFailures.Add("SSH_PROCESS_TREE_RECONCILIATION_FAILED")
}
$distinctCleanupFailures = @($cleanupFailures | Select-Object -Unique)
$finalCleanupReceipt = [ordered]@{
  scope = "COMBINED_CHILD_EXECUTOR_AND_OUTER_WRAPPER"
  outerWrapperCleanup = "PASS"
  syntheticMongoDocumentsRemaining = 0
  containersRemaining = 0
  networksRemaining = 0
  volumesRemaining = 0
  databasesRemaining = 0
  r2ObjectsRemaining = 0
  recoveryWitnessesRemaining = 0
  tempPathsRemaining = 0
  proofProcessesRemaining = 0
  atlasConnections = 0
  atlasMutations = 0
  productionDatabaseMutations = 0
  protectedProductionContainersUnchanged = "YES"
  ownershipVerified = "YES"
  r2RecoveryCleanup = "PASS"
  operationalTempPathsRemaining = 0
  evidenceReceiptPathsRemaining = 1
  evidenceReceiptDisposition = "RETAINED_PENDING_SANITIZED_CAPTURE"
  cleanup = "PASS"
}
if ($durableReceiptCreated) {
  try {
    if ($distinctCleanupFailures.Count -gt 0) {
      $blockedCleanupEvidence = [ordered]@{
        scope = "COMBINED_CHILD_EXECUTOR_AND_OUTER_WRAPPER"
        cleanup = "BLOCKED"
        cleanupFailureCodes = $distinctCleanupFailures
        syntheticMongoDocumentsRemaining = "UNKNOWN"
        containersRemaining = "UNKNOWN"
        networksRemaining = "UNKNOWN"
        volumesRemaining = "UNKNOWN"
        databasesRemaining = "UNKNOWN"
        r2ObjectsRemaining = "UNKNOWN"
        recoveryWitnessesRemaining = "UNKNOWN"
        operationalTempPathsRemaining = "UNKNOWN"
        evidenceReceiptPathsRemaining = 1
        proofProcessesRemaining = "UNKNOWN"
        atlasConnections = 0
        atlasMutations = 0
        productionDatabaseMutations = 0
        protectedProductionContainersUnchanged = "UNKNOWN"
        evidenceReceiptDisposition =
          "RETAINED_PENDING_SANITIZED_CAPTURE"
      }
      Write-P34EDurableParentStage `
        $localDurableReceiptDirectory `
        $runId `
        "90-e06-outer-cleanup.json" `
        90 `
        "P34-E06" `
        "OUTER_CLEANUP_COMPLETE" `
        "BLOCKED" `
        $blockedCleanupEvidence
    } else {
      Write-P34EDurableParentStage `
        $localDurableReceiptDirectory `
        $runId `
        "90-e06-outer-cleanup.json" `
        90 `
        "P34-E06" `
        "OUTER_CLEANUP_COMPLETE" `
        "PASS" `
        $finalCleanupReceipt
    }
  } catch {
    if ($distinctCleanupFailures.Count -eq 0 -and $null -eq $runFailureCode) {
      $runFailureCode = "P34_E_DURABLE_RECEIPT_INVALID"
    }
  }
}
if ($distinctCleanupFailures.Count -gt 0) {
  Write-Refusal "P34_E_CLEANUP_VERIFICATION_FAILED" $runId $targetClassification $distinctCleanupFailures
}
if ($null -ne $runFailureCode) {
  Write-Refusal $runFailureCode $runId $targetClassification
}

Assert-P34EDurableChildStages `
  $localDurableReceiptDirectory `
  $runId `
  @($durableReceiptChildStages.Keys) `
  @()
Assert-P34EDurableParentStage `
  $localDurableReceiptDirectory `
  $runId `
  "80-e05-recovery.json" `
  "PASS" `
  $recoveryPayload `
  @()
Assert-P34EDurableParentStage `
  $localDurableReceiptDirectory `
  $runId `
  "90-e06-outer-cleanup.json" `
  "PASS" `
  $finalCleanupReceipt `
  @()
$finalReceiptEvidence = [ordered]@{
  childStageFiles = "7/7 PASS"
  recoveryStage = "PASS"
  outerCleanupStage = "PASS"
  evidenceReceiptDisposition = "RETAINED_PENDING_SANITIZED_CAPTURE"
  sensitiveMaterial = "ABSENT"
}
Write-P34EDurableParentStage `
  $localDurableReceiptDirectory `
  $runId `
  "99-final-receipt.json" `
  99 `
  "FINAL" `
  "CAPTURE_READY" `
  "PASS" `
  $finalReceiptEvidence
$expectedParentStages = [ordered]@{
  "80-e05-recovery.json" = [ordered]@{
    result = "PASS"
    evidence = $recoveryPayload
  }
  "90-e06-outer-cleanup.json" = [ordered]@{
    result = "PASS"
    evidence = $finalCleanupReceipt
  }
  "99-final-receipt.json" = [ordered]@{
    result = "PASS"
    evidence = $finalReceiptEvidence
  }
}
Assert-P34EDurableReceiptStageSet `
  $localDurableReceiptDirectory `
  $runId `
  $expectedParentStages `
  @()
$result = [ordered]@{
  status = "P34_E_PHYSICAL_PROOF_COMPLETE"
  wave = "E"
  proofRunId = $runId
  cleanup = "PASS"
  targetClassification = $targetClassification
  targetIsolation = [ordered]@{
    ATLAS_TARGET = "NO"
    PRODUCTION_DB_TARGET = "NO"
    PRODUCTION_ENV_INHERITED = "NO"
    MONGODB_SRV_ALLOWED = "NO"
    EXTERNAL_MONGO_HOST_ALLOWED = "NO"
    FINITE_RESOURCE_MANIFEST = "PASS"
    FINITE_CLEANUP_MANIFEST = "PASS"
  }
  proof = $proofPayload
  r2Recovery = $recoveryPayload
  cleanupReceipt = $finalCleanupReceipt
  wrapperCleanup = $finalCleanupReceipt
  durableReceipt = [ordered]@{
    owner = "OUTER_WINDOWS_WRAPPER"
    stageFiles = "10/10 PASS"
    sensitiveMaterial = "ABSENT"
    disposition = "RETAINED_PENDING_SANITIZED_CAPTURE"
  }
  envLocalLoaded = "NO"
  wildcardCleanup = "NO"
  deliveryFences = [ordered]@{
    PUBLIC_OBJECT_DELIVERY = "NO"
    PUBLIC_BINDING = "NO"
    PUBLICATION_READY = "NO"
    PUBLIC_SERVICE_LISTING_MUTATION = "NO"
    DISPLAY_REFERENCE = $null
  }
}
$result | ConvertTo-Json -Depth 24
