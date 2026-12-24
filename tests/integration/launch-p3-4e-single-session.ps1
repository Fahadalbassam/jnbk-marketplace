[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern("^[0-9a-f]{32}$")]
  [string]$ProofRunId,
  [switch]$Resume
)

$ErrorActionPreference = "Stop"
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
Push-Location $repoRoot
$sourceEnvJson = node -e @"
require('./scripts/prepare-script-env.cjs');
const keys = [
  'SERVICE_MEDIA_R2_ACCOUNT_ID',
  'SERVICE_MEDIA_R2_JURISDICTION',
  'SERVICE_MEDIA_R2_SOURCE_BUCKET',
  'SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID',
  'SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY',
];
const payload = {};
for (const key of keys) {
  payload[key] = process.env[key] ?? '';
}
process.stdout.write(JSON.stringify(payload));
"@
$sourceEnv = $sourceEnvJson | ConvertFrom-Json
foreach ($key in @(
    'SERVICE_MEDIA_R2_ACCOUNT_ID',
    'SERVICE_MEDIA_R2_JURISDICTION',
    'SERVICE_MEDIA_R2_SOURCE_BUCKET',
    'SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID',
    'SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY'
  )) {
  $value = [string]$sourceEnv.$key
  if ([string]::IsNullOrWhiteSpace($value)) {
    throw "missing source for $key"
  }
  Set-Item -Path "Env:$key" -Value $value
}
Pop-Location

$mapping = [ordered]@{
  JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID = $env:SERVICE_MEDIA_R2_ACCOUNT_ID
  JNBK_P3_4_E_SOURCE_R2_JURISDICTION = $env:SERVICE_MEDIA_R2_JURISDICTION
  JNBK_P3_4_E_SOURCE_R2_BUCKET = $env:SERVICE_MEDIA_R2_SOURCE_BUCKET
  JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID =
    $env:SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID
  JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY =
    $env:SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY
  JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION =
    "owner-confirmed-live-r2-isolated-proof-v1"
}

foreach ($entry in $mapping.GetEnumerator()) {
  if ([string]::IsNullOrWhiteSpace([string]$entry.Value)) {
    throw "missing source for $($entry.Key)"
  }
}

$repositorySha = (git -C $repoRoot rev-parse HEAD).Trim()
$repositoryBranch = (git -C $repoRoot branch --show-current).Trim()
$workspace = "/tmp/jnbk-p34e-bundle-$ProofRunId"
$stageRoot = Join-Path ([IO.Path]::GetTempPath()) "jnbk-p34e-stage-$ProofRunId"
$localReceiptDirectory = Join-Path ([IO.Path]::GetTempPath()) "jnbk-p3-4-e-receipt-$ProofRunId"
$localParentManifestPath = Join-Path $localReceiptDirectory "00-parent-manifest.json"
$bundlePath = Join-Path $stageRoot "single-session-bundle.tar.gz"
$bootstrapPath = Join-Path $repoRoot "tests\integration\bootstrap-p3-4e-homelab-host.sh"

if (Test-Path -LiteralPath $localReceiptDirectory) {
  if (-not $Resume) {
    throw "local durable receipt directory already exists for $ProofRunId"
  }
} else {
  New-Item -ItemType Directory -Path $localReceiptDirectory | Out-Null
  $parentManifest = [ordered]@{
    schemaVersion = 1
    receiptType = "P34_E_PARENT_OWNED_DURABLE_RECEIPT"
    proofRunId = $ProofRunId
    repositorySha = $repositorySha
    repositoryBranch = $repositoryBranch
    targetClassification = "HOMELAB_EPHEMERAL_DOCKER"
    owner = "OUTER_WINDOWS_WRAPPER"
    retention = "UNTIL_SANITIZED_FINAL_EVIDENCE_CAPTURE"
    executionModel = "SINGLE_SESSION_HOMELAB_HOST"
  }
  $parentManifest |
    ConvertTo-Json -Depth 6 |
    Set-Content -LiteralPath $localParentManifestPath -Encoding UTF8
}

$secretLines = foreach ($entry in $mapping.GetEnumerator()) {
  "$($entry.Key)=$($entry.Value)"
}

function Write-P34ESecretEnvFile(
  [string]$Path,
  [string[]]$Lines
) {
  [IO.File]::WriteAllText(
    $Path,
    (($Lines -join "`n") + "`n"),
    [Text.UTF8Encoding]::new($false)
  )
}

if (-not $Resume) {
  if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
  }
  $bundleDir = Join-Path $stageRoot "bundle"
  New-Item -ItemType Directory -Path $bundleDir | Out-Null

  git -C $repoRoot archive --format=tar -o (Join-Path $bundleDir "proof.tar") HEAD
  Write-P34ESecretEnvFile (Join-Path $bundleDir "r2-secrets.env.incoming") $secretLines
  $bootstrapLf = [IO.File]::ReadAllText($bootstrapPath).
    Replace("`r`n", "`n").
    Replace("`r", "`n")
  [IO.File]::WriteAllText(
    (Join-Path $bundleDir "bootstrap-p3-4e-homelab-host.sh"),
    $bootstrapLf,
    [Text.UTF8Encoding]::new($false)
  )
  tar -czf $bundlePath -C $bundleDir .

  $remoteCommand =
    "set -euo pipefail; " +
    "WS='$workspace'; " +
    "test ! -e `"`$WS`"; " +
    "mkdir -m 700 -- `"`$WS`"; " +
    "tar -xzf - -C `"`$WS`"; " +
    "sed -i 's/\\r$//' `"`$WS/bootstrap-p3-4e-homelab-host.sh`"; " +
    "bash `"`$WS/bootstrap-p3-4e-homelab-host.sh`" '$ProofRunId' '$repositorySha' '$repositoryBranch'"
  $sshInputPath = $bundlePath
} else {
  if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
  }
  New-Item -ItemType Directory -Path $stageRoot | Out-Null
  $secretPayloadPath = Join-Path $stageRoot "r2-secrets.env"
  Write-P34ESecretEnvFile $secretPayloadPath $secretLines
  $remoteCommand =
    "set -euo pipefail; " +
    "WS='$workspace'; " +
    "test -d `"`$WS/proof`"; " +
    "install -m 600 -- /dev/stdin `"`$WS/r2-secrets.env`"; " +
    "sed -i 's/\\r$//' `"`$WS/r2-secrets.env`"; " +
    "cat > `"`$WS/run-proof.sh`" <<'EOF'`n" +
    "#!/usr/bin/env bash`n" +
    "set -euo pipefail`n" +
    "set -a`n" +
    "source `"$workspace/r2-secrets.env`"`n" +
    "set +a`n" +
    "rm -f -- `"$workspace/r2-secrets.env`"`n" +
    "export JNBK_REPOSITORY_SHA='$repositorySha'`n" +
    "export JNBK_REPOSITORY_BRANCH='$repositoryBranch'`n" +
    "cd `"$workspace/proof`"`n" +
    "PWSH_BIN=`$(command -v pwsh); " +
    "test -n `"`$PWSH_BIN`"; " +
    "exec `"`$PWSH_BIN`" -NoProfile -ExecutionPolicy Bypass -File tests/integration/run-service-media-p3-4-mongo.ps1 -Target HomelabHost -ProofRunId '$ProofRunId' -SshOwnerConfirm owner-confirm-homelab-ssh -DockerOwnerConfirm owner-confirm-docker-lifecycle -MongoOwnerConfirm owner-confirm-disposable-mongo -IndexOwnerConfirm owner-confirm-index-apply -R2OwnerConfirm owner-confirm-live-r2-isolated-proof -CleanupOwnerConfirm owner-confirm-proof-data-cleanup`n" +
    "EOF`n" +
    "chmod 700 `"`$WS/run-proof.sh`"; " +
    "nohup bash `"`$WS/run-proof.sh`" > `"`$WS/run.log`" 2>&1 & " +
    "echo PROOF_DETACHED_PID=`$!; " +
    "echo PROOF_RUN_LOG=`$WS/run.log"
  $sshInputPath = $secretPayloadPath
}

Write-Output "LOCAL_PARENT_MANIFEST=$localParentManifestPath"
Write-Output "PROOF_RUN_ID=$ProofRunId"
Write-Output "REPOSITORY_SHA=$repositorySha"
$stdoutPath = Join-Path $stageRoot "ssh-stdout.log"
$stderrPath = Join-Path $stageRoot "ssh-stderr.log"
if ($Resume) {
  Write-Output "RESUMING_DETACHED_PROOF_ON_ROACH=YES"
} else {
  Write-Output "CLOUDFLARE_ACCESS_APPROVAL_REQUIRED"
  Write-Output "Streaming committed proof bundle through a single SSH stdin channel..."
}

$sshProcess = Start-Process `
  -FilePath "ssh" `
  -ArgumentList @(
    "-o", "BatchMode=yes",
    "-o", "LogLevel=ERROR",
    "-o", "ConnectTimeout=30",
    "proof-host",
    $remoteCommand
  ) `
  -RedirectStandardInput $sshInputPath `
  -RedirectStandardOutput $stdoutPath `
  -RedirectStandardError $stderrPath `
  -NoNewWindow `
  -PassThru `
  -Wait
if (Test-Path -LiteralPath $stdoutPath) {
  Get-Content -LiteralPath $stdoutPath | Write-Output
}
if (Test-Path -LiteralPath $stderrPath) {
  Get-Content -LiteralPath $stderrPath | ForEach-Object { Write-Output $_ }
}
if ($sshProcess.ExitCode -ne 0) {
  exit $sshProcess.ExitCode
}

$remoteReceiptDirectory = "/tmp/jnbk-p3-4-e-receipt-$ProofRunId"
$remoteFinalReceipt = "$remoteReceiptDirectory/99-final-receipt.json"
$remoteRunLog = "$workspace/run.log"
$pollScriptPath = Join-Path $stageRoot "poll-remote-proof.sh"
$pollScript = @'
set -eu
if test -f "$REMOTE_FINAL_RECEIPT"; then
  echo PROOF_FINAL_RECEIPT_PRESENT
  exit 0
fi
if test -f "$REMOTE_RUN_LOG"; then
  if grep -Eq '"status"[[:space:]]*:[[:space:]]*"REFUSED"' "$REMOTE_RUN_LOG"; then
    echo PROOF_REMOTE_REFUSED
    grep -Eo '"refusal"[[:space:]]*:[[:space:]]*"[^"]+"' "$REMOTE_RUN_LOG" | head -n 1
    tail -n 40 "$REMOTE_RUN_LOG"
    exit 0
  fi
  if grep -Eq '"status"[[:space:]]*:[[:space:]]*"FAILED"' "$REMOTE_RUN_LOG"; then
    echo PROOF_REMOTE_FAILED
    grep -Eo '"refusal"[[:space:]]*:[[:space:]]*"[^"]+"' "$REMOTE_RUN_LOG" | head -n 1 || true
    tail -n 40 "$REMOTE_RUN_LOG"
    exit 0
  fi
  if grep -Eq '"status"[[:space:]]*:[[:space:]]*"COMPLETE"' "$REMOTE_RUN_LOG"; then
    echo PROOF_FINAL_RECEIPT_PRESENT
    exit 0
  fi
  if grep -Eq '"status"[[:space:]]*:[[:space:]]*"P34_E_PHYSICAL_PROOF_COMPLETE"' "$REMOTE_RUN_LOG"; then
    echo PROOF_FINAL_RECEIPT_PRESENT
    exit 0
  fi
  tail -n 20 "$REMOTE_RUN_LOG"
  exit 0
fi
echo PROOF_LOG_ABSENT
'@.Replace("`r`n", "`n").Replace("`r", "`n")
[IO.File]::WriteAllText(
  $pollScriptPath,
  $pollScript,
  [Text.UTF8Encoding]::new($false)
)

function Invoke-P34ERemoteProofPoll(
  [string]$PollScriptPath,
  [string]$RemoteFinalReceipt,
  [string]$RemoteRunLog
) {
  $pollStdout = Join-Path $stageRoot "poll-stdout.log"
  $pollStderr = Join-Path $stageRoot "poll-stderr.log"
  if (Test-Path -LiteralPath $pollStdout) {
    Remove-Item -LiteralPath $pollStdout -Force
  }
  if (Test-Path -LiteralPath $pollStderr) {
    Remove-Item -LiteralPath $pollStderr -Force
  }
  $remoteEnv =
    "REMOTE_FINAL_RECEIPT='$RemoteFinalReceipt' " +
    "REMOTE_RUN_LOG='$RemoteRunLog'"
  $pollProcess = Start-Process `
    -FilePath "ssh" `
    -ArgumentList @(
      "-o", "BatchMode=yes",
      "-o", "LogLevel=ERROR",
      "-o", "ConnectTimeout=30",
      "proof-host",
      "$remoteEnv bash -s"
    ) `
    -RedirectStandardInput $PollScriptPath `
    -RedirectStandardOutput $pollStdout `
    -RedirectStandardError $pollStderr `
    -NoNewWindow `
    -PassThru `
    -Wait
  return [pscustomobject]@{
    ExitCode = [int]$pollProcess.ExitCode
    StdoutPath = $pollStdout
    StderrPath = $pollStderr
  }
}

$pollDeadline = (Get-Date).AddHours(2)
$terminalPollObserved = $false
Write-Output "POLLING_REMOTE_PROOF_LOG=$remoteRunLog"
while ((Get-Date) -lt $pollDeadline) {
  $pollResult = Invoke-P34ERemoteProofPoll `
    $pollScriptPath `
    $remoteFinalReceipt `
    $remoteRunLog
  $pollLines = @()
  if (Test-Path -LiteralPath $pollResult.StdoutPath) {
    $pollLines = @(Get-Content -LiteralPath $pollResult.StdoutPath)
    $pollLines | Write-Output
  }
  if ($pollLines -contains "PROOF_FINAL_RECEIPT_PRESENT") {
    $terminalPollObserved = $true
    break
  }
  if ($pollLines -contains "PROOF_REMOTE_REFUSED") {
    $refusalLine = @($pollLines | Where-Object {
      $_ -match '^"refusal"\s*:\s*"'
    } | Select-Object -First 1)
    $refusalCode = if ($refusalLine.Count -gt 0) {
      if ([string]$refusalLine -match '"refusal"\s*:\s*"([^"]+)"') {
        $Matches[1]
      } else {
        "UNKNOWN"
      }
    } else {
      "UNKNOWN"
    }
    throw "P34_E_REMOTE_PROOF_REFUSED:$refusalCode"
  }
  if ($pollLines -contains "PROOF_REMOTE_FAILED") {
    $refusalLine = @($pollLines | Where-Object {
      $_ -match '^"refusal"\s*:\s*"'
    } | Select-Object -First 1)
    $refusalCode = if ($refusalLine.Count -gt 0) {
      if ([string]$refusalLine -match '"refusal"\s*:\s*"([^"]+)"') {
        $Matches[1]
      } else {
        "UNKNOWN"
      }
    } else {
      "UNKNOWN"
    }
    throw "P34_E_REMOTE_PROOF_FAILED:$refusalCode"
  }
  if ($pollResult.ExitCode -ne 0) {
    if (Test-Path -LiteralPath $pollResult.StderrPath) {
      Get-Content -LiteralPath $pollResult.StderrPath | Write-Output
    }
    Start-Sleep -Seconds 10
    continue
  }
  Start-Sleep -Seconds 30
}

if (-not $terminalPollObserved) {
  throw "P34_E_REMOTE_PROOF_TIMEOUT"
}

$receiptStageRoot = Join-Path ([IO.Path]::GetTempPath()) "jnbk-p34e-remote-receipts-$ProofRunId"
if (Test-Path -LiteralPath $receiptStageRoot) {
  Remove-Item -LiteralPath $receiptStageRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $receiptStageRoot | Out-Null
$scpProcess = Start-Process `
  -FilePath "scp" `
  -ArgumentList @(
    "-o", "BatchMode=yes",
    "-r",
    "proof-host:$remoteReceiptDirectory",
    $receiptStageRoot
  ) `
  -NoNewWindow `
  -PassThru `
  -Wait
if ($scpProcess.ExitCode -ne 0) {
  exit $scpProcess.ExitCode
}
$remoteReceiptLeaf = Join-Path $receiptStageRoot "jnbk-p3-4-e-receipt-$ProofRunId"
if (Test-Path -LiteralPath $remoteReceiptLeaf) {
  Copy-Item -Path (Join-Path $remoteReceiptLeaf "*") `
    -Destination $localReceiptDirectory `
    -Recurse -Force
}
Remove-Item -LiteralPath $receiptStageRoot -Recurse -Force
Remove-Item -LiteralPath $stageRoot -Recurse -Force
Write-Output "LOCAL_RECEIPTS_CAPTURED=$localReceiptDirectory"
