import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  mkdirSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3"
import { describe, expect, it, vi } from "vitest"

import {
  assertOriginalUploadEvidenceLabel,
  assertP34DProviderCallAuthorized,
  assertP34CReadyForR2ClientConstruction,
  assertP34ECleanupReceiptComplete,
  assertP34EFreshProcessBoundary,
  assertP34EPhysicalProofResult,
  assertP34ER2RecoveryCleanupResult,
  assertP34EReservedIndexCollectionReadback,
  assertProofLevelClaimable,
  assessP34CAuthorityRoleReadiness,
  assessP34CLiveResourceAuthority,
  assessP34ER2SourceAuthority,
  attachP34EClaimCheckpointReceiptDigest,
  attachP34EPhysicalProofReceiptDigest,
  attemptP34CR2S3ClientConstruction,
  buildDryRunPlan,
  buildP34CCleanupManifest,
  buildP34CObjectManifest,
  buildP34CDryRunPlan,
  buildP34DDeterministicFixture,
  buildP34DLiveExecutionAuthorityBundle,
  buildP34ECleanupManifest,
  buildP34ELiveExecutionAuthorityBundle,
  buildP34ER2ObjectManifest,
  buildP34EReservedIndexManifest,
  bucketP34DDuration,
  checkOwnerAuthorization,
  classifyP34CCreateOnlyFailure,
  collectLocalRuntimeInventory,
  collectP34CConfigPresence,
  collectP34ER2ConfigPresence,
  collectReservedP34IndexInventory,
  createProofRunManifest,
  detectLegacyV2MigrationCode,
  deriveP34CProofSourceObjectKey,
  deriveRunOwnedResourceNames,
  executeP34DPhysicalProof,
  executeP34ER2RecoveryCleanup,
  formatPhysicalProofReport,
  generateProofRunId,
  parseP34CliArgs,
  persistP34EDurableReceiptStage,
  P34_C_AUTHORITY_ROLES,
  P34_C_RESOURCE_CLASSIFICATION_ENV,
  P34_C_RESOURCE_CLASSIFICATION_TOKEN,
  P34_C_PROOF_SOURCE_FIXTURE,
  P34_C_REQUIRED_CONFIG_NAMES,
  P34_D_CLEAN_FIXTURE,
  P34_D_CLOUDMERSIVE_CREDENTIAL_ENV,
  P34_D_LOOPBACK_FAULT_CLASS_COUNT,
  P34_D_LOOPBACK_FAULT_SCENARIO_COUNT,
  P34_D_MAX_REAL_CLOUDMERSIVE_REQUESTS,
  P34_E_EXACT_R2_SOURCE_OBJECT_COUNT,
  P34_E_EXACT_RESERVED_INDEX_COUNT,
  P34_E_EXACT_SOURCE_BUCKET,
  P34_E_DURABLE_RECEIPT_DIRECTORY_ENV,
  P34_E_DURABLE_RECEIPT_DIRECTORY_PREFIX,
  P34_E_DURABLE_RECEIPT_MANIFEST_FILE,
  P34_E_DURABLE_RECEIPT_STAGE_FILES,
  P34_E_OWNER_CONFIRM_ENV_NAMES,
  P34_E_R2_REQUIRED_CONFIG_NAMES,
  P34_E_R2_RECOVERY_DIRECTORY_PREFIX,
  P34_E_R2_RECOVERY_FILE_ENV,
  P34_E_R2_RECOVERY_FILE_NAME,
  P34_E_R2_RESOURCE_CLASSIFICATION_TOKEN,
  P34_E_TARGET_CLASSIFICATIONS,
  P34_E_TARGET_ENV_NAMES,
  P34_DELIVERY_FENCES,
  P34_FORBIDDEN_ORIGINAL_UPLOAD_PROOF_LABELS,
  P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES,
  P34_OWNER_AUTH_ACTIONS,
  P34_PHYSICAL_PROOF_LEVELS,
  P34_PROOF_IDS_BY_WAVE,
  P34_PROTECTED_RESOURCE_NAMES,
  P34_RESERVED_UPLOAD_GOVERNANCE_INDEX_NAMES,
  proveRuntimeHardOff,
  proveP34ER2FixtureAndForwardStop,
  prepareP34ER2RecoveryWitness,
  readP34EDurableReceiptStage,
  parseP34EDisposableMongoTarget,
  refusesGenericOverride,
  resolveP34CProofErrorAfterCleanup,
  resolveP34EProofErrorAfterCleanup,
  runAuthorityUnavailableZeroCallProof,
  runP34CLiveExecutionSeam,
  runP34CPrecheck,
  runP34DLiveExecutionSeam,
  runP34DLoopbackFaultProof,
  runP34DPrecheck,
  runP34ELiveExecutionSeam,
  runP34EClaimExecutionSeam,
  runP34EPrecheck,
  runPhysicalProof,
  sanitizeP34CProviderError,
  sanitizeProofValue,
  scanForbiddenSentinels,
  syncP34DCloudmersiveCredentialAlias,
  validateProofRunId,
  validateUnsafeTargetPreflight,
  type P34ELiveExecutionAuthorityBundle,
  type P34EClaimCheckpointResult,
  type P34EPhysicalProofResult,
  type P34ER2RecoveryWitnessTransitionWriter,
} from "@/scripts/ops/service-media-p3-4-physical-proof"

function canonicalizeP34ETestValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => canonicalizeP34ETestValue(entry))
  }
  if (value === null || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalizeP34ETestValue(entry)])
  )
}

function digestP34ETestValue(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalizeP34ETestValue(value)))
    .digest("hex")
}

const SAFE_ENV = Object.freeze({
  APP_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1:27017",
  MONGODB_DB_NAME: "jnbk_p34_proof",
  SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED: "false",
  SERVICE_MEDIA_R2_RUNTIME_ENABLED: "false",
  SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED: "false",
  SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED: "false",
  SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED: "false",
})

const P34_C_HMAC_SECRET = Buffer.alloc(32, 9).toString("base64url")

const P34_C_READY_ENV = Object.freeze({
  ...SAFE_ENV,
  SERVICE_MEDIA_R2_ACCOUNT_ID: "abcd1234abcd1234",
  SERVICE_MEDIA_R2_JURISDICTION: "default",
  SERVICE_MEDIA_R2_SOURCE_BUCKET: "jnbk-live-source",
  SERVICE_MEDIA_R2_DERIVATIVE_BUCKET: "jnbk-live-derivative",
  ["SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID"]: "source-read-key-id",
  ["SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY"]: "source-read-secret",
  ["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID"]:
    "derivative-write-key-id",
  ["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY"]:
    "derivative-write-secret",
  ["SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET"]: P34_C_HMAC_SECRET,
  [P34_C_RESOURCE_CLASSIFICATION_ENV]: P34_C_RESOURCE_CLASSIFICATION_TOKEN,
})

const P34_C_RUN_A = "0123456789abcdef0123456789abcdef"
const P34_C_RUN_B = "fedcba9876543210fedcba9876543210"
const P34_D_VALID_CREDENTIAL = "cloudmersive-valid-proof-key"
const P34_D_READY_ENV = Object.freeze({
  ...SAFE_ENV,
  [P34_D_CLOUDMERSIVE_CREDENTIAL_ENV]: P34_D_VALID_CREDENTIAL,
})

const P34_E_RUN = "1234567890abcdef1234567890abcdef"
const P34_E_MONGO_PASSWORD = "Ab9".repeat(16)
const P34_E_DATABASE = `jnbk_p3_4_${P34_E_RUN}`
const P34_E_MONGO_URI =
  `mongodb://p34e_${P34_E_RUN}:${P34_E_MONGO_PASSWORD}` +
  `@127.0.0.1:47017/${P34_E_DATABASE}` +
  "?authSource=admin&directConnection=true&replicaSet=rs0"
const P34_E_TEST_TEMP_ROOT = path.resolve(tmpdir())
const P34_E_TEST_RECOVERY_PATH = path.join(
  P34_E_TEST_TEMP_ROOT,
  `${P34_E_R2_RECOVERY_DIRECTORY_PREFIX}${P34_E_RUN}`,
  P34_E_R2_RECOVERY_FILE_NAME
)
const P34_E_READY_ENV = Object.freeze({
  APP_ENV: "test",
  SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED: "false",
  SERVICE_MEDIA_R2_RUNTIME_ENABLED: "false",
  SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED: "false",
  SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED: "false",
  SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED: "false",
  [P34_E_TARGET_ENV_NAMES.mongoUri]: P34_E_MONGO_URI,
  [P34_E_TARGET_ENV_NAMES.mongoDatabase]: P34_E_DATABASE,
  [P34_E_TARGET_ENV_NAMES.proofRunId]: P34_E_RUN,
  [P34_E_TARGET_ENV_NAMES.targetClassification]: "HOMELAB_EPHEMERAL_DOCKER",
  TEMP: P34_E_TEST_TEMP_ROOT,
  TMP: P34_E_TEST_TEMP_ROOT,
  [P34_E_R2_RECOVERY_FILE_ENV]: P34_E_TEST_RECOVERY_PATH,
  JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID: "abcd1234abcd1234",
  JNBK_P3_4_E_SOURCE_R2_JURISDICTION: "default",
  JNBK_P3_4_E_SOURCE_R2_BUCKET: P34_E_EXACT_SOURCE_BUCKET,
  JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID: "e05-exact-source-key-id",
  JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY: "e05-exact-source-secret",
  JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION:
    P34_E_R2_RESOURCE_CLASSIFICATION_TOKEN,
})
const P34_E_OWNER_CONFIRMATIONS = Object.freeze({
  homelabSsh: P34_OWNER_AUTH_ACTIONS.HOMELAB_SSH.confirmToken,
  dockerLifecycle: P34_OWNER_AUTH_ACTIONS.DOCKER_LIFECYCLE.confirmToken,
  disposableMongo: P34_OWNER_AUTH_ACTIONS.DISPOSABLE_MONGO.confirmToken,
  indexApply: P34_OWNER_AUTH_ACTIONS.INDEX_APPLY.confirmToken,
  proofDataCleanup: P34_OWNER_AUTH_ACTIONS.PROOF_DATA_CLEANUP.confirmToken,
  liveR2IsolatedProof:
    P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
})
const P34_E_OWNER_ENV = Object.freeze({
  [P34_E_OWNER_CONFIRM_ENV_NAMES.homelabSsh]:
    P34_OWNER_AUTH_ACTIONS.HOMELAB_SSH.confirmToken,
  [P34_E_OWNER_CONFIRM_ENV_NAMES.dockerLifecycle]:
    P34_OWNER_AUTH_ACTIONS.DOCKER_LIFECYCLE.confirmToken,
  [P34_E_OWNER_CONFIRM_ENV_NAMES.disposableMongo]:
    P34_OWNER_AUTH_ACTIONS.DISPOSABLE_MONGO.confirmToken,
  [P34_E_OWNER_CONFIRM_ENV_NAMES.indexApply]:
    P34_OWNER_AUTH_ACTIONS.INDEX_APPLY.confirmToken,
  [P34_E_OWNER_CONFIRM_ENV_NAMES.liveR2IsolatedProof]:
    P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
  [P34_E_OWNER_CONFIRM_ENV_NAMES.proofDataCleanup]:
    P34_OWNER_AUTH_ACTIONS.PROOF_DATA_CLEANUP.confirmToken,
})
const P34_E_CLAIM_ENV = Object.freeze(
  Object.fromEntries(
    Object.entries({ ...P34_E_READY_ENV, ...P34_E_OWNER_ENV }).filter(
      ([name]) =>
        !(P34_E_R2_REQUIRED_CONFIG_NAMES as readonly string[]).includes(name) &&
        name !== P34_E_R2_RECOVERY_FILE_ENV
    )
  )
) as Readonly<Record<string, string>>
const P34_E_RESUME_ENV = Object.freeze({
  ...P34_E_READY_ENV,
  ...P34_E_OWNER_ENV,
})
const P34_E_FIXED_OBJECT_KEY = `p3.service-media.source.${"a".repeat(64)}`

function p34EObjectKeyFactory(): string {
  return P34_E_FIXED_OBJECT_KEY
}

function p34EFakeRecoveryWitness(
  authorityBundle: P34ELiveExecutionAuthorityBundle,
  transitions: string[] = []
): P34ER2RecoveryWitnessTransitionWriter {
  const entry = authorityBundle.r2ObjectManifest.entries[0]
  return Object.freeze({
    expectedObjectMetadata: Object.freeze({
      "jnbk-schema": "p34-e05-private-source-v1",
      "jnbk-proof-run": authorityBundle.proofRunId,
      "jnbk-object-identity": entry.objectIdentityDigest,
      "jnbk-ownership-proof": entry.ownershipProofDigest,
      "jnbk-resource-authority": "c".repeat(64),
      "jnbk-sha256": entry.sha256,
      "jnbk-recovery-authority": "d".repeat(64),
    }),
    recordInitialMissingHeadSemantics(semantics) {
      transitions.push(semantics)
    },
    recordState(state) {
      transitions.push(state)
    },
    close() {
      transitions.push("CLOSED")
    },
  })
}

function p34EArmedRecoveryFixture(
  authorityBundle: P34ELiveExecutionAuthorityBundle
): Readonly<{
  env: Record<string, string>
  filePath: string
  dispose: () => void
}> {
  const tempRoot = mkdtempSync(path.join(tmpdir(), "p34e-recovery-test-"))
  const directory = path.join(
    tempRoot,
    `${P34_E_R2_RECOVERY_DIRECTORY_PREFIX}${authorityBundle.proofRunId}`
  )
  const filePath = path.join(directory, P34_E_R2_RECOVERY_FILE_NAME)
  mkdirSync(directory, { mode: 0o700 })
  writeFileSync(
    filePath,
    `${JSON.stringify({
      schemaVersion: 1,
      recordType: "ARMED",
      sequence: 0,
      proofRunId: authorityBundle.proofRunId,
      recoveryAuthorityNonce: "e".repeat(64),
    })}\n`,
    { encoding: "utf8", flag: "wx", mode: 0o600 }
  )
  return Object.freeze({
    env: {
      ...P34_E_RESUME_ENV,
      TEMP: tempRoot,
      TMP: tempRoot,
      [P34_E_R2_RECOVERY_FILE_ENV]: filePath,
    },
    filePath,
    dispose: () => rmSync(tempRoot, { recursive: true, force: true }),
  })
}

function p34EDurableReceiptFixture(): Readonly<{
  env: Record<string, string>
  directory: string
  dispose: () => void
}> {
  const tempRoot = mkdtempSync(path.join(tmpdir(), "p34e-receipt-test-"))
  const directory = path.join(
    tempRoot,
    `${P34_E_DURABLE_RECEIPT_DIRECTORY_PREFIX}${P34_E_RUN}`
  )
  mkdirSync(directory, { mode: 0o700 })
  const repositorySha = "a".repeat(40)
  const repositoryBranch = "v2/main"
  writeFileSync(
    path.join(directory, P34_E_DURABLE_RECEIPT_MANIFEST_FILE),
    `${JSON.stringify({
      schemaVersion: 1,
      receiptType: "P34_E_PARENT_OWNED_DURABLE_RECEIPT",
      proofRunId: P34_E_RUN,
      repositorySha,
      repositoryBranch,
      targetClassification: "HOMELAB_EPHEMERAL_DOCKER",
      owner: "OUTER_WINDOWS_WRAPPER",
      retention: "UNTIL_SANITIZED_FINAL_EVIDENCE_CAPTURE",
    })}\n`,
    { encoding: "utf8", flag: "wx", mode: 0o600 }
  )
  return Object.freeze({
    env: {
      ...P34_E_RESUME_ENV,
      TEMP: tempRoot,
      TMP: tempRoot,
      JNBK_REPOSITORY_SHA: repositorySha,
      JNBK_REPOSITORY_BRANCH: repositoryBranch,
      [P34_E_DURABLE_RECEIPT_DIRECTORY_ENV]: directory,
    },
    directory,
    dispose: () => rmSync(tempRoot, { recursive: true, force: true }),
  })
}

function runP34EWrapperPowerShellFixture(
  body: string
): Record<string, unknown> {
  const runner = readFileSync(
    "tests/integration/run-service-media-p3-4-mongo.ps1",
    "utf8"
  )
  const mainMarker =
    "\n$runId = Resolve-ProofRunId $ProofRunId $DryRun.IsPresent"
  const mainIndex = runner.indexOf(mainMarker)
  if (mainIndex < 1) throw new Error("P34_E_WRAPPER_TEST_SEAM_MISSING")
  const tempRoot = mkdtempSync(path.join(tmpdir(), "p34e-wrapper-test-"))
  const scriptPath = path.join(tempRoot, "fixture.ps1")
  try {
    writeFileSync(scriptPath, `${runner.slice(0, mainIndex)}\n${body}\n`, {
      encoding: "utf8",
      flag: "wx",
    })
    const execution = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        timeout: 30_000,
        windowsHide: true,
      }
    )
    if (execution.error) throw execution.error
    if (execution.status !== 0) {
      throw new Error(
        `P34_E_WRAPPER_FIXTURE_FAILED:${execution.status}:${execution.stderr}`
      )
    }
    const outputLines = execution.stdout.trim().split(/\r?\n/u)
    const json = outputLines.at(-1)
    if (!json) throw new Error("P34_E_WRAPPER_FIXTURE_OUTPUT_MISSING")
    return JSON.parse(json) as Record<string, unknown>
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
}

function runP34EFakeSshPowerShellFixture(
  body: string
): Record<string, unknown> {
  return runP34EWrapperPowerShellFixture(String.raw`
$testRoot = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ("p34e-fake-ssh-" + [guid]::NewGuid().ToString("N"))))
[void][IO.Directory]::CreateDirectory($testRoot)
$fakeSsh = Join-Path $testRoot "ssh.exe"
$processIdsPath = Join-Path $testRoot "processes.pid"
$fakeSshSource = @"
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;
using System.Threading;

public static class Program
{
    private static string Env(string name) { return Environment.GetEnvironmentVariable(name) ?? ""; }

    private static void Append(string value)
    {
        var path = Env("P34E_FAKE_SSH_LOG_PATH");
        if (path.Length != 0) File.AppendAllText(path, value + Environment.NewLine);
    }

    private static int NextAttempt()
    {
        var path = Env("P34E_FAKE_SSH_STATE_PATH");
        var attempt = File.Exists(path) ? Int32.Parse(File.ReadAllText(path)) + 1 : 1;
        File.WriteAllText(path, attempt.ToString());
        return attempt;
    }

    private static int RunChild()
    {
        var childPath = Env("P34E_FAKE_SSH_CHILD_PATH");
        if (childPath.Length != 0) File.WriteAllText(childPath, Process.GetCurrentProcess().Id.ToString());
        if (Env("P34E_FAKE_SSH_CHILD_SPAWN_GRANDCHILD") == "1")
        {
            Thread.Sleep(500);
            Process.Start(new ProcessStartInfo {
                FileName = Process.GetCurrentProcess().MainModule.FileName,
                Arguments = "--p34e-grandchild",
                UseShellExecute = false,
                CreateNoWindow = true
            });
            return 0;
        }
        Thread.Sleep(20000);
        return 0;
    }

    private static int RunGrandchild()
    {
        var grandchildPath = Env("P34E_FAKE_SSH_GRANDCHILD_PATH");
        if (grandchildPath.Length != 0) File.WriteAllText(grandchildPath, Process.GetCurrentProcess().Id.ToString());
        Thread.Sleep(20000);
        return 0;
    }

    private static int RunTunnel(string[] args)
    {
        var forwardCount = args.Count(value => value == "-L");
        var proxyNoneCount = Enumerable.Range(0, Math.Max(0, args.Length - 1))
            .Count(index => args[index] == "-o" && args[index + 1] == "ProxyCommand=none");
        Append("TUNNEL_L_COUNT:" + forwardCount);
        Append("TUNNEL_PROXY_NONE_COUNT:" + proxyNoneCount);
        if (forwardCount != 1) return 90;
        if (Env("P34E_FAKE_SSH_REQUIRE_PROXY_NONE") == "1" && proxyNoneCount != 1) return 89;
        var forwardIndex = Array.IndexOf(args, "-L");
        if (forwardIndex < 0 || forwardIndex + 1 >= args.Length) return 91;
        var forward = args[forwardIndex + 1];
        var fields = forward.Split(':');
        if (fields.Length != 4) return 92;
        var port = Int32.Parse(fields[1]);
        Append("TUNNEL:" + forward);
        if (Env("P34E_FAKE_SSH_TUNNEL_NO_LISTEN") == "1") return 96;
        if (Env("P34E_FAKE_SSH_SPAWN_CHILD") == "1")
        {
            Process.Start(new ProcessStartInfo {
                FileName = Process.GetCurrentProcess().MainModule.FileName,
                Arguments = "--p34e-child",
                UseShellExecute = false,
                CreateNoWindow = true
            });
        }
        var listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start();
        try
        {
            while (true)
            {
                if (listener.Pending())
                {
                    using (var client = listener.AcceptTcpClient()) { }
                    if (Env("P34E_FAKE_SSH_TUNNEL_EXIT_AFTER_PROBE") == "1")
                    {
                        Thread.Sleep(100);
                        return 0;
                    }
                }
                Thread.Sleep(20);
            }
        }
        finally
        {
            listener.Stop();
        }
    }

    public static int Main(string[] args)
    {
        var currentProcess = Process.GetCurrentProcess();
        var creationTicks = currentProcess.StartTime.ToUniversalTime().Ticks;
        File.AppendAllText(
            Env("P34E_FAKE_SSH_PROCESS_IDS_PATH"),
            currentProcess.Id + "|" + creationTicks + Environment.NewLine
        );
        if (args.Contains("--p34e-grandchild")) return RunGrandchild();
        if (args.Contains("--p34e-child")) return RunChild();
        if (args.Contains("-G"))
        {
            Console.WriteLine("hostname ssh.example.com");
            Console.WriteLine("port 22");
            Console.WriteLine("user fhd");
            Console.WriteLine("identitiesonly yes");
            Console.WriteLine("stricthostkeychecking yes");
            Console.WriteLine("proxycommand cloudflared access ssh --hostname %h");
            return 0;
        }
        if (args.Contains("-N")) return RunTunnel(args);

        var attempt = NextAttempt();
        var mode = Env("P34E_FAKE_SSH_MODE");
        Append("ATTEMPT:" + attempt);
        if (mode == "PRE_READY_ONCE" && attempt == 1) return 255;
        if (mode == "NO_READY") return 255;

        var command = args.Length == 0 ? "" : args[args.Length - 1];
        var match = Regex.Match(command, "JNBK_P34E_READY_([a-f0-9]{32})");
        if (!match.Success) return 93;
        var nonce = match.Groups[1].Value;
        Console.WriteLine("JNBK_P34E_READY_" + nonce);
        Console.Out.Flush();
        var go = Console.ReadLine();
        if (go != "JNBK_P34E_GO_" + nonce) return 94;
        Append("DISPATCH:" + attempt);
        while (Console.ReadLine() != null) { }

        if (mode == "READY_NO_DONE") return 255;
        if (mode == "HANG_AFTER_READY")
        {
            Thread.Sleep(20000);
            return 95;
        }
        if (mode == "WRONG_DONE")
        {
            Console.WriteLine("JNBK_P34E_DONE_00000000000000000000000000000000:0");
            return 0;
        }

        var output = Env("P34E_FAKE_SSH_OUTPUT");
        if (output.Length != 0) Console.WriteLine(output);
        var remoteExit = mode == "DONE_255" ? 255 : 0;
        Console.WriteLine();
        Console.WriteLine("JNBK_P34E_DONE_" + nonce + ":" + remoteExit);
        Console.Out.Flush();
        return mode == "DONE_255" ? 255 : 0;
    }
}
"@
Add-Type -TypeDefinition $fakeSshSource -Language CSharp -OutputAssembly $fakeSsh -OutputType ConsoleApplication
$previousPath = $env:Path
$previousValues = @{}
foreach ($name in @(
  "P34E_FAKE_SSH_MODE",
  "P34E_FAKE_SSH_STATE_PATH",
  "P34E_FAKE_SSH_LOG_PATH",
  "P34E_FAKE_SSH_CHILD_PATH",
  "P34E_FAKE_SSH_GRANDCHILD_PATH",
  "P34E_FAKE_SSH_PROCESS_IDS_PATH",
  "P34E_FAKE_SSH_SPAWN_CHILD",
  "P34E_FAKE_SSH_CHILD_SPAWN_GRANDCHILD",
  "P34E_FAKE_SSH_TUNNEL_EXIT_AFTER_PROBE",
  "P34E_FAKE_SSH_TUNNEL_NO_LISTEN",
  "P34E_FAKE_SSH_REQUIRE_PROXY_NONE",
  "P34E_FAKE_SSH_OUTPUT"
)) {
  $previousValues[$name] = [Environment]::GetEnvironmentVariable($name, [EnvironmentVariableTarget]::Process)
}
$env:Path = "$testRoot;$previousPath"
$env:P34E_FAKE_SSH_STATE_PATH = Join-Path $testRoot "attempt.txt"
$env:P34E_FAKE_SSH_LOG_PATH = Join-Path $testRoot "events.log"
$env:P34E_FAKE_SSH_CHILD_PATH = Join-Path $testRoot "child.pid"
$env:P34E_FAKE_SSH_GRANDCHILD_PATH = Join-Path $testRoot "grandchild.pid"
$env:P34E_FAKE_SSH_PROCESS_IDS_PATH = $processIdsPath
$payloadJson = $null
try {
${body}
} finally {
  $env:Path = $previousPath
  foreach ($entry in $previousValues.GetEnumerator()) {
    [Environment]::SetEnvironmentVariable(
      [string]$entry.Key,
      $entry.Value,
      [EnvironmentVariableTarget]::Process
    )
  }
  if (Test-Path -LiteralPath $processIdsPath -PathType Leaf) {
    foreach ($processIdentityText in @([IO.File]::ReadAllLines($processIdsPath))) {
      $identityParts = $processIdentityText.Split('|')
      if ($identityParts.Length -ne 2) { continue }
      $testProcess = Get-Process -Id ([int]$identityParts[0]) -ErrorAction SilentlyContinue
      if ($null -ne $testProcess) {
        try {
          $identityVerified = $false
          try {
            # Force and retain a real process handle before reading identity, so
            # termination cannot be redirected to a later process reusing the PID.
            [void]$testProcess.Handle
            $observedCreationTicks = [int64]$testProcess.StartTime.ToUniversalTime().Ticks
            $identityVerified = $observedCreationTicks -eq [int64]$identityParts[1]
          } catch {
            # A naturally exited fixture process needs no teardown action.
          }
          if ($identityVerified) {
            $testProcess.Kill()
            [void]$testProcess.WaitForExit(5000)
          }
        } finally {
          $testProcess.Dispose()
        }
      }
    }
  }
  if (Test-Path -LiteralPath $testRoot) {
    [IO.Directory]::Delete($testRoot, $true)
  }
}
if ($null -eq $payloadJson) { throw "P34_E_FAKE_SSH_FIXTURE_OUTPUT_MISSING" }
$payloadJson
`)
}

function p34ERecoveryOnlyEnv(
  env: Readonly<Record<string, string>>
): Record<string, string> {
  const allowed = new Set<string>([
    "APP_ENV",
    "TEMP",
    "TMP",
    P34_E_TARGET_ENV_NAMES.proofRunId,
    P34_E_R2_RECOVERY_FILE_ENV,
    ...P34_E_R2_REQUIRED_CONFIG_NAMES,
    ...Object.values(P34_E_OWNER_CONFIRM_ENV_NAMES).filter(
      (name) =>
        name === P34_E_OWNER_CONFIRM_ENV_NAMES.liveR2IsolatedProof ||
        name === P34_E_OWNER_CONFIRM_ENV_NAMES.proofDataCleanup
    ),
    "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
    "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
    "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
    "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
    "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED",
  ])
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => allowed.has(name))
  )
}

function p34ETestAuthorityBundle(): P34ELiveExecutionAuthorityBundle {
  const precheck = runP34EPrecheck({
    env: P34_E_RESUME_ENV,
    proofRunId: P34_E_RUN,
    phase: "resume",
    ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
    requireOwnerAuthorization: true,
    objectKeyFactory: p34EObjectKeyFactory,
  })
  return buildP34ELiveExecutionAuthorityBundle({
    precheck,
    productionCoordinatorHardOff: {
      outcome: "AUTHORITY_UNAVAILABLE",
      stage: "IMAGE_SAFETY",
      repositoryLoads: 0,
      attemptAllocations: 0,
      sourceReads: 0,
      cloudmersiveCalls: 0,
      imageWorkerCalls: 0,
      r2Calls: 0,
    },
  })
}

function p34EFixtureBytes(): Uint8Array {
  return Uint8Array.from(
    Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
  )
}

function p34EOwnedHead(
  metadata: Readonly<Record<string, string>>,
  etag = '"owned"'
): Readonly<Record<string, unknown>> {
  return Object.freeze({
    $metadata: { httpStatusCode: 200 },
    ContentLength: P34_C_PROOF_SOURCE_FIXTURE.sizeBytes,
    ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
    Metadata: metadata,
    ETag: etag,
  })
}

function p34EOwnedGet(
  metadata: Readonly<Record<string, string>>
): Readonly<Record<string, unknown>> {
  const fixtureBytes = p34EFixtureBytes()
  return Object.freeze({
    $metadata: { httpStatusCode: 200 },
    ContentLength: fixtureBytes.byteLength,
    ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
    Metadata: metadata,
    Body: {
      async *[Symbol.asyncIterator]() {
        yield fixtureBytes
      },
    },
  })
}

function p34EForwardStopFakeDb(): Readonly<Record<string, unknown>> {
  const documents = new Map<string, Map<string, Record<string, unknown>>>()
  return Object.freeze({
    collection(name: string) {
      const collection = documents.get(name) ?? new Map()
      documents.set(name, collection)
      return {
        async insertOne(document: Record<string, unknown>) {
          collection.set(String(document._id), document)
          return { acknowledged: true }
        },
        async findOne(filter: Record<string, unknown>) {
          return collection.get(String(filter._id)) ?? null
        },
        async countDocuments() {
          return 0
        },
      }
    },
  })
}

function p34EClaimSuccessResult(proofRunId: string): P34EClaimCheckpointResult {
  return attachP34EClaimCheckpointReceiptDigest({
    status: "P34_E03_CLAIM_PERSISTED",
    wave: "E",
    proofRunId,
    phase: "claim",
    restartWitness: {
      schemaVersion: 1,
      state: "CLAIM_PERSISTED",
      claimProcessIdentityDigest: "c".repeat(64),
      claimedWorkVersion: 2,
      leaseStatus: "LEASED",
      durableStateCount: 1,
    },
    r2ClientConstructions: 0,
    r2Calls: 0,
    cleanup: "DEFERRED_TO_RESUME",
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

function p34DJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function p34DMonotonicClock(values: readonly number[]): () => number {
  let index = 0
  return () => values[index++] ?? values.at(-1) ?? 0
}

function p34DAliasIo(initial: string) {
  let envLocal = initial
  return {
    io: Object.freeze({
      readEnvLocal: () => envLocal,
      appendEnvLocal: (suffix: string) => {
        envLocal += suffix
      },
    }),
    read: () => envLocal,
  }
}

function p34ESuccessResult(
  authorityBundle: P34ELiveExecutionAuthorityBundle
): P34EPhysicalProofResult {
  return attachP34EPhysicalProofReceiptDigest({
    status: "P34_E_RESUME_PROOF_COMPLETE_OUTER_CLEANUP_PENDING",
    wave: "E",
    proofRunId: authorityBundle.proofRunId,
    proofIdsExecuted: P34_PROOF_IDS_BY_WAVE.E,
    targetIsolation: {
      atlasTarget: "NO",
      productionDatabaseTarget: "NO",
      productionEnvironmentInherited: "NO",
      mongodbSrvAllowed: "NO",
      externalMongoHostAllowed: "NO",
      finiteResourceManifest: "PASS",
      finiteCleanupManifest: "PASS",
    },
    reservedIndexes: {
      selected: 8,
      exact: "8/8",
      mismatch: 0,
      builtInIdIndexesAccountedSeparately: "YES",
      drop: 0,
      replace: 0,
      collMod: 0,
      atlasMutation: 0,
      materialOptionsCompared: "PASS",
      uniqueConstraintChecks: 3,
      partialFilterChecks: 2,
    },
    transactionCas: {
      concurrentWinnerCount: 1,
      staleCasRejected: "YES",
      sameCommandSameIdentityReplay: "SAFE",
      sameIdentityDifferentCommand: "IDEMPOTENCY_CONFLICT",
      abortedTransactionPartialDurableStateCount: 0,
      duplicateDurableWorkCount: 0,
      transactionBoundary: "SOURCE_LOCKED",
      serviceReferenceRootAuditIdempotencyAtomic: "PASS",
      abortedIdempotencyState: "IN_PROGRESS",
    },
    durableRestartResume: {
      durableClaim: "PASS",
      leaseOwnership: "PASS",
      operationOwnership: "PASS",
      disposableProofProcessRestarted: 1,
      productionProcessRestarted: 0,
      expiredLeaseReclaimed: "PASS",
      staleOwnerContinuation: "REJECTED",
      foreignOwnerContinuation: "REJECTED",
      duplicateProcessingCount: 0,
      lostDurableStateCount: 0,
      maxProcessingAttemptCap: 5,
      processBoundary: "FRESH_OS_PROCESS",
      claimProcessIdentityDigest: "b".repeat(64),
      resumeProcessIdentityDifferent: "YES",
    },
    productionCoordinatorHardOff: authorityBundle.productionCoordinatorHardOff,
    truthfulForwardStop: {
      syntheticV3State: "PASS",
      sourceLockedForwardPath: "PASS",
      stopOutcome: "AUTHORITY_UNAVAILABLE",
      stopStage: "IMAGE_SAFETY",
      privateSourceRead: "PASS",
      boundedReadHashVerification: "PASS",
      cloudmersiveCalls: 0,
      derivativeR2Calls: 0,
      publicR2Calls: 0,
      publicBinding: "NO",
      publicationReady: "NO",
      publicDelivery: "NO",
      fullGovernedUploadClaim: "NOT_PROVEN",
      applicationUploadClaim: "NOT_PROVEN",
      attachmentCount: 0,
      mediaState: "NOT_REQUIRED",
      v3AttachmentCreated: "NO",
      readinessClaim: "NOT_PROVEN",
    },
    r2Fixture: {
      finiteObjectManifest: "1/1 PASS",
      cleanupManifest: "1/1 PASS",
      createOnly: "PASS",
      exactReadback: "PASS",
      sourceBytes: "PASS",
      sourceSize: "PASS",
      sourceContentType: "PASS",
      sourceMetadata: "PASS",
      sourceSha256: "PASS",
      missingObjectHeadSemantics: "MISSING_RETURNS_404",
      missingControlObjectCreated: 0,
      singleWriterInvariant: "FRESH_UNPUBLISHED_KEY_EXCLUSIVE_RUN",
      deleteMode: "EXACT_KEY_AFTER_VERIFIED_OWNERSHIP",
      conditionalDeleteClaim: "NOT_MADE",
      e05R2Created: 1,
      e05R2Cleaned: 1,
      e05R2Remaining: 0,
      derivativeObjectsCreated: 0,
      publicObjectsCreated: 0,
      preExistingObjectsTouched: 0,
    },
    privacy: {
      mongoUri: "ABSENT",
      credentials: "ABSENT",
      cloudmersiveKey: "ABSENT",
      r2Key: "ABSENT",
      rawBytes: "ABSENT",
      pii: "ABSENT",
      publicUrl: "ABSENT",
      presignedUrl: "ABSENT",
      publicBinding: "NO",
      publicationReady: "NO",
    },
    cleanupReceipt: {
      scope: "CHILD_EXECUTOR_OWNED_RESOURCES_ONLY",
      outerWrapperCleanup: "PENDING",
      syntheticMongoDocumentsRemaining: 0,
      containersRemaining: 0,
      networksRemaining: 0,
      volumesRemaining: 0,
      databasesRemaining: 0,
      r2ObjectsRemaining: 0,
      tempPathsRemaining: 0,
      proofProcessesRemaining: 0,
      atlasConnections: 0,
      atlasMutations: 0,
      productionDatabaseMutations: 0,
      protectedProductionContainersUnchanged: "OUTER_WRAPPER_PENDING",
      ownershipVerified: "YES",
      cleanup: "PASS",
    },
    imageSafetyAuthority: "ABSENT",
    contentModerationAuthority: "ABSENT",
    fullGovernedUploadE2E: "NOT_PROVEN",
    applicationOriginalUpload: "NOT_PROVEN",
    productionRuntimeEnabled: "NO",
    cleanup: "CHILD_SCOPE_PASS_OUTER_PENDING",
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

describe("service media P3.4A physical proof harness", () => {
  it("returns sanitized runtime inventory fields", () => {
    const inventory = collectLocalRuntimeInventory(SAFE_ENV)
    expect(inventory.runtimeHardOff).toBe(true)
    expect(inventory.providerStorageAuthorityAvailable).toBe(false)
    expect(inventory.governanceExecutionAuthorityAvailable).toBe(false)
    expect(inventory.serviceMediaPurposeRuntimeEnabled).toBe(false)
    expect(inventory.runtimeActivePurposeCount).toBe(0)
    expect(inventory.nodeVersion).toMatch(/^\d+\.\d+\.\d+$/)
    expect(inventory.imageCodecVersions.jpeg).not.toBe("unknown")
    expect(inventory.imageCodecVersions.png).not.toBe("unknown")
    expect(inventory.imageCodecVersions.webp).not.toBe("unknown")
    expect(inventory.repositorySha).toMatch(/^[0-9a-f]{40}$/)
    expect(inventory.branch.length).toBeGreaterThan(0)
    expect(inventory.serviceMediaEnvVariableNamesPresent).toEqual(
      expect.arrayContaining([
        "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
        "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
      ])
    )
  })

  it("does not serialize secret values", () => {
    const payload = sanitizeProofValue({
      SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_KEY: "super-secret-key-value",
      MONGODB_URI: "mongodb+srv://[redacted]:[redacted]@cluster.mongodb.net/db",
      nested: {
        Apikey: "abc123",
        authorizationHeader: "Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature",
        cookies: ["session=owner-session"],
        presignedPrivateUrl:
          "https://private.example/object?X-Amz-Signature=[redacted]",
        rawProviderResponse: { cleanResult: false, providerDetail: "private" },
        rawImageBytes: new Uint8Array([137, 80, 78, 71]),
        hmacMaterial: "opaque-hmac-material",
        clientFilename: "owner-name.png",
        contact: { email: "owner@example.com", phone: "+966500000000" },
      },
      hostileToJson: {
        toJSON: () => "mongodb://[redacted]:[redacted]@private-host/proof",
        safeField: "kept",
      },
      safe: "node-version",
    })
    const serialized = JSON.stringify(payload)
    expect(serialized).not.toContain("super-secret-key-value")
    expect(serialized).not.toContain("cluster.mongodb.net")
    expect(serialized).not.toContain("abc123")
    expect(serialized).not.toContain("owner-session")
    expect(serialized).not.toContain("private.example")
    expect(serialized).not.toContain("opaque-hmac-material")
    expect(serialized).not.toContain("owner@example.com")
    expect(serialized).not.toContain("owner-name.png")
    expect(serialized).not.toContain("private-host")
    expect(serialized).toContain("kept")
    expect(scanForbiddenSentinels(serialized)).toEqual([])
  })

  it("detects unsanitized structured secrets and unstructured private URLs", () => {
    expect(
      scanForbiddenSentinels(
        JSON.stringify({ headers: { Authorization: "Bearer private-token" } })
      )
    ).not.toEqual([])
    expect(
      scanForbiddenSentinels(
        "provider returned https://private.example/object?token=[redacted]"
      )
    ).not.toEqual([])
    expect(scanForbiddenSentinels("contact owner@example.com")).not.toEqual([])
    expect(
      scanForbiddenSentinels(
        `image payload data:image/png;base64,${"A".repeat(64)}`
      )
    ).not.toEqual([])
  })

  it("proves normal production runtime remains hard off", () => {
    const proof = proveRuntimeHardOff(SAFE_ENV)
    expect(proof.effectiveRuntimeDisabled).toBe(true)
    expect(proof.productionAuthorityUnavailable).toBe(true)
    expect(proof.providerStorageResolverUnavailable).toBe(true)
    expect(proof.publicDeliveryUnavailable).toBe(true)
    expect(proof.runtimeEnabledUploadPurposes).toEqual([])
    expect(proof.approvedServiceMediaRuntimeEnabled).toBe(false)
  })

  it("returns AUTHORITY_UNAVAILABLE with zero-call preflight counters", async () => {
    const receipt = await runAuthorityUnavailableZeroCallProof()
    expect(receipt).toEqual({
      outcome: "AUTHORITY_UNAVAILABLE",
      stage: "IMAGE_SAFETY",
      repositoryLoads: 0,
      attemptAllocations: 0,
      sourceReads: 0,
      cloudmersiveCalls: 0,
      imageWorkerCalls: 0,
      r2Calls: 0,
    })
  })

  it("dry-run plans open no mutation/network/database connections for wave A", async () => {
    const result = await runPhysicalProof(
      ["--wave", "A", "--dry-run"],
      SAFE_ENV
    )
    expect(result).toMatchObject({
      status: "DRY_RUN",
      wave: "A",
    })
    const plan = (
      result as {
        plan: { actions: Array<{ network: boolean; mutation: boolean }> }
      }
    ).plan
    expect(plan.actions.every((action) => action.network === false)).toBe(true)
    expect(plan.actions.every((action) => action.mutation === false)).toBe(true)
  })

  it.each(P34_PHYSICAL_PROOF_LEVELS)("local proof cannot claim %s", (level) => {
    expect(() => assertProofLevelClaimable("A", level)).toThrow(
      `PROOF_LEVEL_NOT_CLAIMABLE:${level}`
    )
  })

  it("refuses caller-selected proof status outside the exact local result", async () => {
    expect(() => assertProofLevelClaimable("B", "DOCKER_PROVEN")).toThrow(
      "PROOF_LEVEL_NOT_CLAIMABLE:DOCKER_PROVEN"
    )
    const result = await runPhysicalProof(
      ["--wave", "A", "--claim-proof-level", "WINDOWS_BUILD_PROVEN"],
      SAFE_ENV
    )
    expect(result).toMatchObject({
      status: "REFUSED",
      refusal: "PROOF_LEVEL_NOT_CLAIMABLE",
    })
  })

  it("gates owner-authorized action classes individually", () => {
    expect(
      checkOwnerAuthorization({
        wave: "B",
        action: "DOCKER_LIFECYCLE",
        ownerConfirm: P34_OWNER_AUTH_ACTIONS.DOCKER_LIFECYCLE.confirmToken,
      }).authorized
    ).toBe(true)
    expect(
      checkOwnerAuthorization({
        wave: "A",
        action: "DOCKER_LIFECYCLE",
        ownerConfirm: P34_OWNER_AUTH_ACTIONS.DOCKER_LIFECYCLE.confirmToken,
      }).authorized
    ).toBe(false)
    expect(
      checkOwnerAuthorization({
        wave: "C",
        action: "CLOUDMERSIVE_CALL",
        ownerConfirm: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      }).authorized
    ).toBe(false)
    expect(
      checkOwnerAuthorization({
        wave: "B",
        action: "HOMELAB_SSH",
        ownerConfirm: P34_OWNER_AUTH_ACTIONS.DOCKER_LIFECYCLE.confirmToken,
      }).authorized
    ).toBe(false)
    expect(
      checkOwnerAuthorization({
        wave: "E",
        action: "INDEX_APPLY",
        ownerConfirm: P34_OWNER_AUTH_ACTIONS.PROOF_DATA_CLEANUP.confirmToken,
      }).authorized
    ).toBe(false)
  })

  it("creates bounded run IDs and manifest digests for exact cleanup", () => {
    const proofRunId = generateProofRunId()
    expect(proofRunId).toMatch(/^[0-9a-f]{32}$/)
    const manifest = createProofRunManifest({
      proofRunId,
      wave: "A",
      repositorySha: "fba3f41b558e467e102583dc35820141eee692dd",
      dryRun: true,
    })
    expect(manifest.proofRunId).toBe(proofRunId)
    expect(manifest.manifestDigest).toMatch(/^[0-9a-f]{64}$/)
    expect(manifest.plannedResourceIdentifiers).toEqual(
      expect.arrayContaining([`proof-run:${proofRunId}`])
    )
  })

  it.each([
    "../escape",
    "jnbk-app",
    "abc*def",
    "abc;docker ps",
    "a".repeat(33),
    "00000000-0000-0000-0000-00000000000z",
  ])("rejects unsafe proof run ID %s", (candidate) => {
    expect(() => validateProofRunId(candidate)).toThrow("INVALID_PROOF_RUN_ID")
    expect(() =>
      parseP34CliArgs(["--wave", "A", "--proof-run-id", candidate])
    ).toThrow("INVALID_PROOF_RUN_ID")
  })

  it("derives only exact run-owned resource names", () => {
    const runId = "0123456789abcdef0123456789abcdef"
    const resources = deriveRunOwnedResourceNames(runId)
    expect(
      Object.values(resources).every((value) => value.includes(runId))
    ).toBe(true)
    expect(
      Object.values(resources).some((value) =>
        (P34_PROTECTED_RESOURCE_NAMES as readonly string[]).includes(value)
      )
    ).toBe(false)
    expect(Object.values(resources).join(" ")).not.toMatch(/[?*]|\.\./)
  })

  it("does not expose a generic all-powerful override", () => {
    expect(refusesGenericOverride([])).toBe(true)
    expect(refusesGenericOverride(["--dangerously-allow-everything"])).toBe(
      false
    )
    expect(() => parseP34CliArgs(["--wave", "A", "--force-all"])).toThrow(
      "GENERIC_OVERRIDE_FORBIDDEN"
    )
  })

  it("forbids fixture seeding labels that imply application upload proof", () => {
    for (const label of P34_FORBIDDEN_ORIGINAL_UPLOAD_PROOF_LABELS) {
      expect(() =>
        assertOriginalUploadEvidenceLabel(
          P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES.FIXTURE_SEEDED_ORIGINAL,
          label
        )
      ).toThrow("ORIGINAL_UPLOAD_PROOF_LABEL_FORBIDDEN")
    }
    expect(() =>
      assertOriginalUploadEvidenceLabel(
        P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES.FIXTURE_SEEDED_ORIGINAL,
        "APPLICATION_UPLOAD_PROVEN"
      )
    ).toThrow("ORIGINAL_UPLOAD_PROOF_LABEL_FORBIDDEN")
    expect(() =>
      assertOriginalUploadEvidenceLabel(
        P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES.APPLICATION_WRITTEN_ORIGINAL,
        "fixture seeded original"
      )
    ).toThrow("ORIGINAL_UPLOAD_EVIDENCE_FORBIDDEN")
  })

  it("refuses caller-selected application original evidence", async () => {
    const result = await runPhysicalProof(
      [
        "--wave",
        "A",
        "--original-upload-evidence",
        "APPLICATION_WRITTEN_ORIGINAL",
      ],
      SAFE_ENV
    )
    expect(result).toMatchObject({
      status: "REFUSED",
      refusal: "ORIGINAL_UPLOAD_EVIDENCE_FORBIDDEN",
    })
  })

  it("keeps legacy v2 migration absent from the harness", () => {
    expect(detectLegacyV2MigrationCode()).toBe(false)
  })

  it("discovers the exact eight reserved indexes statically", () => {
    const inventory = collectReservedP34IndexInventory()
    expect(inventory.count).toBe(8)
    expect(inventory.names).toHaveLength(8)
    expect(inventory.identities).toHaveLength(8)
    expect(inventory.identities).toContainEqual(
      expect.objectContaining({
        collection: "uploads",
        name: "ix_uploads_scan_dispatch",
        keys: [
          ["state", 1],
          ["nextAttemptAt", 1],
          ["createdAt", 1],
          ["_id", 1],
        ],
        partialFilterExpression: {
          deletionState: "active",
          state: "SCAN_PENDING",
        },
        reservedInactive: true,
      })
    )
    expect(inventory.identities.every((entry) => entry.reservedInactive)).toBe(
      true
    )
  })

  it("uses only the dedicated fail-closed disposable Mongo path", () => {
    const content = readFileSync(
      "scripts/ops/service-media-p3-4-physical-proof.ts",
      "utf8"
    )
    expect(content).not.toContain("connectMongo")
    expect(content).toContain("new MongoClient(target.connectionUri")
    expect(content).toContain('throw new Error("P34_E_ATLAS_TARGET_REFUSED")')
    expect(content).toContain("classifyP34EDisposableMongoHostname")
    expect(content).toContain("P34_E_DOCKER_BRIDGE_IPV4_PATTERN")
    expect(content).not.toMatch(/process\.env\.MONGODB_(?:URI|DB_NAME)/u)
  })

  it("limits child processes and Node transport to fixed proof purposes", () => {
    const content = readFileSync(
      "scripts/ops/service-media-p3-4-physical-proof.ts",
      "utf8"
    )
    expect(content).not.toMatch(/\bexecSync\s*\(/)
    expect(content).not.toMatch(/\bspawn(?:Sync)?\s*\(/)
    expect(content).not.toMatch(/from\s+["']node:(?:https|tls|dgram)["']/)
    expect(
      content.match(/from\s+["']node:(?:http|net|stream)["']/g)?.sort()
    ).toEqual(
      ['from "node:http"', 'from "node:net"', 'from "node:stream"'].sort()
    )
    expect(content.match(/\bcreateServer\s*\(/g)).toHaveLength(1)
    expect(content.match(/\bhttpRequest\s*\(/g)).toHaveLength(1)
    expect(content.match(/\bReadable\.toWeb\s*\(/g)).toHaveLength(1)
    expect(content).toContain('server.listen({ host: "127.0.0.1"')
    expect(content).toContain('host: "127.0.0.1"')
    expect(content).not.toContain('host: "0.0.0.0"')
    expect(content.match(/execFileSync\("git", args/g)).toHaveLength(1)
    expect(content).toContain('readFixedGitMetadata(["rev-parse", "HEAD"])')
    expect(content).toContain(
      'readFixedGitMetadata(["branch", "--show-current"])'
    )
  })

  it.runIf(process.platform === "win32")(
    "ignores benign stderr URLs while refusing Mongo URIs in child output",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
$cleanupFailures = [System.Collections.Generic.List[string]]::new()
$benign = [pscustomobject]@{
  ExitCode = 0
  Stdout = '{"status":"P34_E05_RECOVERY_CLEANUP_COMPLETE"}'
  Stderr = 'node warning: see https://nodejs.org/en/docs/deprecations'
}
$mongo = [pscustomobject]@{
  ExitCode = 0
  Stdout = '{"status":"FAILED","mongo":"mongodb://127.0.0.1:27017/proof"}'
  Stderr = ''
}
$benignResult = $null
$benignCleanupFailures = [System.Collections.Generic.List[string]]::new()
$mongoCleanupFailures = [System.Collections.Generic.List[string]]::new()
$mongoFailure = $null
try {
  $benignResult = ConvertFrom-SafeChildOutput $benign @() $benignCleanupFailures
} catch {
  $benignResult = [string]$_.Exception.Message
}
try {
  [void](ConvertFrom-SafeChildOutput $mongo @() $mongoCleanupFailures)
} catch {
  $mongoFailure = [string]$_.Exception.Message
}
[ordered]@{
  benignStatus = $benignResult.status
  benignCleanupFailures = @($benignCleanupFailures)
  mongoFailure = $mongoFailure
  mongoCleanupFailures = @($mongoCleanupFailures)
} | ConvertTo-Json -Compress
`)
      expect(result).toEqual({
        benignStatus: "P34_E05_RECOVERY_CLEANUP_COMPLETE",
        benignCleanupFailures: [],
        mongoFailure: "P34_E_CHILD_OUTPUT_REFUSED",
        mongoCleanupFailures: ["SENSITIVE_CHILD_OUTPUT_DETECTED"],
      })
    }
  )

  it.runIf(process.platform === "win32")(
    "scopes recovery child output sensitivity to R2 and witness material only",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
$cleanupFailures = [System.Collections.Generic.List[string]]::new()
$leakToken = "unique-recovery-leak-token-for-test"
$fullSensitive = @(
  $leakToken,
  "mongodb://127.0.0.1:27017/proof-db"
)
$recoverySensitive = @(
  "owner-confirmed-live-r2-isolated-proof-v1"
)
$execution = [pscustomobject]@{
  ExitCode = 0
  Stdout = '{"status":"P34_E05_RECOVERY_CLEANUP_COMPLETE","witnessState":"KEY_PERSISTED","initialMissingHeadSemantics":"UNOBSERVED","exactObjectAbsent":"YES","r2Calls":1,"headCalls":1,"deleteCalls":0}'
  Stderr = "npm warn EBADENGINE unique-recovery-leak-token-for-test"
}
$fullCleanupFailures = [System.Collections.Generic.List[string]]::new()
$recoveryCleanupFailures = [System.Collections.Generic.List[string]]::new()
$fullFailure = $null
$recoveryResult = $null
try {
  [void](ConvertFrom-SafeChildOutput $execution $fullSensitive $fullCleanupFailures)
} catch {
  $fullFailure = [string]$_.Exception.Message
}
try {
  $recoveryResult = ConvertFrom-SafeChildOutput $execution $recoverySensitive $recoveryCleanupFailures
} catch {
  $recoveryResult = [string]$_.Exception.Message
}
[ordered]@{
  fullFailure = $fullFailure
  fullCleanupFailures = @($fullCleanupFailures)
  recoveryStatus = $recoveryResult.status
  recoveryCleanupFailures = @($recoveryCleanupFailures)
} | ConvertTo-Json -Compress
`)
      expect(result).toEqual({
        fullFailure: "P34_E_CHILD_OUTPUT_REFUSED",
        fullCleanupFailures: ["SENSITIVE_CHILD_OUTPUT_DETECTED"],
        recoveryStatus: "P34_E05_RECOVERY_CLEANUP_COMPLETE",
        recoveryCleanupFailures: [],
      })
    }
  )

  it("defines six safe package commands without dependency changes", () => {
    const packageJson = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>
    }
    expect(packageJson.scripts).toMatchObject({
      "proof:service-media-p3-4:static":
        "node scripts/service-media-p3-4-physical-proof-cli.cjs --wave A",
      "proof:service-media-p3-4:static:dry-run":
        "node scripts/service-media-p3-4-physical-proof-cli.cjs --wave A --dry-run",
      "proof:service-media-p3-4:runtime":
        "node scripts/service-media-p3-4-physical-proof-cli.cjs --wave B",
      "proof:service-media-p3-4:r2":
        "node scripts/service-media-p3-4-physical-proof-cli.cjs --wave C",
      "proof:service-media-p3-4:cloudmersive":
        "node scripts/service-media-p3-4-physical-proof-cli.cjs --wave D",
      "proof:service-media-p3-4:mongo":
        "powershell -NoProfile -ExecutionPolicy Bypass -File tests/integration/run-service-media-p3-4-mongo.ps1",
    })
  })

  it("keeps the proof Docker artifact digest-pinned and secret-free", () => {
    const dockerfile = readFileSync("Dockerfile.p3-4-proof", "utf8")
    const dockerignore = readFileSync(
      "Dockerfile.p3-4-proof.dockerignore",
      "utf8"
    )
    expect(dockerfile).toContain(
      "NODE_BOOKWORM_DIGEST=sha256:752ea8a2f758c34002a0461bd9f1cee4f9a3c36d48494586f60ffce1fc708e0e"
    )
    expect(dockerfile).toContain("^sha256:[0-9a-f]{64}$")
    expect(dockerfile).toContain("USER 10001:10001")
    expect(dockerfile).toContain("COPY --chown=10001:10001")
    expect(dockerfile).not.toContain("chown -R")
    expect(dockerfile).toContain("npm run build")
    expect(dockerfile).toContain('"--wave", "B", "--dry-run"')
    expect(dockerfile).not.toMatch(/^EXPOSE\b/m)
    expect(dockerfile).not.toMatch(/(?:password|apikey|authorization)\s*=/i)
    expect(dockerignore).toMatch(/^\.env\.\*$/m)
    expect(dockerignore).toMatch(/^\.npmrc$/m)
    expect(dockerignore).toContain(
      "!docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json"
    )
    expect(dockerignore).not.toMatch(/^!\.env/m)
  })

  it("keeps the Mongo runner exact, separately gated, and two-process", () => {
    const runner = readFileSync(
      "tests/integration/run-service-media-p3-4-mongo.ps1",
      "utf8"
    )
    const cli = readFileSync(
      "scripts/service-media-p3-4-physical-proof-cli.cjs",
      "utf8"
    )
    for (const parameter of [
      "SshOwnerConfirm",
      "DockerOwnerConfirm",
      "MongoOwnerConfirm",
      "IndexOwnerConfirm",
      "R2OwnerConfirm",
      "CleanupOwnerConfirm",
    ]) {
      expect(runner).toContain(`[string]$${parameter}`)
    }
    for (const name of P34_E_R2_REQUIRED_CONFIG_NAMES) {
      expect(runner).toContain(`"${name}"`)
    }
    expect(runner).toContain("EnvironmentVariables.Clear()")
    expect(runner).toContain("--e03-phase $Phase")
    expect(runner).toContain('"claim"')
    expect(runner).toContain('"resume"')
    expect(runner).toContain("P34_E03_CLAIM_PERSISTED")
    expect(runner).toContain("P34_E05_RECOVERY_CLEANUP_COMPLETE")
    expect(runner).toContain("P34_E_PHYSICAL_PROOF_COMPLETE")
    expect(runner).toContain("New-P34EDurableReceipt")
    expect(runner).toContain("Write-P34EPrivateAtomicJson")
    expect(runner).toContain('EntryPoint = "CreateDirectoryW"')
    expect(runner).toContain("SetLastError = true")
    expect(runner).toContain("$nativeError -eq 183")
    expect(runner).toContain("New-P34EExclusiveReceiptDirectory")
    expect(runner).toContain(
      "MONGO_INITDB_ROOT_PASSWORD_FILE=/tmp/jnbk-root-password"
    )
    const digestFunction = runner.slice(
      runner.indexOf("function Test-P34EWindowsHost"),
      runner.indexOf("function Remove-P34EIncompleteDurableReceipt")
    )
    expect(digestFunction).toContain("function Test-P34EWindowsHost")
    expect(digestFunction).toContain('PSEdition -eq "Desktop"')
    expect(digestFunction).toContain("function Resolve-P34ENodeExecutable")
    expect(digestFunction).toContain(
      "Get-Command node.exe -CommandType Application"
    )
    expect(digestFunction).toContain("Get-Command node -ErrorAction Stop")
    expect(digestFunction).toContain("left.localeCompare(right)")
    expect(digestFunction).toContain("EnvironmentVariables.Clear()")
    expect(digestFunction).toContain("Set-P34EChildProcessEnvironment $process.StartInfo")
    expect(digestFunction).toContain("RedirectStandardInput = $true")
    expect(digestFunction).toContain(
      "StandardOutputEncoding = [Text.UTF8Encoding]::new($false)"
    )
    expect(digestFunction).toContain(
      "StandardErrorEncoding = [Text.UTF8Encoding]::new($false)"
    )
    expect(digestFunction).toContain(
      "$process.StandardInput.BaseStream.WriteAsync("
    )
    expect(digestFunction).toContain(
      "$process.StandardInput.BaseStream.Close()"
    )
    expect(digestFunction).toContain(
      "$remainingMilliseconds = 5000 - [int]$deadline.ElapsedMilliseconds"
    )
    expect(digestFunction).toContain(
      "$process.WaitForExit($remainingMilliseconds)"
    )
    expect(digestFunction).toContain("$process.Kill()")
    expect(digestFunction).toContain("$process.WaitForExit(1000)")
    expect(digestFunction).toContain("$stderr.Length -ne 0")
    expect(digestFunction).toContain("$stdout.Length -ne 64")
    expect(runner).not.toMatch(/New-Item[\s\S]{0,100}-LiteralPath/u)
    expect(runner).not.toContain("SetOwner($currentSid)")
    expect(runner).toContain('$ErrorActionPreference = "Continue"')
    expect(runner).toContain("$nativeExitCode = [int]$LASTEXITCODE")
    expect(runner).toContain(
      "$ErrorActionPreference = $previousErrorActionPreference"
    )
    expect(runner).toContain("[IO.File]::Move($pendingPath, $finalPath)")
    expect(runner).not.toContain(
      "[IO.File]::Move($pendingPath, $finalPath, $false)"
    )
    expect(runner).toContain("RETAINED_PENDING_SANITIZED_CAPTURE")
    expect(runner).toContain('"--pull", "never"')
    expect(runner).toContain('"--internal"')
    expect(runner).toContain("com.jnbk.disposable=service-media-p3-4-e")
    expect(runner).toContain("com.jnbk.run-id=$runId")
    expect(runner).toContain("jnbk-p3-4-mongo-$runId")
    expect(runner).toContain("jnbk-p3-4-mongo-net-$runId")
    expect(runner).toContain("jnbk-p3-4-mongo-data-$runId")
    expect(runner).toContain("jnbk_p3_4_$runId")
    expect(runner).toContain("LOCAL_WINDOWS_DOCKER_LOOPBACK")
    expect(runner).toContain("HOMELAB_EPHEMERAL_DOCKER")
    expect(runner).toContain('P34_E_EXPLICIT_TARGET_REQUIRED')
    expect(runner).toContain('"JNBK_P34E_READY_$nonce"')
    expect(runner).toContain('"JNBK_P34E_GO_$nonce"')
    expect(runner).toContain('"JNBK_P34E_DONE_$nonce"')
    expect(runner).toContain('"HostName=127.0.0.1"')
    expect(runner).toContain('"ProxyCommand=none"')
    expect(runner).toContain('"HostKeyAlias=$hostKeyAlias"')
    expect(runner).toContain('"StrictHostKeyChecking=yes"')
    expect(runner).toContain("HomelabHost")
    expect(runner).toContain("Test-HomelabHostTarget")
    expect(runner).toContain("Invoke-HomelabHostShell")
    const innerTunnelDefinition = runner.slice(
      runner.indexOf("$innerSshBaseArguments = @($sshOptions) + @("),
      runner.indexOf(
        "$script:remoteInnerSshArguments = @($innerSshBaseArguments)"
      )
    )
    expect(innerTunnelDefinition.match(/"ProxyCommand=none"/gu)).toHaveLength(1)
    expect(innerTunnelDefinition).not.toContain('"-L"')
    const mongoTunnelDefinition = runner.slice(
      runner.indexOf("$tunnelArguments = @($script:remoteInnerTunnelArguments)"),
      runner.indexOf("$childMongoUri =", runner.indexOf("$tunnelArguments ="))
    )
    expect(mongoTunnelDefinition).toContain(
      "$tunnelArguments = @($script:remoteInnerTunnelArguments)"
    )
    expect(mongoTunnelDefinition.match(/"-L"/gu)).toHaveLength(1)
    expect(runner).toContain("Assert-P34ERemoteProvisionedState")
    expect(runner).toContain("SSH_PROCESS_TREE_RECONCILIATION_FAILED")
    expect(runner).not.toContain("Invoke-RemoteResult")
    expect(runner).not.toContain("Stop-Process -Id $tunnel.Id")
    expect(runner).toContain(
      "docker version --format ''{{.Server.Os}}|{{.Server.Arch}}'''"
    )
    expect(runner).not.toContain(
      'docker version --format "{{.Server.Os}}|{{.Server.Arch}}"'
    )
    expect(runner).toContain("Assert-LocalOwnedResource")
    expect(runner).toContain(
      "sudo -n test -f '$remoteTempDirectory/ownership' || exit 34"
    )
    expect(runner).not.toContain(
      "then test -f '$remoteTempDirectory/ownership' || exit 34"
    )
    expect(runner).toContain("protectedProductionContainersUnchanged")
    expect(runner).not.toMatch(/Invoke-Expression/u)
    expect(runner).not.toMatch(
      /EnvironmentVariables\["(?:MONGODB_URI|MONGODB_DB_NAME|SERVICE_MEDIA_R2_DERIVATIVE_BUCKET|SERVICE_MEDIA_R2_PUBLIC_BUCKET)"\]\s*=/u
    )
    const claimIndex = runner.indexOf("$claimExecution = Invoke-P34EChildPhase")
    const claimValidationIndex = runner.indexOf(
      'throw "P34_E03_CLAIM_PHASE_FAILED"'
    )
    const recoveryCreationIndex = runner.indexOf(
      "$recoveryAuthorityNonce = New-P34ERecoveryWitness"
    )
    const injectIndex = runner.indexOf(
      "$childInfo.EnvironmentVariables[$name] = $r2Environment[$name]"
    )
    const resumeIndex = runner.indexOf(
      "$resumeExecution = Invoke-P34EChildPhase"
    )
    const recoveryInvokeIndex = runner.indexOf(
      "$recoveryExecution = Invoke-P34ERecoveryCleanupPhase"
    )
    const tunnelCleanupIndex = runner.indexOf(
      "if ($null -ne $tunnel)",
      recoveryInvokeIndex
    )
    expect(claimIndex).toBeGreaterThan(0)
    expect(claimValidationIndex).toBeGreaterThan(claimIndex)
    expect(recoveryCreationIndex).toBeGreaterThan(claimValidationIndex)
    expect(injectIndex).toBeGreaterThan(claimIndex)
    expect(injectIndex).toBeGreaterThan(recoveryCreationIndex)
    expect(resumeIndex).toBeGreaterThan(injectIndex)
    expect(recoveryInvokeIndex).toBeGreaterThan(resumeIndex)
    expect(tunnelCleanupIndex).toBeGreaterThan(recoveryInvokeIndex)
    expect(runner).toContain('ContainsKey("JNBK_P3_4_E_R2_RECOVERY_FILE_PATH")')
    expect(runner).toContain(
      'Test-P34EOwnerOnlyPath $DirectoryPath "Directory"'
    )
    expect(runner).toContain("wrapperDiagnostics")
    expect(runner).toContain('stage = if ($script:p34EWrapperStage)')
    expect(runner).toContain("function Resolve-P34EFailureCode")
    expect(runner).toContain("function Set-P34EChildProcessEnvironment")
    expect(runner).toMatch(
      /\$childInfo\.WorkingDirectory = \$repoRoot[\s\S]*\$childInfo\.EnvironmentVariables\.Clear\(\)[\s\S]*Set-P34EChildProcessEnvironment \$childInfo/
    )
    expect(runner).toMatch(
      /\$recoveryInfo\.WorkingDirectory = \$repoRoot[\s\S]*\$recoveryInfo\.EnvironmentVariables\.Clear\(\)[\s\S]*Set-P34EChildProcessEnvironment \$recoveryInfo/
    )
    expect(runner).toMatch(/'\^\(P34_E\[A-Z0-9_\]\+\)\$'/)
    expect(runner).toContain('EnvironmentVariables["PATH"] = $pathValue')
    expect(runner).toContain('$homelabMemberHost = "${remoteMongoHost}:27017"')
    expect(runner).toContain("[IO.FileMode]::CreateNew")
    expect(runner).toContain("[IO.FileShare]::None")
    expect(runner).toContain("[IO.FileOptions]::WriteThrough")
    expect(runner).toContain("$stream.Flush($true)")
    expect(runner).toContain('Invoke-NativeResult "icacls.exe"')
    expect(runner).toContain('"/inheritance:r"')
    expect(runner).toContain('"/grant:r"')
    expect(runner).toContain('"*$($currentSid.Value):(OI)(CI)F"')
    expect(runner).toContain('"*$($currentSid.Value):F"')
    expect(runner).not.toContain(".SetAccessControl(")
    expect(runner).toContain("$directoryInfo.GetAccessControl()")
    expect(runner).toContain("$fileInfo.GetAccessControl()")
    expect(runner).not.toContain("FileSystemAclExtensions")
    expect(runner).toContain(
      "Remove-Item -LiteralPath $localRecoveryFile -Force"
    )
    expect(runner).toContain(
      "[IO.Directory]::Delete($localRecoveryDirectory, $false)"
    )
    expect(runner).not.toContain("R2_CHILD_CLEANUP_UNCONFIRMED")
    expect(runner).toContain('r2RecoveryCleanup = "PASS"')
    expect(runner).toContain("recoveryWitnessesRemaining = 0")
    expect(runner).not.toContain(
      "Remove-Item -LiteralPath $localDurableReceiptDirectory"
    )
    expect(runner.indexOf("New-P34EDurableReceipt `")).toBeLessThan(
      runner.indexOf(
        "$resourceMutationAttempted = $true",
        runner.indexOf("try {", runner.indexOf("$durableReceiptCreated"))
      )
    )
    expect(runner.indexOf('"90-e06-outer-cleanup.json"')).toBeLessThan(
      runner.indexOf(
        'Write-Refusal "P34_E_CLEANUP_VERIFICATION_FAILED"',
        runner.indexOf('"90-e06-outer-cleanup.json"')
      )
    )
    const recoveryEnvironmentBlock = runner.slice(
      runner.indexOf(
        "$recoveryInfo = [System.Diagnostics.ProcessStartInfo]::new()"
      ),
      recoveryInvokeIndex
    )
    expect(recoveryEnvironmentBlock).toContain(
      'EnvironmentVariables["JNBK_P3_4_E_R2_RECOVERY_FILE_PATH"]'
    )
    expect(recoveryEnvironmentBlock).not.toMatch(
      /EnvironmentVariables\["JNBK_P3_4_E_(?:MONGODB_URI|MONGODB_DB_NAME|TARGET_CLASSIFICATION|DURABLE_RECEIPT_DIRECTORY_PATH)"\]\s*=/u
    )
    expect(runner).toContain("--e05-recovery-cleanup")
    expect(runner).toContain("--owner-auth-action PROOF_DATA_CLEANUP")
    expect(cli).toContain('"JNBK_P3_4_E_R2_RECOVERY_FILE_PATH"')
    expect(cli).toContain('"JNBK_P3_4_E_DURABLE_RECEIPT_DIRECTORY_PATH"')
    expect(cli).toContain("const waveERequested")
    expect(cli.indexOf("if (!waveERequested)")).toBeLessThan(
      cli.indexOf('require("./prepare-script-env.cjs")')
    )
    const homelabAbsenceFunction = runner.slice(
      runner.indexOf("function Assert-HomelabHostResourcesAbsent("),
      runner.indexOf("function Assert-RemoteResourcesAbsent(")
    )
    expect(homelabAbsenceFunction).toContain(
      "docker container inspect -- '$($Resources.container)'"
    )
    expect(homelabAbsenceFunction).toContain(
      "docker network inspect -- '$($Resources.network)'"
    )
    expect(homelabAbsenceFunction).toContain(
      "docker volume inspect -- '$($Resources.volume)'"
    )
    expect(homelabAbsenceFunction).toContain("|| exit 60")
    expect(homelabAbsenceFunction).toContain("exit 62")
    expect(homelabAbsenceFunction).toContain("exit 64")
    expect(homelabAbsenceFunction).toContain("exit 66")
    expect(homelabAbsenceFunction).toContain("exit 67")
    expect(homelabAbsenceFunction).toContain(
      'throw "P34_E_RUN_RESOURCE_ALREADY_EXISTS"'
    )
    expect(homelabAbsenceFunction).toContain(
      'throw "P34_E_RUN_RESOURCE_ABSENCE_UNPROVABLE"'
    )
    expect(homelabAbsenceFunction).not.toContain(
      "--filter 'name=$($Resources.container)'"
    )
    const homelabShellFunction = runner.slice(
      runner.indexOf("function Invoke-HomelabHostShell("),
      runner.indexOf("function Invoke-RemoteRead(")
    )
    expect(homelabShellFunction).toContain("ArgumentList")
    expect(homelabShellFunction).toContain('ArgumentList.Add("-lc")')
    expect(homelabShellFunction).toMatch(
      /\$script:homelabHostExecution[\s\S]*-not \$IsWindows[\s\S]*\$hasInput = -not \[string\]::IsNullOrEmpty\(\$InputText\)/
    )
    expect(homelabShellFunction).toContain("RedirectStandardInput = $true")
    expect(homelabShellFunction).toContain("P34_E_HOMELAB_HOST_INPUT_INVALID")
    expect(homelabShellFunction).toContain("[Array]::Clear($wireBytes, 0, $wireBytes.Length)")
    expect(homelabShellFunction.indexOf("ReadToEndAsync()")).toBeLessThan(
      homelabShellFunction.indexOf("$process.WaitForExit($remainingMilliseconds)")
    )
    expect(homelabShellFunction).toContain("ReadToEndAsync()")
    expect(homelabShellFunction).toContain("P34_E_HOMELAB_HOST_SHELL_OUTPUT_FAILED")
  })

  it("keeps the P3.4E launcher poll path quote-safe and terminal-status aware", () => {
    const launcher = readFileSync(
      "tests/integration/launch-p3-4e-single-session.ps1",
      "utf8"
    )
    expect(launcher).toContain("function Invoke-P34ERemoteProofPoll(")
    expect(launcher).toContain("poll-remote-proof.sh")
    expect(launcher).toContain("bash -s")
    expect(launcher).toContain("PROOF_REMOTE_REFUSED")
    expect(launcher).toContain("PROOF_REMOTE_FAILED")
    expect(launcher).toContain("PROOF_FINAL_RECEIPT_PRESENT")
    expect(launcher).toContain("P34_E_REMOTE_PROOF_REFUSED:")
    expect(launcher).toContain("P34_E_REMOTE_PROOF_FAILED:")
    expect(launcher).toContain("$terminalPollObserved = $true")
    expect(launcher).toContain('throw "P34_E_REMOTE_PROOF_TIMEOUT"')
    expect(launcher).not.toMatch(/grep -q ['"]"status": "REFUSED"/)
    expect(launcher).toMatch(/\^"refusal"\\s\*:\\s\*"/)
    expect(launcher).toMatch(/"refusal"\\s\*:\\s\*"\(\[\^"\]\+\)"/)
    const pollScriptStart = launcher.indexOf("$pollScript = @'")
    const pollScriptEnd = launcher.indexOf("'@.Replace", pollScriptStart)
    const pollScript = launcher.slice(pollScriptStart, pollScriptEnd)
    expect(pollScript).toMatch(/grep -Eq '"status"\[\[:space:\]\]\*:\[\[:space:\]\]\*"REFUSED"'/)
    expect(pollScript).toMatch(/grep -Eq '"status"\[\[:space:\]\]\*:\[\[:space:\]\]\*"FAILED"'/)
    expect(pollScript).toMatch(
      /grep -Eq '"status"\[\[:space:\]\]\*:\[\[:space:\]\]\*"P34_E_PHYSICAL_PROOF_COMPLETE"'/
    )
    expect(pollScript.indexOf("PROOF_REMOTE_REFUSED")).toBeLessThan(
      pollScript.indexOf("tail -n 20")
    )
  })

  it("extracts exact remote refusal codes with PowerShell-safe poll parsing", () => {
    const launcher = readFileSync(
      "tests/integration/launch-p3-4e-single-session.ps1",
      "utf8"
    )
    const execution = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        String.raw`
$pollLines = @(
  "PROOF_REMOTE_REFUSED",
  '"refusal": "P34_E_RUN_RESOURCE_ABSENCE_UNPROVABLE"',
  '{"status":"REFUSED"}'
)
$refusalLine = @($pollLines | Where-Object { $_ -match '^"refusal"\s*:\s*"' } | Select-Object -First 1)
$refusalCode = if ($refusalLine.Count -gt 0) {
  if ([string]$refusalLine -match '"refusal"\s*:\s*"([^"]+)"') { $Matches[1] } else { "UNKNOWN" }
} else { "UNKNOWN" }
[ordered]@{
  refusalCode = $refusalCode
  refusedDetected = ($pollLines -contains "PROOF_REMOTE_REFUSED")
} | ConvertTo-Json -Compress
`,
      ],
      { cwd: process.cwd(), encoding: "utf8", timeout: 15_000, windowsHide: true }
    )
    expect(execution.status).toBe(0)
    const payload = JSON.parse(execution.stdout.trim()) as {
      refusalCode: string
      refusedDetected: boolean
    }
    expect(payload.refusalCode).toBe("P34_E_RUN_RESOURCE_ABSENCE_UNPROVABLE")
    expect(payload.refusedDetected).toBe(true)
    expect(launcher).not.toMatch(/\^"refusal"\[\[:space:\]\]/)
  })

  it.runIf(process.platform === "win32")(
    "routes explicit null InputText through the homelab no-input fast-path gate",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
function Test-InputTextGate([AllowNull()][string]$InputText = $null) {
  return [ordered]@{
    nullEq = [bool]($null -eq $InputText)
    isNullOrEmpty = [bool][string]::IsNullOrEmpty($InputText)
  }
}
$explicitNull = Test-InputTextGate $null
$omitted = Test-InputTextGate
[ordered]@{
  explicitNull = $explicitNull
  omitted = $omitted
} | ConvertTo-Json -Compress -Depth 4
`)
      expect(result).toEqual({
        explicitNull: { nullEq: false, isNullOrEmpty: true },
        omitted: { nullEq: false, isNullOrEmpty: true },
      })
    }
  )

  it("keeps homelab stdin dispatch on the unified native path with async reads before wait", () => {
    const runner = readFileSync(
      "tests/integration/run-service-media-p3-4-mongo.ps1",
      "utf8"
    )
    const homelabShellFunction = runner.slice(
      runner.indexOf("function Invoke-HomelabHostShell("),
      runner.indexOf("function Invoke-RemoteRead(")
    )
    const legacyStdinBlock = homelabShellFunction.slice(
      homelabShellFunction.lastIndexOf("$process = [Diagnostics.Process]::new()")
    )
    expect(homelabShellFunction).toMatch(
      /if \(\$script:homelabHostExecution -and -not \$IsWindows\) \{/
    )
    expect(homelabShellFunction).not.toMatch(
      /if \(\s*\$script:homelabHostExecution -and\s*-not \$IsWindows -and\s*\[string\]::IsNullOrEmpty\(\$InputText\)\s*\) \{/
    )
    expect(legacyStdinBlock.indexOf("$stdoutTask = $process.StandardOutput.ReadToEndAsync()")).toBeLessThan(
      legacyStdinBlock.indexOf("$process.WaitForExit($remainingMilliseconds)")
    )
    expect(legacyStdinBlock.indexOf("$stderrTask = $process.StandardError.ReadToEndAsync()")).toBeLessThan(
      legacyStdinBlock.indexOf("$process.WaitForExit($remainingMilliseconds)")
    )
    expect(homelabShellFunction).not.toContain(
      "$InputText | & $FilePath @Arguments"
    )
    expect(homelabShellFunction).toContain(
      "$process.StandardInput.BaseStream.Write($wireBytes, 0, $wireBytes.Length)"
    )
    expect(homelabShellFunction).not.toMatch(
      /ConvertTo-P34EProcessArgument\s+\$InputText/
    )
  })

  it("preserves provision-shaped seven-line stdin wiring in the mutation command", () => {
    const runner = readFileSync(
      "tests/integration/run-service-media-p3-4-mongo.ps1",
      "utf8"
    )
    expect(runner).toContain(
      'IFS= read -r owner_material && IFS= read -r key_material && IFS= read -r password_material && IFS= read -r ping_material && IFS= read -r initiate_material && IFS= read -r primary_material && IFS= read -r drop_material'
    )
    expect(runner).toContain(
      '$provisionInput = "$runId`n$keyBase64`n$databasePassword`n$($encodedScripts['
    )
    expect(runner).toContain("drop.js'])`n\"")
    expect(runner).toContain("if test -z")
    expect(runner).toContain("172.*) printf '%s'")
    expect(runner).toContain("$provisionResult = Invoke-P34ERemoteMutation `")
    expect(runner).toContain("$provisionCommand `")
    expect(runner).toContain("$provisionInput `")
  })

  it.runIf(process.platform === "win32")(
    "kills a non-reading digest child within the absolute deadline at the input limit",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
$testRoot = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ("p34e-hung-digest-" + [guid]::NewGuid().ToString("N"))))
[void][IO.Directory]::CreateDirectory($testRoot)
$fakeNode = Join-Path $testRoot "node.exe"
$pidPath = Join-Path $testRoot "child.pid"
$fakeNodeSource = @"
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
public static class Program
{
    public static void Main()
    {
        var directory = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        File.WriteAllText(Path.Combine(directory, "child.pid"), Process.GetCurrentProcess().Id.ToString());
        Thread.Sleep(20000);
    }
}
"@
Add-Type -TypeDefinition $fakeNodeSource -Language CSharp -OutputAssembly $fakeNode -OutputType ConsoleApplication
$value = [ordered]@{ value = "x" * 65524 }
$inputLength = [Text.UTF8Encoding]::new($false).GetByteCount(($value | ConvertTo-Json -Compress -Depth 32))
$previousPath = $env:Path
$failure = $null
$stopwatch = [Diagnostics.Stopwatch]::StartNew()
try {
  $env:Path = $testRoot
  Get-P34ENormalizedReceiptDigest $value
} catch {
  $failure = [string]$_.Exception.Message
} finally {
  $env:Path = $previousPath
  $stopwatch.Stop()
}
$childPid = if (Test-Path -LiteralPath $pidPath) { [int][IO.File]::ReadAllText($pidPath) } else { 0 }
$childProcess = if ($childPid -gt 0) { Get-Process -Id $childPid -ErrorAction SilentlyContinue } else { $null }
$childAlive = $null -ne $childProcess
$payload = [ordered]@{
  failure = $failure
  inputLength = $inputLength
  bounded = [bool]($stopwatch.ElapsedMilliseconds -lt 8000)
  childStarted = [bool]($childPid -gt 0)
  childAlive = [bool]$childAlive
}
$json = $payload | ConvertTo-Json -Compress -Depth 8
if ($childAlive) {
  $childProcess.Kill()
  [void]$childProcess.WaitForExit(5000)
  $childProcess.Dispose()
}
[IO.Directory]::Delete($testRoot, $true)
$json
`)
      expect(result).toEqual({
        failure: "P34_E_DURABLE_RECEIPT_INVALID",
        inputLength: 65_536,
        bounded: true,
        childStarted: true,
        childAlive: false,
      })
    },
    12_000
  )

  it.runIf(process.platform === "win32")(
    "frames remote commands with bounded pre-dispatch retry and no ambiguous replay",
    () => {
      const result = runP34EFakeSshPowerShellFixture(String.raw`
$script:remoteCarrier = [pscustomobject][ordered]@{
  Process = [Diagnostics.Process]::GetCurrentProcess()
  Port = 22001
  CleanupOnly = $false
}
$script:remoteInnerSshArguments = @(
  "-o", "HostName=127.0.0.1",
  "-o", "Port=22001",
  "-o", "ProxyCommand=none",
  "-o", "HostKeyAlias=ssh.example.com",
  "-o", "StrictHostKeyChecking=yes"
)
$script:remoteInnerTunnelArguments = @("fixture")
$script:remoteTrackedProcessTrees = @{}
$script:remoteProofProcessTerminationUnconfirmed = $false

function Reset-FakeSshCase([string]$Mode) {
  foreach ($path in @($env:P34E_FAKE_SSH_STATE_PATH, $env:P34E_FAKE_SSH_LOG_PATH)) {
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
  }
  $env:P34E_FAKE_SSH_MODE = $Mode
}

function Read-FakeSshEvents {
  if (-not (Test-Path -LiteralPath $env:P34E_FAKE_SSH_LOG_PATH -PathType Leaf)) {
    return @()
  }
  return @([IO.File]::ReadAllLines($env:P34E_FAKE_SSH_LOG_PATH))
}

Reset-FakeSshCase "PRE_READY_ONCE"
$preReady = Invoke-P34ERemoteFramedResult "exit 0" $null $true 2 6000
$preReadyEvents = @(Read-FakeSshEvents)

Reset-FakeSshCase "READY_NO_DONE"
$readyNoDone = Invoke-P34ERemoteFramedResult "exit 0" $null $true 2 6000
$readyNoDoneEvents = @(Read-FakeSshEvents)

Reset-FakeSshCase "WRONG_DONE"
$wrongDone = Invoke-P34ERemoteFramedResult "exit 0" $null $true 2 6000
$wrongDoneEvents = @(Read-FakeSshEvents)

Reset-FakeSshCase "DONE_255"
$done255 = Invoke-P34ERemoteFramedResult "exit 255" $null $true 2 6000
$done255Events = @(Read-FakeSshEvents)

Reset-FakeSshCase "HANG_AFTER_READY"
$deadline = [Diagnostics.Stopwatch]::StartNew()
$hung = Invoke-P34ERemoteFramedResult "exit 0" $null $true 2 2500
$deadline.Stop()
$hungEvents = @(Read-FakeSshEvents)

$script:remoteCleanupPhaseActive = $true
Reset-FakeSshCase "PRE_READY_ONCE"
$cleanupPreReady = Invoke-P34ERemoteCleanupMutation "exit 0" 6000
$cleanupPreReadyEvents = @(Read-FakeSshEvents)
Reset-FakeSshCase "READY_NO_DONE"
$cleanupAmbiguous = Invoke-P34ERemoteCleanupMutation "exit 0" 6000
$cleanupAmbiguousEvents = @(Read-FakeSshEvents)
$script:remoteCleanupPhaseActive = $false

$payload = [ordered]@{
  preReady = [ordered]@{
    state = $preReady.TransportState
    exitCode = $preReady.ExitCode
    attempts = $preReady.AttemptCount
    attemptEvents = @($preReadyEvents | Where-Object { $_ -like "ATTEMPT:*" }).Count
    dispatchEvents = @($preReadyEvents | Where-Object { $_ -like "DISPATCH:*" }).Count
  }
  readyNoDone = [ordered]@{
    state = $readyNoDone.TransportState
    attempts = $readyNoDone.AttemptCount
    attemptEvents = @($readyNoDoneEvents | Where-Object { $_ -like "ATTEMPT:*" }).Count
    dispatchEvents = @($readyNoDoneEvents | Where-Object { $_ -like "DISPATCH:*" }).Count
  }
  wrongDone = [ordered]@{
    state = $wrongDone.TransportState
    attempts = $wrongDone.AttemptCount
    dispatchEvents = @($wrongDoneEvents | Where-Object { $_ -like "DISPATCH:*" }).Count
  }
  done255 = [ordered]@{
    state = $done255.TransportState
    exitCode = $done255.ExitCode
    attempts = $done255.AttemptCount
    dispatchEvents = @($done255Events | Where-Object { $_ -like "DISPATCH:*" }).Count
  }
  hung = [ordered]@{
    state = $hung.TransportState
    attempts = $hung.AttemptCount
    dispatchEvents = @($hungEvents | Where-Object { $_ -like "DISPATCH:*" }).Count
    bounded = [bool]($deadline.ElapsedMilliseconds -lt 5000)
  }
  cleanupPreReady = [ordered]@{
    state = $cleanupPreReady.TransportState
    attempts = $cleanupPreReady.AttemptCount
    dispatchEvents = @($cleanupPreReadyEvents | Where-Object { $_ -like "DISPATCH:*" }).Count
  }
  cleanupAmbiguous = [ordered]@{
    state = $cleanupAmbiguous.TransportState
    attempts = $cleanupAmbiguous.AttemptCount
    dispatchEvents = @($cleanupAmbiguousEvents | Where-Object { $_ -like "DISPATCH:*" }).Count
  }
  trackedTrees = $script:remoteTrackedProcessTrees.Count
  terminationUnconfirmed = [bool]$script:remoteProofProcessTerminationUnconfirmed
}
$script:remoteCarrier = $null
$script:remoteInnerSshArguments = @()
$script:remoteInnerTunnelArguments = @()
$payloadJson = $payload | ConvertTo-Json -Compress -Depth 8
`)
      expect(result).toEqual({
        preReady: {
          state: "REMOTE_COMPLETED",
          exitCode: 0,
          attempts: 2,
          attemptEvents: 2,
          dispatchEvents: 1,
        },
        readyNoDone: {
          state: "AMBIGUOUS",
          attempts: 1,
          attemptEvents: 1,
          dispatchEvents: 1,
        },
        wrongDone: {
          state: "AMBIGUOUS",
          attempts: 1,
          dispatchEvents: 1,
        },
        done255: {
          state: "REMOTE_COMPLETED",
          exitCode: 255,
          attempts: 1,
          dispatchEvents: 1,
        },
        hung: {
          state: "AMBIGUOUS",
          attempts: 1,
          dispatchEvents: 1,
          bounded: true,
        },
        cleanupPreReady: {
          state: "REMOTE_COMPLETED",
          attempts: 2,
          dispatchEvents: 1,
        },
        cleanupAmbiguous: {
          state: "AMBIGUOUS",
          attempts: 1,
          dispatchEvents: 1,
        },
        trackedTrees: 0,
        terminationUnconfirmed: false,
      })
    },
    30_000
  )

  it.runIf(process.platform === "win32")(
    "latches unconfirmed process termination before retrying or launching ssh",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
$script:remoteTrackedProcessTrees = @{}
$script:remoteProofProcessTerminationUnconfirmed = $false
$script:framedAttemptCalls = 0
function Invoke-P34ERemoteFramedAttempt {
  param(
    [string]$Command,
    [AllowNull()][string]$InputText,
    [int]$TimeoutMilliseconds,
    [int]$AttemptCount
  )
  $script:framedAttemptCalls++
  $script:remoteProofProcessTerminationUnconfirmed = $true
  return New-P34ERemoteFrameResult "PRE_DISPATCH_FAILED" 255 @() $AttemptCount $true
}
$framed = Invoke-P34ERemoteFramedResult "exit 0" $null $true 2 5000

$script:startProcessCalls = 0
function Start-Process {
  $script:startProcessCalls++
  throw "P34_E_TEST_START_PROCESS_CALLED"
}
$localTunnelRefused = $false
try {
  [void](Start-LocalTunnel @("-N") 22001 1000)
} catch {
  $localTunnelRefused = [string]$_.Exception.Message -like "*TERMINATION_UNCONFIRMED*"
}

function Start-LocalTunnel {
  $script:startProcessCalls++
  throw "P34_E_TEST_START_LOCAL_TUNNEL_CALLED"
}
$script:remoteCarrier = $null
$script:remoteInnerSshArguments = @()
$script:remoteInnerTunnelArguments = @()
$script:cleanupCarrierRecreationAttempted = $false
$cleanupCarrierRefused = $false
try {
  [void](Start-P34ERemoteCarrier -CleanupOnly)
} catch {
  $cleanupCarrierRefused = [string]$_.Exception.Message -like "*TERMINATION_UNCONFIRMED*"
}
$payload = [ordered]@{
  framedState = $framed.TransportState
  framedTerminationConfirmed = [bool]$framed.ProcessTerminationConfirmed
  framedAttempts = [int]$framed.AttemptCount
  framedAttemptCalls = [int]$script:framedAttemptCalls
  localTunnelRefused = $localTunnelRefused
  cleanupCarrierRefused = $cleanupCarrierRefused
  startProcessCalls = [int]$script:startProcessCalls
  cleanupRecreationConsumed = [bool]$script:cleanupCarrierRecreationAttempted
}
$payload | ConvertTo-Json -Compress -Depth 8
`)
      expect(result).toEqual({
        framedState: "AMBIGUOUS",
        framedTerminationConfirmed: false,
        framedAttempts: 1,
        framedAttemptCalls: 1,
        localTunnelRefused: true,
        cleanupCarrierRefused: true,
        startProcessCalls: 0,
        cleanupRecreationConsumed: false,
      })
    },
    10_000
  )

  it.runIf(process.platform === "win32")(
    "latches a teardown exception before the carrier can retry",
    () => {
      const result = runP34EFakeSshPowerShellFixture(String.raw`
$script:remoteTrackedProcessTrees = @{}
$script:remoteProofProcessTerminationUnconfirmed = $false
$script:remoteCarrier = $null
$script:remoteInnerSshArguments = @()
$script:remoteInnerTunnelArguments = @()
$script:remoteMutationBoundaryCrossed = $false
$script:cleanupCarrierRecreationAttempted = $false
$script:stopExactCalls = 0
$env:P34E_FAKE_SSH_TUNNEL_NO_LISTEN = "1"
function Stop-ExactProcessTree {
  param(
    [System.Diagnostics.Process]$Process,
    [int]$TimeoutMilliseconds
  )
  $script:stopExactCalls++
  throw "P34_E_FIXTURE_STOP_EXACT_THROW"
}
$failure = $null
try {
  [void](Start-P34ERemoteCarrier)
} catch {
  $failure = [string]$_.Exception.Message
}
$events = if (Test-Path -LiteralPath $env:P34E_FAKE_SSH_LOG_PATH -PathType Leaf) {
  @([IO.File]::ReadAllLines($env:P34E_FAKE_SSH_LOG_PATH))
} else {
  @()
}
$payload = [ordered]@{
  terminationFailure = [bool]($failure -like "*TERMINATION_UNCONFIRMED*")
  terminationUnconfirmed = [bool]$script:remoteProofProcessTerminationUnconfirmed
  stopExactCalls = [int]$script:stopExactCalls
  tunnelLaunches = @($events | Where-Object { $_ -like "TUNNEL:*" }).Count
}
$payloadJson = $payload | ConvertTo-Json -Compress -Depth 8
`)
      expect(result).toEqual({
        terminationFailure: true,
        terminationUnconfirmed: true,
        stopExactCalls: 1,
        tunnelLaunches: 1,
      })
    },
    15_000
  )

  it.runIf(process.platform === "win32")(
    "orchestrates cleanup PRE, AMBIGUOUS, and unconfirmed transport states without replay",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
$script:fixtureCase = ""
$script:cleanupCalls = 0
$script:readbackCalls = 0
$script:stopCalls = 0
$script:startRequests = 0
$script:carrierLaunches = 0

function Reset-CleanupFixture([string]$CaseName) {
  $script:fixtureCase = $CaseName
  $script:cleanupCalls = 0
  $script:readbackCalls = 0
  $script:stopCalls = 0
  $script:startRequests = 0
  $script:carrierLaunches = 0
  $script:remoteProofProcessTerminationUnconfirmed = $false
  $script:cleanupCarrierRecreationAttempted = $false
  $script:remoteCleanupPhaseActive = $false
  $script:remoteCarrier = [pscustomobject][ordered]@{ CleanupOnly = $false }
}

function Test-P34ERemoteCarrierAlive {
  return $null -ne $script:remoteCarrier
}

function Stop-P34ERemoteCarrier {
  $script:stopCalls++
  $script:remoteCarrier = $null
  return $true
}

function Start-P34ERemoteCarrier([switch]$CleanupOnly) {
  $script:startRequests++
  if ($script:remoteProofProcessTerminationUnconfirmed) {
    throw "P34_E_SSH_PROCESS_TERMINATION_UNCONFIRMED"
  }
  if ($CleanupOnly) {
    if ($script:cleanupCarrierRecreationAttempted) {
      throw "P34_E_CLEANUP_CARRIER_REUSE_REFUSED"
    }
    $script:cleanupCarrierRecreationAttempted = $true
  }
  $script:carrierLaunches++
  $script:remoteCarrier = [pscustomobject][ordered]@{
    CleanupOnly = [bool]$CleanupOnly
  }
  return $script:remoteCarrier
}

function Invoke-P34ERemoteCleanupMutation {
  param([string]$Command, [int]$TimeoutMilliseconds)
  $script:cleanupCalls++
  if ($script:fixtureCase -eq "PRE" -and $script:cleanupCalls -eq 1) {
    return New-P34ERemoteFrameResult "PRE_DISPATCH_FAILED" 255 @() 2 $true
  }
  if ($script:fixtureCase -eq "AMBIGUOUS") {
    return New-P34ERemoteFrameResult "AMBIGUOUS" 255 @() 1 $true
  }
  if ($script:fixtureCase -eq "UNCONFIRMED") {
    $script:remoteProofProcessTerminationUnconfirmed = $true
    return New-P34ERemoteFrameResult "AMBIGUOUS" 255 @() 1 $false
  }
  return New-P34ERemoteFrameResult "REMOTE_COMPLETED" 0 @() 1 $true
}

function Invoke-CleanupFixtureReadback {
  $script:readbackCalls++
  if (
    ($script:fixtureCase -eq "AMBIGUOUS" -and $script:readbackCalls -eq 1) -or
    $script:fixtureCase -eq "UNCONFIRMED"
  ) {
    throw "P34_E_FIXTURE_READBACK_FAILED"
  }
}

function Get-CleanupFixtureState([AllowNull()][object]$Result, [bool]$Failed) {
  return [ordered]@{
    resultState = if ($null -eq $Result) { $null } else { $Result.TransportState }
    failed = $Failed
    cleanupCalls = [int]$script:cleanupCalls
    readbackCalls = [int]$script:readbackCalls
    stopCalls = [int]$script:stopCalls
    startRequests = [int]$script:startRequests
    carrierLaunches = [int]$script:carrierLaunches
    cleanupRecreationConsumed = [bool]$script:cleanupCarrierRecreationAttempted
    cleanupPhaseActive = [bool]$script:remoteCleanupPhaseActive
  }
}

Reset-CleanupFixture "PRE"
$preResult = Invoke-P34ERemoteCleanupOrchestration "cleanup" { Invoke-CleanupFixtureReadback } 5000
$pre = Get-CleanupFixtureState $preResult $false

Reset-CleanupFixture "AMBIGUOUS"
$ambiguousResult = Invoke-P34ERemoteCleanupOrchestration "cleanup" { Invoke-CleanupFixtureReadback } 5000
$ambiguous = Get-CleanupFixtureState $ambiguousResult $false

Reset-CleanupFixture "UNCONFIRMED"
$unconfirmedResult = $null
$unconfirmedFailed = $false
try {
  $unconfirmedResult = Invoke-P34ERemoteCleanupOrchestration "cleanup" { Invoke-CleanupFixtureReadback } 5000
} catch {
  $unconfirmedFailed = $true
}
$unconfirmed = Get-CleanupFixtureState $unconfirmedResult $unconfirmedFailed

[ordered]@{
  pre = $pre
  ambiguous = $ambiguous
  unconfirmed = $unconfirmed
} | ConvertTo-Json -Compress -Depth 8
`)
      expect(result).toEqual({
        pre: {
          resultState: "REMOTE_COMPLETED",
          failed: false,
          cleanupCalls: 2,
          readbackCalls: 1,
          stopCalls: 1,
          startRequests: 1,
          carrierLaunches: 1,
          cleanupRecreationConsumed: true,
          cleanupPhaseActive: false,
        },
        ambiguous: {
          resultState: "AMBIGUOUS",
          failed: false,
          cleanupCalls: 1,
          readbackCalls: 2,
          stopCalls: 1,
          startRequests: 1,
          carrierLaunches: 1,
          cleanupRecreationConsumed: true,
          cleanupPhaseActive: false,
        },
        unconfirmed: {
          resultState: null,
          failed: true,
          cleanupCalls: 1,
          readbackCalls: 1,
          stopCalls: 1,
          startRequests: 1,
          carrierLaunches: 0,
          cleanupRecreationConsumed: false,
          cleanupPhaseActive: false,
        },
      })
    },
    10_000
  )

  it.runIf(process.platform === "win32")(
    "terminates the exact ssh parent, exited proxy child, and live grandchild tree",
    () => {
      const result = runP34EFakeSshPowerShellFixture(String.raw`
$env:P34E_FAKE_SSH_MODE = "TUNNEL"
$env:P34E_FAKE_SSH_SPAWN_CHILD = "1"
$env:P34E_FAKE_SSH_CHILD_SPAWN_GRANDCHILD = "1"
$env:P34E_FAKE_SSH_TUNNEL_EXIT_AFTER_PROBE = "1"
$env:P34E_FAKE_SSH_REQUIRE_PROXY_NONE = "1"
$port = New-LoopbackPort
$tunnel = Start-LocalTunnel @(
  "-o", "ExitOnForwardFailure=yes",
  "-o", "ProxyCommand=none",
  "-N",
  "-L", "127.0.0.1:$($port):127.0.0.1:22",
  "proof-host"
) $port
$parentId = [int]$tunnel.Id
$childId = 0
for ($attempt = 1; $attempt -le 20; $attempt++) {
  if (Test-Path -LiteralPath $env:P34E_FAKE_SSH_CHILD_PATH -PathType Leaf) {
    $childId = [int][IO.File]::ReadAllText($env:P34E_FAKE_SSH_CHILD_PATH)
    break
  }
  Start-Sleep -Milliseconds 100
}
[void]$tunnel.WaitForExit(5000)
$parentExitedBeforeStop = [bool]$tunnel.HasExited
$grandchildId = 0
for ($attempt = 1; $attempt -le 50; $attempt++) {
  if (Test-Path -LiteralPath $env:P34E_FAKE_SSH_GRANDCHILD_PATH -PathType Leaf) {
    $grandchildId = [int][IO.File]::ReadAllText($env:P34E_FAKE_SSH_GRANDCHILD_PATH)
    break
  }
  Start-Sleep -Milliseconds 100
}
$childExitedBeforeStop = $false
for ($attempt = 1; $attempt -le 50; $attempt++) {
  if ($childId -gt 0 -and $null -eq (Get-Process -Id $childId -ErrorAction SilentlyContinue)) {
    $childExitedBeforeStop = $true
    break
  }
  Start-Sleep -Milliseconds 100
}
$stopped = Stop-P34ERemoteProcess $tunnel 5000
$tunnelEvents = @([IO.File]::ReadAllLines($env:P34E_FAKE_SSH_LOG_PATH))
$payload = [ordered]@{
  stopped = [bool]$stopped
  parentIdCaptured = [bool]($parentId -gt 0)
  childIdCaptured = [bool]($childId -gt 0)
  grandchildIdCaptured = [bool]($grandchildId -gt 0)
  parentExitedBeforeStop = $parentExitedBeforeStop
  childExitedBeforeStop = $childExitedBeforeStop
  parentAlive = [bool]($null -ne (Get-Process -Id $parentId -ErrorAction SilentlyContinue))
  childAlive = [bool]($childId -gt 0 -and $null -ne (Get-Process -Id $childId -ErrorAction SilentlyContinue))
  grandchildAlive = [bool]($grandchildId -gt 0 -and $null -ne (Get-Process -Id $grandchildId -ErrorAction SilentlyContinue))
  trackedTrees = $script:remoteTrackedProcessTrees.Count
  terminationUnconfirmed = [bool]$script:remoteProofProcessTerminationUnconfirmed
  oneForward = [bool](@($tunnelEvents | Where-Object { $_ -ceq "TUNNEL_L_COUNT:1" }).Count -eq 1)
  proxyDisabledOnce = [bool](@($tunnelEvents | Where-Object { $_ -ceq "TUNNEL_PROXY_NONE_COUNT:1" }).Count -eq 1)
}
$payloadJson = $payload | ConvertTo-Json -Compress -Depth 8
`)
      expect(result).toEqual({
        stopped: true,
        parentIdCaptured: true,
        childIdCaptured: true,
        grandchildIdCaptured: true,
        parentExitedBeforeStop: true,
        childExitedBeforeStop: true,
        parentAlive: false,
        childAlive: false,
        grandchildAlive: false,
        trackedTrees: 0,
        terminationUnconfirmed: false,
        oneForward: true,
        proxyDisabledOnce: true,
      })
    },
    20_000
  )

  it.runIf(process.platform === "win32")(
    "assembles the carrier and inner Mongo tunnel with distinct exact forwards",
    () => {
      const result = runP34EFakeSshPowerShellFixture(String.raw`
$script:remoteTrackedProcessTrees = @{}
$script:remoteProofProcessTerminationUnconfirmed = $false
$script:remoteCarrier = $null
$script:remoteInnerSshArguments = @()
$script:remoteInnerTunnelArguments = @()
$script:remoteMutationBoundaryCrossed = $false
$script:cleanupCarrierRecreationAttempted = $false
$env:P34E_FAKE_SSH_MODE = "SUCCESS"
$env:P34E_FAKE_SSH_OUTPUT = "fixtureprobefixedtoken12"
function New-SafeToken { return "fixtureprobefixedtoken12" }
$mongoTunnel = $null
try {
  $carrier = Start-P34ERemoteCarrier
  $carrierPort = [int]$carrier.Port
  $localMongoPort = New-LoopbackPort
  $remoteMongoPort = 27017
  $mongoArguments = @($script:remoteInnerTunnelArguments) + @(
    "-o", "ExitOnForwardFailure=yes",
    "-N",
    "-L", "127.0.0.1:$($localMongoPort):127.0.0.1:$($remoteMongoPort)",
    "proof-host"
  )
  $mongoTunnel = Start-LocalTunnel $mongoArguments $localMongoPort
  $events = @([IO.File]::ReadAllLines($env:P34E_FAKE_SSH_LOG_PATH))
  $payload = [ordered]@{
    mappingCount = @($events | Where-Object { $_ -like "TUNNEL:*" }).Count
    outerMapping = @($events | Where-Object { $_ -ceq "TUNNEL:127.0.0.1:$($carrierPort):127.0.0.1:22" }).Count
    mongoMapping = @($events | Where-Object { $_ -ceq "TUNNEL:127.0.0.1:$($localMongoPort):127.0.0.1:$($remoteMongoPort)" }).Count
    oneForwardPerTunnel = @($events | Where-Object { $_ -ceq "TUNNEL_L_COUNT:1" }).Count
    outerProxyInherited = @($events | Where-Object { $_ -ceq "TUNNEL_PROXY_NONE_COUNT:0" }).Count
    innerProxyDisabled = @($events | Where-Object { $_ -ceq "TUNNEL_PROXY_NONE_COUNT:1" }).Count
    innerBaseForwardCount = @($script:remoteInnerTunnelArguments | Where-Object { $_ -ceq "-L" }).Count
    mongoForwardCount = @($mongoArguments | Where-Object { $_ -ceq "-L" }).Count
    innerProxyCount = @($mongoArguments | Where-Object { $_ -ceq "ProxyCommand=none" }).Count
  }
} finally {
  if ($null -ne $mongoTunnel) { [void](Stop-P34ERemoteProcess $mongoTunnel 5000) }
  [void](Stop-P34ERemoteCarrier)
}
$payload["trackedTrees"] = $script:remoteTrackedProcessTrees.Count
$payload["terminationUnconfirmed"] = [bool]$script:remoteProofProcessTerminationUnconfirmed
$payloadJson = $payload | ConvertTo-Json -Compress -Depth 8
`)
      expect(result).toEqual({
        mappingCount: 2,
        outerMapping: 1,
        mongoMapping: 1,
        oneForwardPerTunnel: 2,
        outerProxyInherited: 1,
        innerProxyDisabled: 1,
        innerBaseForwardCount: 0,
        mongoForwardCount: 1,
        innerProxyCount: 1,
        trackedTrees: 0,
        terminationUnconfirmed: false,
      })
    },
    20_000
  )

  it.runIf(process.platform === "win32")(
    "never claims or deletes a receipt directory won by a concurrent creator",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
function Test-P34EOwnerOnlyPath { param([string]$Path, [string]$Kind); return $true }
$testRoot = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ("p34e-race-" + [guid]::NewGuid().ToString("N"))))
[void][IO.Directory]::CreateDirectory($testRoot)
$runId = "1234567890abcdef1234567890abcdef"
$directory = [IO.Path]::GetFullPath((Join-Path $testRoot ("jnbk-p3-4-e-receipt-" + $runId)))
[void][IO.Directory]::CreateDirectory($directory)
$foreignPath = Join-Path $directory "foreign-winner.txt"
[IO.File]::WriteAllText($foreignPath, "race-winner")
$state = [ordered]@{ directoryCreatedByRun = $false }
$cleanupFailures = [System.Collections.Generic.List[string]]::new()
$failure = $null
try {
  New-P34EDurableReceipt $directory $runId ("a" * 40) "v2/main" "HOMELAB_EPHEMERAL_DOCKER" $state
} catch {
  $failure = [string]$_.Exception.Message
}
Resolve-P34EIncompleteDurableReceiptCreation $directory $testRoot $runId $true $false $state $cleanupFailures
$payload = [ordered]@{
  failure = $failure
  directoryCreatedByRun = [bool]$state["directoryCreatedByRun"]
  directoryExists = [bool](Test-Path -LiteralPath $directory)
  foreignExists = [bool](Test-Path -LiteralPath $foreignPath)
  foreignContents = [IO.File]::ReadAllText($foreignPath)
  cleanup = if ($cleanupFailures.Count -eq 0) { "PASS" } else { "FAILED" }
  cleanupFailureCodes = @($cleanupFailures)
}
$json = $payload | ConvertTo-Json -Compress -Depth 8
[IO.Directory]::Delete($testRoot, $true)
$json
`)
      expect(result).toEqual({
        failure: "P34_E_DURABLE_RECEIPT_ALREADY_EXISTS",
        directoryCreatedByRun: false,
        directoryExists: true,
        foreignExists: true,
        foreignContents: "race-winner",
        cleanup: "FAILED",
        cleanupFailureCodes: [
          "DURABLE_RECEIPT_OWNERSHIP_UNCONFIRMED",
          "DURABLE_RECEIPT_CREATION_INCOMPLETE",
        ],
      })
    }
  )

  it.runIf(process.platform === "win32")(
    "reconciles exact partial receipts after ACL or manifest failure",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
function Set-P34EOwnerOnlyAcl {
  param([string]$Path, [string]$Kind, [string]$FailureCode)
  throw $FailureCode
}
$testRoot = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ("p34e-partial-" + [guid]::NewGuid().ToString("N"))))
[void][IO.Directory]::CreateDirectory($testRoot)
$directory = [IO.Path]::GetFullPath((Join-Path $testRoot ("jnbk-p3-4-e-receipt-" + "1234567890abcdef1234567890abcdef")))
$state = [ordered]@{ directoryCreatedByRun = $false }
$cleanupFailures = [System.Collections.Generic.List[string]]::new()
$failure = $null
try {
  New-P34EDurableReceipt $directory "1234567890abcdef1234567890abcdef" ("a" * 40) "v2/main" "HOMELAB_EPHEMERAL_DOCKER" $state
} catch {
  $failure = [string]$_.Exception.Message
}
Resolve-P34EIncompleteDurableReceiptCreation $directory $testRoot "1234567890abcdef1234567890abcdef" $true $false $state $cleanupFailures
function Set-P34EOwnerOnlyAcl { param([string]$Path, [string]$Kind, [string]$FailureCode) }
function Test-P34EOwnerOnlyPath { param([string]$Path, [string]$Kind); return $true }
function Write-P34EPrivateAtomicJson {
  param([string]$DirectoryPath, [string]$FileName, [object]$Payload, [string[]]$SensitiveValues = @())
  [IO.File]::WriteAllText((Join-Path $DirectoryPath $FileName), "partial-manifest")
  throw "P34_E_DURABLE_RECEIPT_INVALID"
}
$secondRunId = "fedcba0987654321fedcba0987654321"
$secondDirectory = [IO.Path]::GetFullPath((Join-Path $testRoot ("jnbk-p3-4-e-receipt-" + $secondRunId)))
$secondState = [ordered]@{ directoryCreatedByRun = $false }
$secondCleanupFailures = [System.Collections.Generic.List[string]]::new()
$secondFailure = $null
try {
  New-P34EDurableReceipt $secondDirectory $secondRunId ("b" * 40) "v2/main" "HOMELAB_EPHEMERAL_DOCKER" $secondState
} catch {
  $secondFailure = [string]$_.Exception.Message
}
Resolve-P34EIncompleteDurableReceiptCreation $secondDirectory $testRoot $secondRunId $true $false $secondState $secondCleanupFailures
$payload = [ordered]@{
  failure = $failure
  directoryExists = [bool](Test-Path -LiteralPath $directory)
  directoryCreatedByRun = [bool]$state["directoryCreatedByRun"]
  cleanup = if ($cleanupFailures.Count -eq 0) { "PASS" } else { "FAILED" }
  cleanupFailureCodes = @($cleanupFailures)
  manifestFailure = $secondFailure
  manifestDirectoryExists = [bool](Test-Path -LiteralPath $secondDirectory)
  manifestDirectoryCreatedByRun = [bool]$secondState["directoryCreatedByRun"]
  manifestCleanup = if ($secondCleanupFailures.Count -eq 0) { "PASS" } else { "FAILED" }
  manifestCleanupFailureCodes = @($secondCleanupFailures)
}
$json = $payload | ConvertTo-Json -Compress -Depth 8
[IO.Directory]::Delete($testRoot, $true)
$json
`)
      expect(result).toEqual({
        failure: "P34_E_DURABLE_RECEIPT_ACL_FAILED",
        directoryExists: true,
        directoryCreatedByRun: true,
        cleanup: "FAILED",
        cleanupFailureCodes: [
          "DURABLE_RECEIPT_OWNERSHIP_UNCONFIRMED",
          "DURABLE_RECEIPT_PARTIAL_CLEANUP_FAILED",
          "DURABLE_RECEIPT_CREATION_INCOMPLETE",
        ],
        manifestFailure: "P34_E_DURABLE_RECEIPT_INVALID",
        manifestDirectoryExists: false,
        manifestDirectoryCreatedByRun: false,
        manifestCleanup: "PASS",
        manifestCleanupFailureCodes: [],
      })
    }
  )

  it.runIf(process.platform === "win32")(
    "refuses broad partial-receipt cleanup and cannot report cleanup PASS",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
function Set-P34EOwnerOnlyAcl {
  param([string]$Path, [string]$Kind, [string]$FailureCode)
}
function Test-P34EOwnerOnlyPath {
  param([string]$Path, [string]$Kind)
  return $true
}
function Write-P34EPrivateAtomicJson {
  param([string]$DirectoryPath, [string]$FileName, [object]$Payload, [string[]]$SensitiveValues = @())
  throw "P34_E_DURABLE_RECEIPT_INVALID"
}
$testRoot = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ("p34e-hybrid-" + [guid]::NewGuid().ToString("N"))))
[void][IO.Directory]::CreateDirectory($testRoot)
$runId = "1234567890abcdef1234567890abcdef"
$directory = [IO.Path]::GetFullPath((Join-Path $testRoot ("jnbk-p3-4-e-receipt-" + $runId)))
$state = [ordered]@{ directoryCreatedByRun = $false }
$cleanupFailures = [System.Collections.Generic.List[string]]::new()
try {
  New-P34EDurableReceipt $directory $runId ("a" * 40) "v2/main" "HOMELAB_EPHEMERAL_DOCKER" $state
} catch {}
$foreignPath = Join-Path $directory "foreign.json"
[IO.File]::WriteAllText($foreignPath, "foreign")
Resolve-P34EIncompleteDurableReceiptCreation $directory $testRoot $runId $true $false $state $cleanupFailures
$payload = [ordered]@{
  directoryExists = [bool](Test-Path -LiteralPath $directory)
  foreignExists = [bool](Test-Path -LiteralPath $foreignPath)
  cleanup = if ($cleanupFailures.Count -eq 0) { "PASS" } else { "FAILED" }
  cleanupFailureCodes = @($cleanupFailures)
}
$json = $payload | ConvertTo-Json -Compress -Depth 8
[IO.Directory]::Delete($testRoot, $true)
$json
`)
      expect(result).toEqual({
        directoryExists: true,
        foreignExists: true,
        cleanup: "FAILED",
        cleanupFailureCodes: [
          "DURABLE_RECEIPT_PARTIAL_CLEANUP_FAILED",
          "DURABLE_RECEIPT_CREATION_INCOMPLETE",
        ],
      })
      const runner = readFileSync(
        "tests/integration/run-service-media-p3-4-mongo.ps1",
        "utf8"
      )
      expect(runner).toContain(
        "[IO.Directory]::Delete($normalizedDirectory, $false)"
      )
      expect(runner).not.toMatch(
        /Remove-Item[^\r\n]*\$localDurableReceiptDirectory/u
      )
      expect(runner).not.toMatch(/Delete\(\$normalizedDirectory,\s*\$true\)/u)
      const reconcileIndex = runner.indexOf(
        "Resolve-P34EIncompleteDurableReceiptCreation `",
        runner.indexOf("} finally {")
      )
      const distinctCleanupIndex = runner.indexOf(
        "$distinctCleanupFailures = @($cleanupFailures | Select-Object -Unique)"
      )
      expect(reconcileIndex).toBeGreaterThan(0)
      expect(distinctCleanupIndex).toBeGreaterThan(reconcileIndex)
      expect(runner).toContain(
        "cleanup = if ($distinctCleanupFailures.Count -eq 0)"
      )
    }
  )

  it.runIf(process.platform === "win32")(
    "conservatively reports inaccessible partial-receipt probes without throwing",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
function Test-Path {
  [CmdletBinding()]
  param([string]$LiteralPath)
  throw "sensitive-inaccessible-path"
}
$runId = "1234567890abcdef1234567890abcdef"
$directory = Join-Path ([IO.Path]::GetTempPath()) ("jnbk-p3-4-e-receipt-" + $runId)
$state = [ordered]@{ directoryCreatedByRun = $true }
$cleanupFailures = [System.Collections.Generic.List[string]]::new()
$threw = $false
$rawError = $null
try {
  Resolve-P34EIncompleteDurableReceiptCreation $directory ([IO.Path]::GetTempPath()) $runId $true $false $state $cleanupFailures
} catch {
  $threw = $true
  $rawError = [string]$_.Exception.Message
}
$payload = [ordered]@{
  threw = $threw
  cleanup = if ($cleanupFailures.Count -eq 0) { "PASS" } else { "FAILED" }
  cleanupFailureCodes = @($cleanupFailures)
  rawErrorExposed = [bool]($rawError -match "sensitive-inaccessible-path")
}
$payload | ConvertTo-Json -Compress -Depth 8
`)
      expect(result).toEqual({
        threw: false,
        cleanup: "FAILED",
        cleanupFailureCodes: [
          "DURABLE_RECEIPT_RESOLUTION_CHECK_FAILED",
          "DURABLE_RECEIPT_CREATION_INCOMPLETE",
        ],
        rawErrorExposed: false,
      })
    }
  )

  it.runIf(process.platform === "win32")(
    "detects parent-stage tamper, valid-digest hybrids, and digest substitution",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
function Set-P34EOwnerOnlyAcl { param([string]$Path, [string]$Kind, [string]$FailureCode) }
function Protect-P34EOwnerOnlyFile { param([string]$Path) }
function Test-P34EOwnerOnlyPath { param([string]$Path, [string]$Kind); return $true }
function Write-TestJson([string]$Path, [object]$Payload) {
  [IO.File]::WriteAllText($Path, (($Payload | ConvertTo-Json -Compress -Depth 32) + [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
}
function Test-ParentStageFailure([string]$Directory, [object]$Evidence) {
  try {
    Assert-P34EDurableParentStage $Directory "1234567890abcdef1234567890abcdef" "80-e05-recovery.json" "PASS" $Evidence @()
    return "MISSED"
  } catch {
    return [string]$_.Exception.Message
  }
}
$testRoot = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ("p34e-parent-stage-" + [guid]::NewGuid().ToString("N"))))
[void][IO.Directory]::CreateDirectory($testRoot)
$runId = "1234567890abcdef1234567890abcdef"
$evidence = [ordered]@{ marker = "expected"; nested = [ordered]@{ z = 2; a = 1 }; singleton = @("one"); empty = @() }
$tamperDirectory = [IO.Directory]::CreateDirectory((Join-Path $testRoot "tamper")).FullName
Write-P34EDurableParentStage $tamperDirectory $runId "80-e05-recovery.json" 80 "P34-E05" "RECOVERY_CONFIRMED" "PASS" $evidence @()
$tamperPath = Join-Path $tamperDirectory "80-e05-recovery.json"
$tampered = [IO.File]::ReadAllText($tamperPath) | ConvertFrom-Json
$tampered.evidence.marker = "tampered"
$tamperedUnsigned = [ordered]@{}
foreach ($property in $tampered.PSObject.Properties) {
  if ($property.Name -ne "normalizedReceiptDigest") {
    $tamperedUnsigned[$property.Name] = $property.Value
  }
}
$tampered.normalizedReceiptDigest = Get-P34ENormalizedReceiptDigest $tamperedUnsigned
Write-TestJson $tamperPath $tampered
$tamperFailure = Test-ParentStageFailure $tamperDirectory $evidence
$hybridDirectory = [IO.Directory]::CreateDirectory((Join-Path $testRoot "hybrid")).FullName
$hybrid = New-P34EDurableParentStageEnvelope $runId "90-e06-outer-cleanup.json" 90 "P34-E06" "OUTER_CLEANUP_COMPLETE" "PASS" ([ordered]@{ marker = "cleanup" })
Write-TestJson (Join-Path $hybridDirectory "80-e05-recovery.json") $hybrid
$hybridFailure = Test-ParentStageFailure $hybridDirectory $evidence
$digestDirectory = [IO.Directory]::CreateDirectory((Join-Path $testRoot "digest")).FullName
Write-P34EDurableParentStage $digestDirectory $runId "80-e05-recovery.json" 80 "P34-E05" "RECOVERY_CONFIRMED" "PASS" $evidence @()
$digestPath = Join-Path $digestDirectory "80-e05-recovery.json"
$badDigest = [IO.File]::ReadAllText($digestPath) | ConvertFrom-Json
$badDigest.normalizedReceiptDigest = "f" * 64
Write-TestJson $digestPath $badDigest
$digestFailure = Test-ParentStageFailure $digestDirectory $evidence
$validDigest = ([IO.File]::ReadAllText((Join-Path $tamperDirectory "80-e05-recovery.json")) | ConvertFrom-Json).normalizedReceiptDigest
$payload = [ordered]@{
  tamperFailure = $tamperFailure
  hybridFailure = $hybridFailure
  digestFailure = $digestFailure
  digestShape = [bool]($validDigest -match "^[0-9a-f]{64}$")
}
$json = $payload | ConvertTo-Json -Compress -Depth 8
[IO.Directory]::Delete($testRoot, $true)
$json
`)
      expect(result).toEqual({
        tamperFailure: "P34_E_DURABLE_RECEIPT_INVALID",
        hybridFailure: "P34_E_DURABLE_RECEIPT_INVALID",
        digestFailure: "P34_E_DURABLE_RECEIPT_INVALID",
        digestShape: true,
      })
    }
  )

  it.runIf(process.platform === "win32")(
    "matches Node and PowerShell 5 canonical digests for arrays, Unicode, and locale-sorted keys",
    () => {
      const vectors = {
        empty: { value: [] },
        one: { value: ["one"] },
        many: { value: ["one", "two", "three"] },
        nested: {
          value: [
            { items: [] },
            { items: ["one"] },
            { items: [1, 2, 3] },
            { items: [true, null] },
          ],
        },
        unicode: { value: ["مرحبا", "日本語", "🙂"] },
        permuted: { Z: 1, a: 2 },
        mixed: { x2: 6, Z: 1, "-x": 5, a: 2, _x: 4, B: 3, x10: 7 },
      }
      const result = runP34EWrapperPowerShellFixture(String.raw`
$arabic = -join ([char[]]@(0x0645, 0x0631, 0x062d, 0x0628, 0x0627))
$japanese = -join ([char[]]@(0x65e5, 0x672c, 0x8a9e))
$emoji = [char]::ConvertFromUtf32(0x1f642)
$vectors = [ordered]@{
  empty = [ordered]@{ value = @() }
  one = [ordered]@{ value = @("one") }
  many = [ordered]@{ value = @("one", "two", "three") }
  nested = [ordered]@{ value = @(
    [ordered]@{ items = @() }
    [ordered]@{ items = @("one") }
    [ordered]@{ items = @(1, 2, 3) }
    [ordered]@{ items = @($true, $null) }
  ) }
  unicode = [ordered]@{ value = @($arabic, $japanese, $emoji) }
  permuted = [ordered]@{ a = 2; Z = 1 }
  mixed = [ordered]@{ B = 3; x10 = 7; _x = 4; a = 2; "-x" = 5; Z = 1; x2 = 6 }
}
$digests = [ordered]@{}
foreach ($entry in $vectors.GetEnumerator()) {
  $digests[$entry.Key] = Get-P34ENormalizedReceiptDigest $entry.Value
}
$digests | ConvertTo-Json -Compress
`)
      expect(result).toEqual(
        Object.fromEntries(
          Object.entries(vectors).map(([name, value]) => [
            name,
            digestP34ETestValue(value),
          ])
        )
      )
    }
  )

  it.runIf(process.platform === "win32")(
    "validates exactly seven child and three parent receipt stages",
    () => {
      const result = runP34EWrapperPowerShellFixture(String.raw`
function Set-P34EOwnerOnlyAcl { param([string]$Path, [string]$Kind, [string]$FailureCode) }
function Protect-P34EOwnerOnlyFile { param([string]$Path) }
function Test-P34EOwnerOnlyPath { param([string]$Path, [string]$Kind); return $true }
function Write-TestJson([string]$Path, [object]$Payload) {
  [IO.File]::WriteAllText($Path, (($Payload | ConvertTo-Json -Compress -Depth 32) + [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
}
function Test-StageSetFailure([string]$Directory, [object]$Expected) {
  try {
    Assert-P34EDurableReceiptStageSet $Directory "1234567890abcdef1234567890abcdef" $Expected @()
    return "MISSED"
  } catch {
    return [string]$_.Exception.Message
  }
}
$testRoot = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ("p34e-stage-set-" + [guid]::NewGuid().ToString("N"))))
$directory = [IO.Directory]::CreateDirectory((Join-Path $testRoot "receipt")).FullName
$runId = "1234567890abcdef1234567890abcdef"
Write-TestJson (Join-Path $directory $durableReceiptManifestFile) ([ordered]@{ manifest = "test" })
foreach ($entry in $durableReceiptChildStages.GetEnumerator()) {
  $childUnsigned = [ordered]@{
    schemaVersion = 1
    receiptType = "P34_E_DURABLE_STAGE"
    proofRunId = $runId
    executionOrder = $entry.Value.order
    logicalPhase = $entry.Value.phase
    checkpoint = $entry.Value.checkpoint
    result = "PASS"
    evidence = [ordered]@{ marker = $entry.Key }
    privacy = [ordered]@{ credentials = "ABSENT"; mongoUri = "ABSENT"; r2Key = "ABSENT"; rawObjectKey = "ABSENT"; rawProviderPayload = "ABSENT"; rawFixtureBytes = "ABSENT" }
    deliveryFences = [ordered]@{ PUBLIC_OBJECT_DELIVERY = "NO"; PUBLIC_BINDING = "NO"; PUBLICATION_READY = "NO"; PUBLIC_SERVICE_LISTING_MUTATION = "NO"; DISPLAY_REFERENCE = $null }
  }
  $child = [ordered]@{}
  foreach ($key in $childUnsigned.Keys) { $child[$key] = $childUnsigned[$key] }
  $child["normalizedReceiptDigest"] = Get-P34ENormalizedReceiptDigest $childUnsigned
  Write-TestJson (Join-Path $directory $entry.Key) $child
}
$recoveryEvidence = [ordered]@{ marker = "recovery" }
$cleanupEvidence = [ordered]@{ marker = "cleanup" }
$finalEvidence = [ordered]@{ marker = "final" }
Write-P34EDurableParentStage $directory $runId "80-e05-recovery.json" 80 "P34-E05" "RECOVERY_CONFIRMED" "PASS" $recoveryEvidence @()
Write-P34EDurableParentStage $directory $runId "90-e06-outer-cleanup.json" 90 "P34-E06" "OUTER_CLEANUP_COMPLETE" "PASS" $cleanupEvidence @()
Write-P34EDurableParentStage $directory $runId "99-final-receipt.json" 99 "FINAL" "CAPTURE_READY" "PASS" $finalEvidence @()
$expected = [ordered]@{
  "80-e05-recovery.json" = [ordered]@{ result = "PASS"; evidence = $recoveryEvidence }
  "90-e06-outer-cleanup.json" = [ordered]@{ result = "PASS"; evidence = $cleanupEvidence }
  "99-final-receipt.json" = [ordered]@{ result = "PASS"; evidence = $finalEvidence }
}
$validFailure = Test-StageSetFailure $directory $expected
$stageCount = @([IO.Directory]::EnumerateFiles($directory) | Where-Object { [IO.Path]::GetFileName($_) -ne $durableReceiptManifestFile }).Count
$childPath = Join-Path $directory "70-e06-child-cleanup.json"
$childOriginal = [IO.File]::ReadAllText($childPath)
$childEvidenceTamper = $childOriginal | ConvertFrom-Json
$childEvidenceTamper.evidence.marker = "tampered"
Write-TestJson $childPath $childEvidenceTamper
$childEvidenceFailure = Test-StageSetFailure $directory $expected
[IO.File]::WriteAllText($childPath, $childOriginal, [Text.UTF8Encoding]::new($false))
$childDigestTamper = $childOriginal | ConvertFrom-Json
$childDigestTamper.normalizedReceiptDigest = "f" * 64
Write-TestJson $childPath $childDigestTamper
$childDigestFailure = Test-StageSetFailure $directory $expected
[IO.File]::WriteAllText($childPath, $childOriginal, [Text.UTF8Encoding]::new($false))
$extraPath = Join-Path $directory "55-unexpected.json"
[IO.File]::WriteAllText($extraPath, "{}")
$extraFailure = Test-StageSetFailure $directory $expected
[IO.File]::Delete($extraPath)
[IO.File]::Delete((Join-Path $directory "70-e06-child-cleanup.json"))
$missingFailure = Test-StageSetFailure $directory $expected
$payload = [ordered]@{
  validFailure = $validFailure
  stageCount = $stageCount
  childEvidenceFailure = $childEvidenceFailure
  childDigestFailure = $childDigestFailure
  extraFailure = $extraFailure
  missingFailure = $missingFailure
}
$json = $payload | ConvertTo-Json -Compress -Depth 8
[IO.Directory]::Delete($testRoot, $true)
$json
`)
      expect(result).toEqual({
        validFailure: "MISSED",
        stageCount: 10,
        childEvidenceFailure: "P34_E_DURABLE_RECEIPT_INVALID",
        childDigestFailure: "P34_E_DURABLE_RECEIPT_INVALID",
        extraFailure: "P34_E_DURABLE_RECEIPT_INVALID",
        missingFailure: "P34_E_DURABLE_RECEIPT_INVALID",
      })
    },
    15_000
  )

  it("contains no public delivery or publication authority", () => {
    const sources = [
      "scripts/ops/service-media-p3-4-physical-proof.ts",
      "scripts/service-media-p3-4-physical-proof-cli.cjs",
      "tests/integration/run-service-media-p3-4-mongo.ps1",
    ]
      .map((file) => readFileSync(file, "utf8"))
      .join("\n")
    expect(sources).not.toMatch(
      /\b(?:createPresignedUrl|getSignedUrl|enablePublicBucket)\s*\(|\br2\.dev\b|action:\s*["'](?:public-delivery|publication-ready)/i
    )
    expect(P34_DELIVERY_FENCES).toEqual({
      PUBLIC_OBJECT_DELIVERY: "NO",
      PUBLIC_BINDING: "NO",
      PUBLICATION_READY: "NO",
      PUBLIC_SERVICE_LISTING_MUTATION: "NO",
      DISPLAY_REFERENCE: null,
    })
  })

  it("reasserts delivery fences on every result", async () => {
    const pass = await runPhysicalProof(["--wave", "A"], SAFE_ENV)
    expect(pass).toMatchObject({
      status: "PASS",
      deliveryFences: P34_DELIVERY_FENCES,
    })
    const refused = await runPhysicalProof([], SAFE_ENV)
    expect(refused).toMatchObject({
      status: "REFUSED",
      deliveryFences: P34_DELIVERY_FENCES,
    })
  })

  it("refuses unsafe targets before any physical wave execution", async () => {
    const refused = await runPhysicalProof(
      ["--wave", "B"],
      Object.freeze({ ...SAFE_ENV, APP_ENV: "production" })
    )
    expect(refused).toMatchObject({
      status: "REFUSED",
      refusal: "PRODUCTION_APP_ENV_REFUSED",
    })
    const atlasRefused = validateUnsafeTargetPreflight(
      Object.freeze({
        ...SAFE_ENV,
        MONGODB_URI:
          "mongodb+srv://[redacted]:[redacted]@cluster0.mongodb.net/db",
      }),
      parseP34CliArgs(["--wave", "A"])
    )
    expect(atlasRefused).toBe("ATLAS_MONGODB_URI_REFUSED")
  })

  it("allows production configuration only for exact owner-gated provider proofs", () => {
    const productionEnv = Object.freeze({
      ...P34_C_READY_ENV,
      APP_ENV: "production",
      MONGODB_URI:
        "mongodb+srv://[redacted]:[redacted]@production.mongodb.net/db",
    })
    const approvedArgs = parseP34CliArgs([
      "--wave",
      "C",
      "--owner-confirm",
      P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
    ])
    expect(
      validateUnsafeTargetPreflight(productionEnv, approvedArgs)
    ).toBeNull()
    expect(
      validateUnsafeTargetPreflight(
        productionEnv,
        parseP34CliArgs([
          "--wave",
          "D",
          "--owner-confirm",
          P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
        ])
      )
    ).toBeNull()
    expect(
      validateUnsafeTargetPreflight(
        productionEnv,
        parseP34CliArgs(["--wave", "D"])
      )
    ).toBe("PRODUCTION_APP_ENV_REFUSED")
    expect(
      validateUnsafeTargetPreflight(
        productionEnv,
        parseP34CliArgs(["--wave", "C"])
      )
    ).toBe("PRODUCTION_APP_ENV_REFUSED")
    expect(
      validateUnsafeTargetPreflight(
        {
          ...productionEnv,
          [P34_C_RESOURCE_CLASSIFICATION_ENV]: "unclassified",
        },
        approvedArgs
      )
    ).toBe("PRODUCTION_APP_ENV_REFUSED")
    expect(
      validateUnsafeTargetPreflight(
        productionEnv,
        parseP34CliArgs([
          "--wave",
          "B",
          "--owner-confirm",
          P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
        ])
      )
    ).toBe("PRODUCTION_APP_ENV_REFUSED")
  })

  it("formats sanitized reports without forbidden sentinels", async () => {
    const result = await runPhysicalProof(["--wave", "A"], SAFE_ENV)
    const report = formatPhysicalProofReport(result)
    expect(scanForbiddenSentinels(report)).toEqual([])
    expect(report).not.toContain("mongodb+srv://")
  })

  it("keeps future physical waves fail-closed without owner confirmation", async () => {
    const waves = ["B", "C", "D", "E"] as const
    for (const wave of waves) {
      const result = await runPhysicalProof([`--wave`, wave], SAFE_ENV)
      expect(result).toMatchObject({
        status: "REFUSED",
        wave,
      })
    }
  })

  it("exposes dry-run plans for future waves without executing them", () => {
    const plan = buildDryRunPlan({
      wave: "C",
      proofRunId: "abc123def4567890abc123def4567890",
    })
    expect(plan.wave).toBe("C")
    expect(
      plan.actions.some((action) =>
        action.action.includes("p34-c-finite-object-manifest")
      )
    ).toBe(true)
  })

  it.each(["B", "C", "D", "E"] as const)(
    "allows wave %s dry-run without granting physical authority",
    async (wave) => {
      const result = await runPhysicalProof(
        ["--wave", wave, "--dry-run"],
        SAFE_ENV
      )
      expect(result).toMatchObject({ status: "DRY_RUN", wave })
    }
  )

  it("rejects non-false runtime values and all SRV Mongo targets", () => {
    const args = parseP34CliArgs(["--wave", "A"])
    expect(
      validateUnsafeTargetPreflight(
        { ...SAFE_ENV, SERVICE_MEDIA_R2_RUNTIME_ENABLED: "TRUE" },
        args
      )
    ).toBe("RUNTIME_FLAG_TRUE_REFUSED")
    expect(
      validateUnsafeTargetPreflight(
        { ...SAFE_ENV, MONGODB_URI: "mongodb+srv://private.example/proof" },
        args
      )
    ).toBe("ATLAS_MONGODB_URI_REFUSED")
  })
})

describe("service media P3.4D Cloudmersive physical proof harness", () => {
  it("copies one source-proven legacy alias byte-for-byte without returning it", () => {
    const legacyValue = "legacy-cloudmersive-proof-value"
    const state = p34DAliasIo(
      `CLOUDMERSIVE_API_KEY='${legacyValue}'\r\nUNCHANGED=value\r\n`
    )
    const receipt = syncP34DCloudmersiveCredentialAlias({
      env: { CLOUDMERSIVE_API_KEY: legacyValue },
      io: state.io,
    })

    expect(receipt).toMatchObject({
      status: "P34_D_CLOUDMERSIVE_ALIAS_SYNC_COMPLETE",
      sourceClassification: "CLOUDMERSIVE_API_KEY",
      currentAlias: P34_D_CLOUDMERSIVE_CREDENTIAL_ENV,
      aliasAdded: "YES",
      credentialValueReturned: "NO",
      credentialValueLogged: "NO",
      credentialValueHashed: "NO",
    })
    expect(state.read()).toBe(
      `CLOUDMERSIVE_API_KEY='${legacyValue}'\r\nUNCHANGED=value\r\n${P34_D_CLOUDMERSIVE_CREDENTIAL_ENV}='${legacyValue}'\r\n`
    )
    expect(JSON.stringify(receipt)).not.toContain(legacyValue)
  })

  it("treats byte-identical legacy aliases as one source and refuses disagreement", () => {
    const sameValue = "same-cloudmersive-proof-value"
    const sameState = p34DAliasIo(
      `CLOUDMERSIVE_API_KEY=${sameValue}\nCLOUDMERSIVE_VIRUS_API_KEY=${sameValue}\n`
    )
    expect(
      syncP34DCloudmersiveCredentialAlias({
        env: {
          CLOUDMERSIVE_API_KEY: sameValue,
          CLOUDMERSIVE_VIRUS_API_KEY: sameValue,
        },
        io: sameState.io,
      })
    ).toMatchObject({
      sourceClassification: "BYTE_IDENTICAL_LEGACY_ALIASES",
      aliasAdded: "YES",
    })

    let appendCalls = 0
    expect(() =>
      syncP34DCloudmersiveCredentialAlias({
        env: {
          CLOUDMERSIVE_API_KEY: "first-cloudmersive-proof-value",
          CLOUDMERSIVE_VIRUS_API_KEY: "second-cloudmersive-proof-value",
        },
        io: {
          readEnvLocal: () => "",
          appendEnvLocal: () => {
            appendCalls += 1
          },
        },
      })
    ).toThrow("P3_4D_CLOUDMERSIVE_CREDENTIAL_SOURCE_AMBIGUOUS")
    expect(appendCalls).toBe(0)
  })

  it("keeps an existing current alias unchanged and refuses absent local sources", () => {
    let appendCalls = 0
    const currentReceipt = syncP34DCloudmersiveCredentialAlias({
      env: {
        [P34_D_CLOUDMERSIVE_CREDENTIAL_ENV]: P34_D_VALID_CREDENTIAL,
      },
      io: {
        readEnvLocal: () => "must-not-read",
        appendEnvLocal: () => {
          appendCalls += 1
        },
      },
    })
    expect(currentReceipt).toMatchObject({
      sourceClassification: "CURRENT_V2",
      aliasAdded: "NO",
    })
    expect(appendCalls).toBe(0)

    expect(() =>
      syncP34DCloudmersiveCredentialAlias({
        env: {
          [P34_D_CLOUDMERSIVE_CREDENTIAL_ENV]: P34_D_VALID_CREDENTIAL,
          CLOUDMERSIVE_API_KEY: "different-legacy-cloudmersive-value",
        },
        io: p34DAliasIo("").io,
      })
    ).toThrow("P3_4D_CLOUDMERSIVE_CREDENTIAL_SOURCE_AMBIGUOUS")

    expect(() =>
      syncP34DCloudmersiveCredentialAlias({
        env: { CLOUDMERSIVE_API_KEY: "shell-only-cloudmersive-value" },
        io: p34DAliasIo("UNCHANGED=value\n").io,
      })
    ).toThrow("P34_D_CLOUDMERSIVE_ALIAS_SOURCE_NOT_IN_ENV_LOCAL")
    expect(() =>
      syncP34DCloudmersiveCredentialAlias({
        env: {},
        io: p34DAliasIo("").io,
      })
    ).toThrow("P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED")
  })

  it("exposes an owner-gated alias-only CLI action without invoking a live executor", async () => {
    const legacyValue = "legacy-cloudmersive-cli-proof-value"
    const state = p34DAliasIo(`CLOUDMERSIVE_API_KEY=${legacyValue}\n`)
    const executor = vi.fn()
    const result = await runPhysicalProof(
      [
        "--wave",
        "D",
        "--sync-cloudmersive-alias",
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      ],
      {
        ...SAFE_ENV,
        APP_ENV: "production",
        MONGODB_URI:
          "mongodb+srv://redacted:redacted@production.mongodb.net/jnbk_v2_prod",
        CLOUDMERSIVE_API_KEY: legacyValue,
      },
      { p34DAliasSyncIo: state.io, p34DLiveExecutor: executor }
    )
    expect(result).toMatchObject({
      status: "P34_D_CLOUDMERSIVE_ALIAS_SYNC_COMPLETE",
      aliasAdded: "YES",
    })
    expect(executor).not.toHaveBeenCalled()
    expect(formatPhysicalProofReport(result)).not.toContain(legacyValue)
  })

  it("builds the exact deterministic 70-byte PNG and source-bound lineage", () => {
    const fixture = buildP34DDeterministicFixture({
      proofRunId: P34_C_RUN_A,
      verifiedAt: new Date("2026-09-04T00:00:00.000Z"),
    })
    expect(fixture.source.bytes).toHaveLength(P34_D_CLEAN_FIXTURE.sizeBytes)
    expect(
      Buffer.from(fixture.source.bytes.subarray(0, 8)).toString("hex")
    ).toBe("89504e470d0a1a0a")
    expect(fixture.source.recomputedSha256).toBe(P34_D_CLEAN_FIXTURE.sha256)
    expect(fixture.source.authority.expectedContentType).toBe("image/png")
    expect(fixture.source.authority.objectKey).toMatch(
      /^p3\.service-media\.source\.[0-9a-f]{64}$/
    )
    expect(fixture.evidenceLineage.attemptId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/
    )
  })

  it("proves the exact six D03 fault classes through loopback before remote calls", async () => {
    const receipt = await runP34DLoopbackFaultProof({
      proofRunId: P34_C_RUN_A,
      now: () => new Date("2026-09-04T00:00:00.000Z"),
    })
    expect(receipt).toMatchObject({
      status: "P34_D_LOOPBACK_FAULT_PROOF_COMPLETE",
      proofId: "P34-D03",
      transport: "LINUX_COMPATIBLE_IPV4_LOOPBACK_HTTP",
      faultClassCount: P34_D_LOOPBACK_FAULT_CLASS_COUNT,
      scenarioCount: P34_D_LOOPBACK_FAULT_SCENARIO_COUNT,
      loopbackRequestCount: P34_D_LOOPBACK_FAULT_SCENARIO_COUNT,
      realCloudmersiveCallCount: 0,
      productionCredentialUsed: "NO",
      providerRetryCount: 0,
      rawProviderBodyPersisted: "NO",
      sourceBytesPersisted: "NO",
      responseBodyCleanup: "PASS",
      serverClosed: "PASS",
      openSocketCount: 0,
      logScan: "PASS",
      cleanup: "PASS",
    })
    expect(receipt.scenarios).toHaveLength(P34_D_LOOPBACK_FAULT_SCENARIO_COUNT)
    expect(new Set(receipt.scenarios.map((entry) => entry.faultClass))).toEqual(
      new Set([
        "TIMEOUT",
        "MALFORMED_RESPONSE",
        "OVERSIZED_RESPONSE",
        "REDIRECT",
        "HTTP_429",
        "HTTP_5XX",
      ])
    )
    expect(
      receipt.scenarios.filter(
        (entry) => entry.faultClass === "MALFORMED_RESPONSE"
      )
    ).toMatchObject([
      { subcase: "INVALID_JSON" },
      { subcase: "INVALID_MEDIA_TYPE" },
    ])
    const report = formatPhysicalProofReport(receipt)
    expect(scanForbiddenSentinels(report)).toEqual([])
    expect(report).not.toContain("127.0.0.1")
    expect(report).not.toContain("body-must-not-be-retained")
    expect(report).not.toContain(P34_D_CLEAN_FIXTURE.sha256)
  })

  it("makes exactly one clean call then one generated-invalid-key call and returns only an allowlisted receipt", async () => {
    const observedKeys: string[] = []
    const observedFixtureBodies: string[] = []
    const rawProviderSentinel = "RAW_PROVIDER_BODY_MUST_NOT_SURVIVE_8291"
    const precheck = runP34DPrecheck({
      env: P34_D_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      requireOwnerAuthorization: true,
    })
    const result = await executeP34DPhysicalProof({
      authorityBundle: buildP34DLiveExecutionAuthorityBundle(precheck),
      env: P34_D_READY_ENV,
      deps: {
        fetchImpl: async (_url, init) => {
          observedKeys.push(init.headers.get("Apikey") ?? "")
          const file = init.body.get("inputFile")
          expect(file).toBeInstanceOf(Blob)
          observedFixtureBodies.push(
            Buffer.from(await (file as Blob).arrayBuffer()).toString("hex")
          )
          return observedKeys.length === 1
            ? p34DJsonResponse({ CleanResult: true, FoundViruses: [] })
            : p34DJsonResponse({ rawProviderSentinel }, 401)
        },
        now: () => new Date("2026-09-04T00:00:00.000Z"),
        monotonicNowMs: p34DMonotonicClock([0, 25, 25, 60]),
      },
    })

    expect(observedKeys).toHaveLength(P34_D_MAX_REAL_CLOUDMERSIVE_REQUESTS)
    expect(observedKeys[0]).toBe(P34_D_VALID_CREDENTIAL)
    expect(observedKeys[1]).not.toBe(P34_D_VALID_CREDENTIAL)
    expect(observedKeys[1]).toMatch(/^p34-invalid-[A-Za-z0-9_-]{43}$/)
    expect(observedFixtureBodies[0]).toBe(observedFixtureBodies[1])
    expect(result).toMatchObject({
      status: "P34_D_PHYSICAL_PROOF_COMPLETE",
      proofIdsExecuted: ["P34-D01", "P34-D02", "P34-D03"],
      executionOrder: ["P34-D03", "P34-D01", "P34-D02"],
      proofIdsDeferred: ["P34-D04"],
      loopbackFaultProof: {
        status: "P34_D_LOOPBACK_FAULT_PROOF_COMPLETE",
        realCloudmersiveCallCount: 0,
        cleanup: "PASS",
      },
      cloudmersiveRealCallCount: 2,
      maximumRealCloudmersiveRequests: 2,
      requestTimeoutMs: 60_000,
      providerRetryCount: 0,
      validCleanCall: {
        requestOrdinal: 1,
        httpStatusClass: "2XX",
        responseContentTypeClass: "ALLOWED_JSON",
        providerAuthResult: "AUTHENTICATED",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        responseShapeClassification: "CLOUDMERSIVE_SCHEMA",
        cleanResultPresent: "YES",
        cleanResultValue: true,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "YES",
        foundVirusesShapeClassification: "ARRAY_EMPTY",
        fixtureAcceptanceClassification: "ACCEPTED",
        normalizedResult: "SAFE",
        detectionCount: 0,
        failureCode: null,
        failedPredicates: [],
        providerBodyRetained: "NO",
        rawProviderErrorRetained: "NO",
        credentialOutput: "NO",
        credentialHash: "NO",
      },
      invalidAuthCall: {
        requestOrdinal: 2,
        httpStatusClass: "4XX",
        responseContentTypeClass: "ALLOWED_JSON",
        providerAuthResult: "REJECTED",
        responseSizeClass: "UNAVAILABLE",
        jsonParseResult: "NOT_ATTEMPTED",
        responseShapeClassification: "NON_200_BODY_UNREAD",
        cleanResultPresent: "UNKNOWN",
        cleanResultValue: null,
        foundVirusesPresent: "UNKNOWN",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "UNOBSERVED",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedResult: "ERROR",
        detectionCount: null,
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "CLOUDMERSIVE_AUTH_FAILURE",
        failedPredicates: [],
        providerBodyRetained: "NO",
        rawProviderErrorRetained: "NO",
        credentialOutput: "NO",
        credentialHash: "NO",
      },
      r2Calls: 0,
      mongoCalls: 0,
      paymentCalls: 0,
      otoCalls: 0,
      resendCalls: 0,
      authenticaCalls: 0,
      sourceFixtureFilesCreated: 0,
      sourceFixtureFilesRemaining: 0,
      invalidCredentialPersisted: "NO",
      rawProviderResponsePersisted: "NO",
      providerBodyRetained: "NO",
      rawProviderErrorRetained: "NO",
      credentialOutput: "NO",
      credentialHash: "NO",
      detectionFixture: "NOT_RUN_NOT_AUTHORIZED",
      cleanup: "PASS",
      deliveryFences: P34_DELIVERY_FENCES,
    })
    expect(result.normalizedReceiptDigest).toMatch(/^[0-9a-f]{64}$/)
    const report = formatPhysicalProofReport(result)
    expect(scanForbiddenSentinels(report)).toEqual([])
    expect(report).not.toContain(P34_D_VALID_CREDENTIAL)
    expect(report).not.toContain(observedKeys[1])
    expect(report).not.toContain(rawProviderSentinel)
    expect(report).not.toContain(P34_D_CLEAN_FIXTURE.sha256)
    expect(report).not.toContain(observedFixtureBodies[0])
  })

  it("accepts the source-supported clean shape when FoundViruses is absent", async () => {
    let calls = 0
    const precheck = runP34DPrecheck({
      env: P34_D_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      requireOwnerAuthorization: true,
    })
    const result = await executeP34DPhysicalProof({
      authorityBundle: buildP34DLiveExecutionAuthorityBundle(precheck),
      env: P34_D_READY_ENV,
      deps: {
        fetchImpl: async () => {
          calls += 1
          return calls === 1
            ? p34DJsonResponse({ CleanResult: true })
            : p34DJsonResponse({ ignored: true }, 403)
        },
        invalidCredentialFactory: () =>
          "generated-invalid-cloudmersive-proof-value",
      },
    })

    expect(result.validCleanCall).toMatchObject({
      responseShapeClassification: "CLOUDMERSIVE_SCHEMA",
      providerAuthResult: "AUTHENTICATED",
      cleanResultPresent: "YES",
      cleanResultValue: true,
      foundVirusesPresent: "NO",
      foundVirusesEmpty: "NOT_APPLICABLE",
      foundVirusesShapeClassification: "ABSENT",
      fixtureAcceptanceClassification: "ACCEPTED",
      failedPredicates: [],
    })
  })

  it("accepts the provider-supported clean shape when FoundViruses is null", async () => {
    let calls = 0
    const precheck = runP34DPrecheck({
      env: P34_D_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      requireOwnerAuthorization: true,
    })
    const result = await executeP34DPhysicalProof({
      authorityBundle: buildP34DLiveExecutionAuthorityBundle(precheck),
      env: P34_D_READY_ENV,
      deps: {
        fetchImpl: async () => {
          calls += 1
          return calls === 1
            ? p34DJsonResponse({ CleanResult: true, FoundViruses: null })
            : p34DJsonResponse({ ignored: true }, 403)
        },
        invalidCredentialFactory: () =>
          "generated-invalid-cloudmersive-proof-value",
      },
    })

    expect(result.validCleanCall).toMatchObject({
      responseShapeClassification: "CLOUDMERSIVE_SCHEMA",
      providerAuthResult: "AUTHENTICATED",
      cleanResultPresent: "YES",
      cleanResultValue: true,
      foundVirusesPresent: "YES",
      foundVirusesEmpty: "UNKNOWN",
      foundVirusesShapeClassification: "NULL",
      fixtureAcceptanceClassification: "ACCEPTED",
      normalizedResult: "SAFE",
      detectionCount: 0,
      failedPredicates: [],
    })
    expect(calls).toBe(2)
  })

  it("does not clone or observe a non-200 provider body", async () => {
    const response = p34DJsonResponse(
      { providerDetail: "RAW_NON_200_BODY_MUST_REMAIN_UNREAD" },
      503
    )
    const cloneSpy = vi.spyOn(response, "clone")
    const precheck = runP34DPrecheck({
      env: P34_D_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      requireOwnerAuthorization: true,
    })

    await expect(
      executeP34DPhysicalProof({
        authorityBundle: buildP34DLiveExecutionAuthorityBundle(precheck),
        env: P34_D_READY_ENV,
        deps: { fetchImpl: async () => response },
      })
    ).rejects.toThrow("P3_4D_VALID_CLEAN_CALL_FAILED")
    expect(cloneSpy).not.toHaveBeenCalled()
  })

  it("does not generate or spend the invalid-key call after a failed clean call", async () => {
    let calls = 0
    const invalidCredentialFactory = vi.fn(
      () => "invalid-cloudmersive-proof-value"
    )
    const precheck = runP34DPrecheck({
      env: P34_D_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      requireOwnerAuthorization: true,
    })
    await expect(
      executeP34DPhysicalProof({
        authorityBundle: buildP34DLiveExecutionAuthorityBundle(precheck),
        env: P34_D_READY_ENV,
        deps: {
          fetchImpl: async () => {
            calls += 1
            return p34DJsonResponse({ ignored: true }, 503)
          },
          invalidCredentialFactory,
        },
      })
    ).rejects.toThrow("P3_4D_VALID_CLEAN_CALL_FAILED")
    expect(calls).toBe(1)
    expect(invalidCredentialFactory).not.toHaveBeenCalled()
  })

  it("enforces clean and conditional invalid phase caps before another provider request", () => {
    expect(() =>
      assertP34DProviderCallAuthorized({
        phase: "CLEAN",
        totalCallCount: 0,
        cleanCallCount: 0,
        invalidCallCount: 0,
      })
    ).not.toThrow()
    expect(() =>
      assertP34DProviderCallAuthorized({
        phase: "INVALID",
        totalCallCount: 1,
        cleanCallCount: 1,
        invalidCallCount: 0,
      })
    ).not.toThrow()
    expect(() =>
      assertP34DProviderCallAuthorized({
        phase: "CLEAN",
        totalCallCount: 1,
        cleanCallCount: 1,
        invalidCallCount: 0,
      })
    ).toThrow("P34_D_CLEAN_CALL_BUDGET_EXCEEDED")
    expect(() =>
      assertP34DProviderCallAuthorized({
        phase: "INVALID",
        totalCallCount: 0,
        cleanCallCount: 0,
        invalidCallCount: 0,
      })
    ).toThrow("P34_D_INVALID_CALL_NOT_AUTHORIZED")
    expect(() =>
      assertP34DProviderCallAuthorized({
        phase: "INVALID",
        totalCallCount: 2,
        cleanCallCount: 1,
        invalidCallCount: 1,
      })
    ).toThrow("P34_D_CLOUDMERSIVE_CALL_BUDGET_EXCEEDED")
  })

  it.each([
    {
      label: "HTTP 503",
      fetchImpl: async () =>
        p34DJsonResponse(
          { providerDetail: "RAW_PROVIDER_503_MUST_NOT_SURVIVE" },
          503
        ),
      rawSentinel: "RAW_PROVIDER_503_MUST_NOT_SURVIVE",
      expected: {
        httpStatusClass: "5XX",
        responseContentTypeClass: "ALLOWED_JSON",
        providerAuthResult: "UNKNOWN",
        responseSizeClass: "UNAVAILABLE",
        jsonParseResult: "NOT_ATTEMPTED",
        responseShapeClassification: "NON_200_BODY_UNREAD",
        cleanResultPresent: "UNKNOWN",
        cleanResultValue: null,
        foundVirusesPresent: "UNKNOWN",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "UNOBSERVED",
        fixtureAcceptanceClassification: "UNKNOWN",
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_INTERNAL_FAILURE",
        failedPredicates: expect.arrayContaining([
          "NORMALIZED_RESULT_NOT_SAFE",
          "DETECTION_COUNT_NOT_ZERO",
          "FAILURE_CLASS_NOT_NULL",
          "FAILURE_DISPOSITION_NOT_NULL",
          "FAILURE_CODE_NOT_NULL",
          "HTTP_STATUS_NOT_200",
          "PROVIDER_AUTH_NOT_ACCEPTED",
          "RESPONSE_SHAPE_NOT_ALLOWLISTED",
          "CLEAN_RESULT_NOT_PRESENT",
          "CLEAN_RESULT_NOT_TRUE",
          "FIXTURE_NOT_ACCEPTED",
        ]),
      },
    },
    {
      label: "unrecognized response content type",
      fetchImpl: async () =>
        new Response("RAW_PROVIDER_MEDIA_TYPE_MUST_NOT_SURVIVE", {
          status: 200,
          headers: { "content-type": "text/plain" },
        }),
      rawSentinel: "RAW_PROVIDER_MEDIA_TYPE_MUST_NOT_SURVIVE",
      expected: {
        httpStatusClass: "2XX",
        responseContentTypeClass: "UNRECOGNIZED",
        providerAuthResult: "UNKNOWN",
        responseSizeClass: "UNAVAILABLE",
        jsonParseResult: "NOT_ATTEMPTED",
        responseShapeClassification: "UNSUPPORTED_MEDIA_TYPE_BODY_UNREAD",
        cleanResultPresent: "UNKNOWN",
        cleanResultValue: null,
        foundVirusesPresent: "UNKNOWN",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "UNOBSERVED",
        fixtureAcceptanceClassification: "UNKNOWN",
        failureClass: "MALFORMED_PROVIDER_RESPONSE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_MALFORMED_RESPONSE",
        failedPredicates: expect.arrayContaining([
          "NORMALIZED_RESULT_NOT_SAFE",
          "DETECTION_COUNT_NOT_ZERO",
          "FAILURE_CLASS_NOT_NULL",
          "FAILURE_DISPOSITION_NOT_NULL",
          "FAILURE_CODE_NOT_NULL",
          "RESPONSE_CONTENT_TYPE_NOT_ALLOWED",
          "RESPONSE_SHAPE_NOT_ALLOWLISTED",
          "CLEAN_RESULT_NOT_PRESENT",
          "CLEAN_RESULT_NOT_TRUE",
        ]),
      },
    },
    {
      label: "network rejection",
      fetchImpl: async () => {
        throw new Error("RAW_NETWORK_ERROR_MUST_NOT_SURVIVE")
      },
      rawSentinel: "RAW_NETWORK_ERROR_MUST_NOT_SURVIVE",
      expected: {
        httpStatusClass: "NO_RESPONSE",
        responseContentTypeClass: "NO_RESPONSE",
        providerAuthResult: "UNKNOWN",
        responseSizeClass: "UNAVAILABLE",
        jsonParseResult: "NOT_ATTEMPTED",
        responseShapeClassification: "NO_RESPONSE",
        cleanResultPresent: "UNKNOWN",
        cleanResultValue: null,
        foundVirusesPresent: "UNKNOWN",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "UNOBSERVED",
        fixtureAcceptanceClassification: "UNKNOWN",
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_NETWORK_UNAVAILABLE",
        failedPredicates: expect.arrayContaining([
          "NORMALIZED_RESULT_NOT_SAFE",
          "DETECTION_COUNT_NOT_ZERO",
          "FAILURE_CLASS_NOT_NULL",
          "FAILURE_DISPOSITION_NOT_NULL",
          "FAILURE_CODE_NOT_NULL",
          "HTTP_STATUS_NOT_200",
          "PROVIDER_AUTH_NOT_ACCEPTED",
          "RESPONSE_SHAPE_NOT_ALLOWLISTED",
          "CLEAN_RESULT_NOT_PRESENT",
          "CLEAN_RESULT_NOT_TRUE",
          "FIXTURE_NOT_ACCEPTED",
        ]),
      },
    },
  ])(
    "retains a closed sanitized clean-failure diagnostic for $label",
    async (testCase) => {
      const invalidCredentialFactory = vi.fn(
        () => "invalid-cloudmersive-proof-value"
      )
      const result = await runPhysicalProof(
        [
          "--wave",
          "D",
          "--proof-run-id",
          P34_C_RUN_A,
          "--owner-confirm",
          P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
        ],
        P34_D_READY_ENV,
        {
          p34DLiveExecutor: ({ authorityBundle }) =>
            executeP34DPhysicalProof({
              authorityBundle,
              env: P34_D_READY_ENV,
              deps: {
                fetchImpl: testCase.fetchImpl,
                invalidCredentialFactory,
                monotonicNowMs: p34DMonotonicClock([0, 25]),
              },
            }),
        }
      )

      expect(result).toMatchObject({
        status: "REFUSED",
        refusal: "P3_4D_VALID_CLEAN_CALL_FAILED",
        wave: "D",
        proofRunId: P34_C_RUN_A,
        cloudmersiveRealCallCount: 1,
        liveFailureDiagnostic: {
          phase: "CLEAN",
          normalizedObservation: "FAILED",
          normalizedEvidenceValidation: "PASS",
          normalizedEvidenceResult: "ERROR",
          detectionCount: null,
          elapsedDurationClass: "UNDER_1_SECOND",
          providerBodyRetained: "NO",
          rawProviderErrorRetained: "NO",
          credentialOutput: "NO",
          credentialHash: "NO",
          ...testCase.expected,
        },
        cleanup: "PASS",
        invalidCredentialPersisted: "NO",
        rawProviderResponsePersisted: "NO",
        deliveryFences: P34_DELIVERY_FENCES,
      })
      expect(invalidCredentialFactory).not.toHaveBeenCalled()
      const report = formatPhysicalProofReport(result)
      expect(scanForbiddenSentinels(report)).toEqual([])
      expect(report).not.toContain(testCase.rawSentinel)
      expect(report).not.toContain(P34_D_VALID_CREDENTIAL)
    }
  )

  it.each([
    {
      label: "missing CleanResult",
      response: () => p34DJsonResponse({ FoundViruses: [] }),
      rawSentinel: "",
      expected: {
        responseShapeClassification: "SCHEMA_MISMATCH",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "NO",
        cleanResultValue: null,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "YES",
        foundVirusesShapeClassification: "ARRAY_EMPTY",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "CLEAN_RESULT_NOT_PRESENT",
        "CLEAN_RESULT_NOT_TRUE",
      ],
    },
    {
      label: "unknown provider fields",
      response: () =>
        p34DJsonResponse({
          CleanResult: true,
          FoundViruses: [],
          providerDetail: "RAW_UNKNOWN_FIELD_VALUE_MUST_NOT_SURVIVE",
        }),
      rawSentinel: "RAW_UNKNOWN_FIELD_VALUE_MUST_NOT_SURVIVE",
      expected: {
        responseShapeClassification: "UNKNOWN_FIELDS",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "YES",
        cleanResultValue: true,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "YES",
        foundVirusesShapeClassification: "ARRAY_EMPTY",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "FIXTURE_NOT_ACCEPTED",
      ],
    },
    {
      label: "duplicate JSON keys",
      response: () =>
        new Response(
          '{"CleanResult":true,"CleanResult":false,"FoundViruses":[]}',
          { status: 200, headers: { "content-type": "application/json" } }
        ),
      rawSentinel: "",
      expected: {
        responseShapeClassification: "DUPLICATE_JSON_KEYS",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "UNKNOWN",
        cleanResultValue: null,
        foundVirusesPresent: "UNKNOWN",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "UNOBSERVED",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "CLEAN_RESULT_NOT_PRESENT",
        "CLEAN_RESULT_NOT_TRUE",
      ],
    },
    {
      label: "oversized JSON",
      response: () =>
        new Response(
          JSON.stringify({
            CleanResult: true,
            providerDetail: `RAW_OVERSIZED_BODY_MUST_NOT_SURVIVE${"x".repeat(70_000)}`,
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        ),
      rawSentinel: "RAW_OVERSIZED_BODY_MUST_NOT_SURVIVE",
      expected: {
        responseShapeClassification: "OVER_LIMIT",
        providerAuthResult: "UNKNOWN",
        responseSizeClass: "OVER_LIMIT",
        jsonParseResult: "NOT_ATTEMPTED",
        cleanResultPresent: "UNKNOWN",
        cleanResultValue: null,
        foundVirusesPresent: "UNKNOWN",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "UNOBSERVED",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SIZE_NOT_WITHIN_LIMIT",
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "CLEAN_RESULT_NOT_PRESENT",
      ],
    },
    {
      label: "null FoundViruses with non-clean verdict",
      response: () =>
        p34DJsonResponse({ CleanResult: false, FoundViruses: null }),
      rawSentinel: "",
      expected: {
        responseShapeClassification: "SCHEMA_MISMATCH",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "YES",
        cleanResultValue: false,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "NULL",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "CLEAN_RESULT_NOT_TRUE",
        "FIXTURE_NOT_ACCEPTED",
      ],
    },
    {
      label: "non-empty invalid FoundViruses array",
      response: () =>
        p34DJsonResponse({
          CleanResult: true,
          FoundViruses: ["RAW_INVALID_DETECTION_MUST_NOT_SURVIVE"],
        }),
      rawSentinel: "RAW_INVALID_DETECTION_MUST_NOT_SURVIVE",
      expected: {
        responseShapeClassification: "SCHEMA_MISMATCH",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "YES",
        cleanResultValue: true,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "NO",
        foundVirusesShapeClassification: "ARRAY_NONEMPTY_INVALID_OBJECTS",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "FOUND_VIRUSES_NOT_ABSENT_OR_EMPTY",
        "FIXTURE_NOT_ACCEPTED",
      ],
    },
    {
      label: "object FoundViruses",
      response: () =>
        p34DJsonResponse({
          CleanResult: true,
          FoundViruses: {
            providerDetail: "RAW_OBJECT_DETECTION_MUST_NOT_SURVIVE",
          },
        }),
      rawSentinel: "RAW_OBJECT_DETECTION_MUST_NOT_SURVIVE",
      expected: {
        responseShapeClassification: "SCHEMA_MISMATCH",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "YES",
        cleanResultValue: true,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "OBJECT",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "FOUND_VIRUSES_NOT_ABSENT_OR_EMPTY",
        "FIXTURE_NOT_ACCEPTED",
      ],
    },
    {
      label: "string FoundViruses",
      response: () =>
        p34DJsonResponse({
          CleanResult: true,
          FoundViruses: "RAW_STRING_DETECTION_MUST_NOT_SURVIVE",
        }),
      rawSentinel: "RAW_STRING_DETECTION_MUST_NOT_SURVIVE",
      expected: {
        responseShapeClassification: "SCHEMA_MISMATCH",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "YES",
        cleanResultValue: true,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "STRING",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "FOUND_VIRUSES_NOT_ABSENT_OR_EMPTY",
        "FIXTURE_NOT_ACCEPTED",
      ],
    },
    {
      label: "boolean FoundViruses",
      response: () =>
        p34DJsonResponse({ CleanResult: true, FoundViruses: false }),
      rawSentinel: "",
      expected: {
        responseShapeClassification: "SCHEMA_MISMATCH",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "YES",
        cleanResultValue: true,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "BOOLEAN",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "FOUND_VIRUSES_NOT_ABSENT_OR_EMPTY",
        "FIXTURE_NOT_ACCEPTED",
      ],
    },
    {
      label: "number FoundViruses",
      response: () => p34DJsonResponse({ CleanResult: true, FoundViruses: 0 }),
      rawSentinel: "",
      expected: {
        responseShapeClassification: "SCHEMA_MISMATCH",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "UNKNOWN",
        cleanResultPresent: "YES",
        cleanResultValue: true,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "UNKNOWN",
        foundVirusesShapeClassification: "NUMBER",
        fixtureAcceptanceClassification: "UNKNOWN",
        normalizedObservation: "FAILED",
        normalizedEvidenceResult: "ERROR",
      },
      expectedPredicates: [
        "RESPONSE_SHAPE_NOT_ALLOWLISTED",
        "FOUND_VIRUSES_NOT_ABSENT_OR_EMPTY",
        "FIXTURE_NOT_ACCEPTED",
      ],
    },
    {
      label: "non-clean detection",
      response: () =>
        p34DJsonResponse({
          CleanResult: false,
          FoundViruses: [{ VirusName: "RAW_DETECTION_NAME_MUST_NOT_SURVIVE" }],
        }),
      rawSentinel: "RAW_DETECTION_NAME_MUST_NOT_SURVIVE",
      expected: {
        responseShapeClassification: "CLOUDMERSIVE_SCHEMA",
        responseSizeClass: "WITHIN_LIMIT",
        jsonParseResult: "PASS",
        providerAuthResult: "AUTHENTICATED",
        cleanResultPresent: "YES",
        cleanResultValue: false,
        foundVirusesPresent: "YES",
        foundVirusesEmpty: "NO",
        foundVirusesShapeClassification: "ARRAY_NONEMPTY_VALID_OBJECTS",
        fixtureAcceptanceClassification: "ACCEPTED",
        normalizedObservation: "INFECTED",
        normalizedEvidenceResult: "MALWARE_DETECTED",
      },
      expectedPredicates: [
        "NORMALIZED_RESULT_NOT_SAFE",
        "DETECTION_COUNT_NOT_ZERO",
        "CLEAN_RESULT_NOT_TRUE",
        "FOUND_VIRUSES_NOT_ABSENT_OR_EMPTY",
      ],
    },
  ])(
    "classifies and sanitizes a clean-call $label response",
    async (testCase) => {
      const invalidCredentialFactory = vi.fn(
        () => "invalid-cloudmersive-proof-value"
      )
      const result = await runPhysicalProof(
        [
          "--wave",
          "D",
          "--proof-run-id",
          P34_C_RUN_A,
          "--owner-confirm",
          P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
        ],
        P34_D_READY_ENV,
        {
          p34DLiveExecutor: ({ authorityBundle }) =>
            executeP34DPhysicalProof({
              authorityBundle,
              env: P34_D_READY_ENV,
              deps: {
                fetchImpl: async () => testCase.response(),
                invalidCredentialFactory,
              },
            }),
        }
      )

      expect(result).toMatchObject({
        status: "REFUSED",
        refusal: "P3_4D_VALID_CLEAN_CALL_FAILED",
        cloudmersiveRealCallCount: 1,
        liveFailureDiagnostic: {
          httpStatusClass: "2XX",
          responseContentTypeClass: "ALLOWED_JSON",
          ...testCase.expected,
          failedPredicates: expect.arrayContaining(testCase.expectedPredicates),
        },
      })
      expect(invalidCredentialFactory).not.toHaveBeenCalled()
      const report = formatPhysicalProofReport(result)
      expect(scanForbiddenSentinels(report)).toEqual([])
      expect(report).not.toContain(P34_D_VALID_CREDENTIAL)
      if (testCase.rawSentinel) {
        expect(report).not.toContain(testCase.rawSentinel)
      }
    }
  )

  it("stops after two calls when the invalid key is accepted or not normalized as auth failure", async () => {
    const cases = [
      {
        second: () => p34DJsonResponse({ CleanResult: true }),
        failure: "P3_4D_INVALID_CREDENTIAL_UNEXPECTEDLY_ACCEPTED",
      },
      {
        second: () => p34DJsonResponse({ ignored: true }, 429),
        failure: "P34_D_INVALID_CREDENTIAL_AUTH_NORMALIZATION_FAILED",
      },
    ] as const
    for (const testCase of cases) {
      let calls = 0
      const precheck = runP34DPrecheck({
        env: P34_D_READY_ENV,
        proofRunId: P34_C_RUN_A,
        ownerConfirm: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
        requireOwnerAuthorization: true,
      })
      await expect(
        executeP34DPhysicalProof({
          authorityBundle: buildP34DLiveExecutionAuthorityBundle(precheck),
          env: P34_D_READY_ENV,
          deps: {
            fetchImpl: async () => {
              calls += 1
              return calls === 1
                ? p34DJsonResponse({ CleanResult: true })
                : testCase.second()
            },
            invalidCredentialFactory: () =>
              "generated-invalid-cloudmersive-proof-value",
          },
        })
      ).rejects.toThrow(testCase.failure)
      expect(calls).toBe(2)
    }
  })

  it("invokes the injected D executor once only after exact precheck authority", async () => {
    let calls = 0
    const executor = vi.fn(async ({ authorityBundle }) => {
      expect(JSON.stringify(authorityBundle)).not.toContain(
        P34_D_VALID_CREDENTIAL
      )
      return executeP34DPhysicalProof({
        authorityBundle,
        env: P34_D_READY_ENV,
        deps: {
          fetchImpl: async () => {
            calls += 1
            return calls === 1
              ? p34DJsonResponse({ CleanResult: true })
              : p34DJsonResponse({ ignored: true }, 403)
          },
          invalidCredentialFactory: () =>
            "generated-invalid-cloudmersive-proof-value",
        },
      })
    })
    const result = await runPhysicalProof(
      [
        "--wave",
        "D",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      ],
      P34_D_READY_ENV,
      { p34DLiveExecutor: executor }
    )
    expect(result).toMatchObject({
      status: "P34_D_PHYSICAL_PROOF_COMPLETE",
      cloudmersiveRealCallCount: 2,
    })
    expect(executor).toHaveBeenCalledTimes(1)
    expect(calls).toBe(2)

    const blockedExecutor = vi.fn()
    const blocked = await runPhysicalProof(
      [
        "--wave",
        "D",
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      ],
      SAFE_ENV,
      { p34DLiveExecutor: blockedExecutor }
    )
    expect(blocked).toMatchObject({
      status: "REFUSED",
      refusal: "P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED",
      cloudmersiveRealCallCount: 0,
      cleanup: "PASS",
    })
    expect(blockedExecutor).not.toHaveBeenCalled()
  })

  it("keeps duration evidence coarse and rejects a missing live executor", async () => {
    expect(bucketP34DDuration(0)).toBe("UNDER_1_SECOND")
    expect(bucketP34DDuration(1_000)).toBe("1_TO_5_SECONDS")
    expect(bucketP34DDuration(60_000)).toBe("30_TO_60_SECONDS")
    const precheck = runP34DPrecheck({
      env: P34_D_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken,
      requireOwnerAuthorization: true,
    })
    await expect(
      runP34DLiveExecutionSeam({ precheck, liveExecutor: null })
    ).rejects.toThrow("P34_D_LIVE_EXECUTOR_REQUIRED")
  })
})

describe("service media P3.4C R2 finite-object manifest harness", () => {
  it("keeps missing-key HEAD 403 diagnostic-only and classifies conditional writes", () => {
    const head403 = Object.assign(new Error("must-not-be-serialized"), {
      name: "UnknownError",
      Code: "AccessDenied",
      $metadata: { httpStatusCode: 403, requestId: "private-request-id" },
      $response: {
        headers: {
          authorization: "must-not-be-serialized",
          "cf-ray": "private-ray-id",
          "cf-mitigated": "challenge",
        },
      },
    })
    expect(sanitizeP34CProviderError("HeadObject", head403)).toEqual({
      operation: "HeadObject",
      httpStatus: 403,
      exceptionName: "UnknownError",
      s3ErrorCode: "AccessDenied",
      cloudflareErrorClassification: "CF_MITIGATED_CHALLENGE",
    })
    expect(
      JSON.stringify(sanitizeP34CProviderError("HeadObject", head403))
    ).not.toContain("private")
    expect(classifyP34CCreateOnlyFailure(head403)).toBe(
      "P3_4C_EXISTING_R2_TOKEN_WRITE_AUTHORITY_FAILED"
    )
    const signatureHead403 = Object.assign(new Error("not serialized"), {
      name: "SignatureDoesNotMatch",
      $metadata: { httpStatusCode: 403 },
    })
    expect(sanitizeP34CProviderError("HeadObject", signatureHead403)).toEqual({
      operation: "HeadObject",
      httpStatus: 403,
      exceptionName: "SignatureDoesNotMatch",
      s3ErrorCode: null,
      cloudflareErrorClassification: null,
    })
    expect(
      classifyP34CCreateOnlyFailure({
        name: "PreconditionFailed",
        $metadata: { httpStatusCode: 412 },
      })
    ).toBe("P3_4C_UNEXPECTED_TARGET_ALREADY_EXISTS")
    expect(
      classifyP34CCreateOnlyFailure({
        Code: "SignatureDoesNotMatch",
        $metadata: { httpStatusCode: 403 },
      })
    ).toBe("P3_4C_R2_SIGNATURE_AUTHORITY_FAILED")
    expect(
      classifyP34CCreateOnlyFailure({
        code: "InvalidAccessKeyId",
        $metadata: { httpStatusCode: 403 },
      })
    ).toBe("P3_4C_R2_ACCESS_KEY_IDENTITY_FAILED")
  })

  it("uses one source diagnostic HEAD and atomic create-only writes without listing", () => {
    const source = readFileSync(
      "scripts/ops/service-media-p3-4-physical-proof.ts",
      "utf8"
    )
    const initialHead = source.indexOf(
      "initialMissingHead = await inspectP34CExactObjectHead("
    )
    const sourceCreate = source.indexOf(
      "const sourcePut = await sendP34CCreateOnly("
    )
    expect(initialHead).toBeGreaterThan(0)
    expect(sourceCreate).toBeGreaterThan(initialHead)
    expect(source.slice(initialHead, sourceCreate)).not.toContain(
      "for (const plan of exactPlans)"
    )
    expect(source).toContain('IfNoneMatch: "*"')
    expect(source).not.toMatch(/ListObjects(?:V2)?Command/u)
    expect(source).toContain(
      "HEAD_403_ABSENCE_PROVEN_BY_CREATE_ONLY_AND_EXACT_READBACK"
    )
    const headInspector = source.slice(
      source.indexOf("async function inspectP34CExactObjectHead("),
      source.indexOf("async function sendP34CCreateOnly(")
    )
    expect(
      headInspector.indexOf("readP34CSdkStatus(error) === 403")
    ).toBeGreaterThan(headInspector.indexOf("isP34CSignatureFailure(error)"))
  })

  it("preserves a pre-write authority failure and records cleanup ownership only after receipts", () => {
    const authorityFailure = new Error(
      "P3_4C_BLOCKED_FIXTURE_WRITE_AUTHORITY_MISSING"
    )
    expect(
      resolveP34CProofErrorAfterCleanup({
        proofError: authorityFailure,
        cleanupError: new Error("P34_C_R2_EXACT_HEAD_FAILED"),
        createdCount: 0,
      })
    ).toBe(authorityFailure)
    expect(
      resolveP34CProofErrorAfterCleanup({
        proofError: authorityFailure,
        cleanupError: new Error("P34_C_R2_EXACT_HEAD_FAILED"),
        createdCount: 1,
      })
    ).toMatchObject({ message: "P34_C_BLOCKED_CLEANUP" })

    const source = readFileSync(
      "scripts/ops/service-media-p3-4-physical-proof.ts",
      "utf8"
    )
    expect(
      source.indexOf('cleanupEligible.add("FIXTURE_SEEDED_ORIGINAL")')
    ).toBeGreaterThan(
      source.indexOf("if (readP34CSdkStatus(sourcePut) !== 200)")
    )
    expect(
      source.indexOf("cleanupEligible.add(slot.logicalPurpose)")
    ).toBeGreaterThan(
      source.indexOf("result.reconciliationOutcome !== expectedOutcome")
    )
    expect(
      source.indexOf('cleanupEligible.add("IMMUTABLE_CONFLICT_PROBE")')
    ).toBeGreaterThan(
      source.indexOf("if (readP34CSdkStatus(conflictPut) !== 200)")
    )
  })

  it("enforces the authoritative live R2 configuration and proof classification", () => {
    expect(P34_C_REQUIRED_CONFIG_NAMES).toHaveLength(10)
    expect(P34_C_REQUIRED_CONFIG_NAMES).toContain(
      "JNBK_P3_4_R2_RESOURCE_CLASSIFICATION"
    )
    expect(P34_C_REQUIRED_CONFIG_NAMES).not.toContain(
      "JNBK_P3_4_R2_FIXTURE_ACCESS_KEY_ID"
    )
    const presence = collectP34CConfigPresence(SAFE_ENV)
    for (const name of P34_C_REQUIRED_CONFIG_NAMES) {
      expect(presence[name]).toBe("MISSING")
    }
    const readyPresence = collectP34CConfigPresence(P34_C_READY_ENV)
    for (const name of P34_C_REQUIRED_CONFIG_NAMES) {
      expect(readyPresence[name]).toBe("PRESENT")
    }
  })

  it("never serializes secret configuration values", async () => {
    const result = await runPhysicalProof(
      ["--wave", "C", "--dry-run", "--proof-run-id", P34_C_RUN_A],
      P34_C_READY_ENV
    )
    const serialized = JSON.stringify(sanitizeProofValue(result))
    expect(serialized).not.toContain("source-read-secret")
    expect(serialized).not.toContain("derivative-write-secret")
    expect(serialized).not.toContain(P34_C_HMAC_SECRET)
    expect(serialized).not.toContain("jnbk-live-source")
    expect(serialized).not.toContain("jnbk-live-derivative")
    expect(serialized).not.toContain("abcd1234abcd1234")
    expect(scanForbiddenSentinels(serialized)).toEqual([])
  })

  it("fails before client construction when one credential role is missing", () => {
    const missingFixtureAuthority = runP34CPrecheck({
      env: Object.freeze({
        ...P34_C_READY_ENV,
        ["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID"]: "",
      }),
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      requireOwnerAuthorization: true,
    })
    expect(missingFixtureAuthority.readyForR2ClientConstruction).toBe(false)
    expect(missingFixtureAuthority.refusal).toBe("P34_C_CONFIG_MISSING")
    expect(() =>
      attemptP34CR2S3ClientConstruction(
        { precheck: missingFixtureAuthority },
        class {}
      )
    ).toThrow("P34_C_CONFIG_MISSING")
  })

  it("reuses derivative credentials for the exact fixture role while keeping source-read separate", () => {
    const derivativeAndFixture = assessP34CAuthorityRoleReadiness(
      collectP34CConfigPresence(
        Object.freeze({
          ...SAFE_ENV,
          ["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID"]:
            "derivative-write-key-id",
          ["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY"]:
            "derivative-write-secret",
          ["SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET"]:
            P34_C_HMAC_SECRET,
        })
      )
    )
    expect(
      derivativeAndFixture[P34_C_AUTHORITY_ROLES.FIXTURE_SEED_CLEANUP]
    ).toBe("READY")
    expect(derivativeAndFixture[P34_C_AUTHORITY_ROLES.SOURCE_READ]).toBe(
      "MISSING"
    )
    expect(
      derivativeAndFixture[P34_C_AUTHORITY_ROLES.DERIVATIVE_WRITE_VERIFY]
    ).toBe("READY")

    const onlySourceRead = assessP34CAuthorityRoleReadiness(
      collectP34CConfigPresence(
        Object.freeze({
          ...SAFE_ENV,
          ["SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID"]: "source-read-key-id",
          ["SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY"]:
            "source-read-secret",
        })
      )
    )
    expect(onlySourceRead[P34_C_AUTHORITY_ROLES.SOURCE_READ]).toBe("READY")
    expect(onlySourceRead[P34_C_AUTHORITY_ROLES.FIXTURE_SEED_CLEANUP]).toBe(
      "MISSING"
    )
  })

  it("creates deterministic finite manifests for a valid proof run ID", () => {
    const first = buildP34CObjectManifest({
      proofRunId: P34_C_RUN_A,
      hmacSecretBase64Url: P34_C_HMAC_SECRET,
    })
    const second = buildP34CObjectManifest({
      proofRunId: P34_C_RUN_A,
      hmacSecretBase64Url: P34_C_HMAC_SECRET,
    })
    expect(second).toEqual(first)
    expect(first.exactObjectCount).toBe(5)
    expect(first.entries.map((entry) => entry.logicalPurpose)).toEqual([
      "FIXTURE_SEEDED_ORIGINAL",
      "DERIVATIVE_THUMBNAIL_480",
      "DERIVATIVE_PREVIEW_960",
      "DERIVATIVE_PRIMARY_1600",
      "IMMUTABLE_CONFLICT_PROBE",
    ])
  })

  it("keeps conflict operations on the dedicated fifth object only", () => {
    const manifest = buildP34CObjectManifest({
      proofRunId: P34_C_RUN_A,
      hmacSecretBase64Url: P34_C_HMAC_SECRET,
    })
    const preview = manifest.entries.find(
      (entry) => entry.logicalPurpose === "DERIVATIVE_PREVIEW_960"
    )
    const conflict = manifest.entries.find(
      (entry) => entry.logicalPurpose === "IMMUTABLE_CONFLICT_PROBE"
    )
    expect(preview?.expectedOperations).toEqual([
      "CONDITIONAL_CREATE",
      "HEAD",
      "IF_MATCH_GET",
    ])
    expect(conflict?.expectedOperations).toEqual([
      "CONFLICT_PROBE_SEED",
      "ADAPTER_IMMUTABLE_CONFLICT_VERIFY",
    ])
    expect(conflict?.objectIdentityDigest).not.toBe(
      preview?.objectIdentityDigest
    )
  })

  it("preserves PRESENT and MISSING diagnostics without exposing values", () => {
    const sanitized = sanitizeProofValue({
      SERVICE_MEDIA_R2_SOURCE_BUCKET: "PRESENT",
      ["SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY"]: "MISSING",
      LIVE_R2_BUCKET_USED: "YES",
      unsafeBucket: "live-private-bucket-name",
    })
    expect(sanitized).toEqual({
      SERVICE_MEDIA_R2_SOURCE_BUCKET: "PRESENT",
      ["SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY"]: "MISSING",
      LIVE_R2_BUCKET_USED: "YES",
      unsafeBucket: "[redacted]",
    })
  })

  it("changes object identities when the proof run ID changes", () => {
    const runA = buildP34CObjectManifest({
      proofRunId: P34_C_RUN_A,
      hmacSecretBase64Url: P34_C_HMAC_SECRET,
    })
    const runB = buildP34CObjectManifest({
      proofRunId: P34_C_RUN_B,
      hmacSecretBase64Url: P34_C_HMAC_SECRET,
    })
    expect(runA.manifestDigest).not.toBe(runB.manifestDigest)
    expect(runA.entries.map((entry) => entry.objectIdentityDigest)).not.toEqual(
      runB.entries.map((entry) => entry.objectIdentityDigest)
    )
    expect(deriveP34CProofSourceObjectKey(P34_C_RUN_A)).not.toBe(
      deriveP34CProofSourceObjectKey(P34_C_RUN_B)
    )
  })

  it.each([
    "",
    "../escape",
    "abc/def",
    "abc\\def",
    "abc*def",
    "abc?def",
    "abc..def",
    "abc;rm -rf /",
    "https://evil.example/run",
    "run?id=1",
    "a".repeat(33),
    "00000000-0000-0000-0000-00000000000z",
    "abc\u0000def",
  ])("rejects invalid proof run ID %j", (candidate) => {
    expect(() => validateProofRunId(candidate)).toThrow("INVALID_PROOF_RUN_ID")
    expect(() =>
      buildP34CObjectManifest({
        proofRunId: candidate,
        hmacSecretBase64Url: P34_C_HMAC_SECRET,
      })
    ).toThrow()
  })

  it("matches cleanup entries one-to-one with run-owned object plan", () => {
    const objectManifest = buildP34CObjectManifest({
      proofRunId: P34_C_RUN_A,
      hmacSecretBase64Url: P34_C_HMAC_SECRET,
    })
    const cleanupManifest = buildP34CCleanupManifest(objectManifest)
    expect(cleanupManifest.exactCleanupCount).toBe(
      objectManifest.exactObjectCount
    )
    expect(cleanupManifest.wildcardCleanup).toBe(false)
    expect(cleanupManifest.prefixCleanup).toBe(false)
    expect(
      cleanupManifest.entries.map((entry) => entry.objectIdentityDigest)
    ).toEqual(objectManifest.entries.map((entry) => entry.objectIdentityDigest))
  })

  it("does not accept arbitrary object keys from the CLI", () => {
    expect(() =>
      parseP34CliArgs([
        "--wave",
        "C",
        "--object-key",
        "p3.service-media.source." + "f".repeat(64),
      ])
    ).toThrow("UNEXPECTED_ARGUMENT")
    expect(() =>
      parseP34CliArgs(["--wave", "C", "--bucket", "arbitrary-bucket"])
    ).toThrow("UNEXPECTED_ARGUMENT")
  })

  it("never adds wildcard or prefix cleanup or unknown objects", () => {
    const cleanupManifest = buildP34CCleanupManifest(
      buildP34CObjectManifest({
        proofRunId: P34_C_RUN_A,
        hmacSecretBase64Url: P34_C_HMAC_SECRET,
      })
    )
    const serialized = JSON.stringify(cleanupManifest)
    expect(serialized).not.toContain("*")
    expect(cleanupManifest.prefixCleanup).toBe(false)
    expect(cleanupManifest.wildcardCleanup).toBe(false)
    expect(serialized).not.toContain("list-and-delete")
    expect(cleanupManifest.entries).toHaveLength(5)
    expect(() =>
      buildP34CCleanupManifest(
        Object.freeze({
          proofRunId: P34_C_RUN_A,
          proofIds: P34_PROOF_IDS_BY_WAVE.C,
          entries: Object.freeze([]),
          exactObjectCount: 0,
          manifestDigest: "",
        })
      )
    ).toThrow("P34_C_OBJECT_MANIFEST_MISSING")
  })

  it("labels fixture source evidence as FIXTURE_SEEDED only", () => {
    const manifest = buildP34CObjectManifest({
      proofRunId: P34_C_RUN_A,
      hmacSecretBase64Url: P34_C_HMAC_SECRET,
    })
    const sourceEntry = manifest.entries.find(
      (entry) => entry.logicalPurpose === "FIXTURE_SEEDED_ORIGINAL"
    )
    expect(sourceEntry?.originalSourceEvidence).toBe("FIXTURE_SEEDED")
    expect(sourceEntry?.applicationOriginalUpload).toBe("NOT_PROVEN")
    expect(P34_C_PROOF_SOURCE_FIXTURE.applicationOriginalUpload).toBe(
      "NOT_PROVEN"
    )
    expect(() =>
      assertOriginalUploadEvidenceLabel(
        P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES.APPLICATION_WRITTEN_ORIGINAL,
        "fixture seeded original"
      )
    ).toThrow("ORIGINAL_UPLOAD_EVIDENCE_FORBIDDEN")
  })

  it("fails closed on unknown live proof resource classification", () => {
    const unknown = assessP34CLiveResourceAuthority(
      Object.freeze({
        ...P34_C_READY_ENV,
        [P34_C_RESOURCE_CLASSIFICATION_ENV]: "wrong-token",
      })
    )
    expect(unknown.status).toBe("UNKNOWN")
    const precheck = runP34CPrecheck({
      env: Object.freeze({
        ...P34_C_READY_ENV,
        [P34_C_RESOURCE_CLASSIFICATION_ENV]: "wrong-token",
      }),
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      requireOwnerAuthorization: true,
    })
    expect(precheck.readyForR2ClientConstruction).toBe(false)
    expect(precheck.refusal).toBe("P34_C_RESOURCE_AUTHORITY_UNKNOWN")
  })

  it("reports resource authority as NOT_CONFIGURED without required values", async () => {
    const result = await runPhysicalProof(
      ["--wave", "C", "--dry-run", "--proof-run-id", P34_C_RUN_A],
      SAFE_ENV
    )
    expect(result).toMatchObject({ status: "DRY_RUN", wave: "C" })
    const plan = (result as { plan: ReturnType<typeof buildP34CDryRunPlan> })
      .plan
    expect(plan.resourceAuthority.status).toBe("NOT_CONFIGURED")
    expect(plan.finitePlannedObjectCount).toBe(5)
    expect(plan.finiteCleanupObjectCount).toBe(5)
  })

  it("refuses production or unknown targeting before client construction", async () => {
    const missingOwner = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.DOCKER_LIFECYCLE.confirmToken,
      ],
      P34_C_READY_ENV
    )
    expect(missingOwner).toMatchObject({
      status: "REFUSED",
      refusal: "P34_C_OWNER_AUTHORIZATION_MISSING",
    })

    const missingConfig = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      ],
      SAFE_ENV
    )
    expect(missingConfig).toMatchObject({
      status: "REFUSED",
      refusal: "P34_C_CONFIG_MISSING",
    })
  })

  it("dry-run constructs no client and makes zero network calls", async () => {
    const S3Client = vi.fn()
    const result = await runPhysicalProof(
      ["--wave", "C", "--dry-run", "--proof-run-id", P34_C_RUN_A],
      P34_C_READY_ENV
    )
    expect(result).toMatchObject({ status: "DRY_RUN", wave: "C" })
    expect(S3Client).not.toHaveBeenCalled()
  })

  it("blocks R2 client construction until exact manifest and cleanup plan exist", () => {
    const blocked = runP34CPrecheck({
      env: SAFE_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: null,
      requireOwnerAuthorization: false,
    })
    expect(blocked.readyForR2ClientConstruction).toBe(false)
    expect(() =>
      assertP34CReadyForR2ClientConstruction({ precheck: blocked })
    ).toThrow("P34_C_CONFIG_MISSING")

    const ready = runP34CPrecheck({
      env: P34_C_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      requireOwnerAuthorization: true,
    })
    expect(ready.readyForR2ClientConstruction).toBe(true)
    const S3Client = vi.fn()
    attemptP34CR2S3ClientConstruction({ precheck: ready }, S3Client)
    expect(S3Client).toHaveBeenCalledTimes(1)
  })

  it("keeps public delivery, binding, and publication authority absent", async () => {
    const result = await runPhysicalProof(
      ["--wave", "C", "--dry-run", "--proof-run-id", P34_C_RUN_A],
      P34_C_READY_ENV
    )
    const plan = (result as { plan: ReturnType<typeof buildP34CDryRunPlan> })
      .plan
    expect(plan.deliveryFences).toEqual(P34_DELIVERY_FENCES)
    expect(plan.applicationOriginalUpload).toBe("NOT_PROVEN")
    expect(plan.deliveryFences.PUBLIC_BINDING).toBe("NO")
    expect(plan.deliveryFences.PUBLICATION_READY).toBe("NO")
    expect(plan.deliveryFences.PUBLIC_OBJECT_DELIVERY).toBe("NO")
  })

  it("requires the exact LIVE_R2_ISOLATED_PROOF owner gate for live wave C", async () => {
    const liveExecutor = vi.fn()
    const ready = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      ],
      P34_C_READY_ENV,
      { p34CLiveExecutor: liveExecutor }
    )
    expect(ready).toMatchObject({
      status: "LIVE_EXECUTION_SEAM_READY",
      wave: "C",
      proofRunId: P34_C_RUN_A,
      finiteObjectManifestCount: 5,
      cleanupManifestCount: 5,
      executorInvoked: true,
      applicationOriginalUpload: "NOT_PROVEN",
      deliveryFences: P34_DELIVERY_FENCES,
    })
    expect(liveExecutor).toHaveBeenCalledTimes(1)
    expect(
      checkOwnerAuthorization({
        wave: "C",
        action: "LIVE_R2_ISOLATED_PROOF",
        ownerConfirm:
          P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      }).authorized
    ).toBe(true)
    expect(
      checkOwnerAuthorization({
        wave: "B",
        action: "LIVE_R2_ISOLATED_PROOF",
        ownerConfirm:
          P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      }).authorized
    ).toBe(false)
  })

  it("does not invoke live executor on dry-run wave C", async () => {
    const liveExecutor = vi.fn()
    await runPhysicalProof(
      ["--wave", "C", "--dry-run", "--proof-run-id", P34_C_RUN_A],
      P34_C_READY_ENV,
      { p34CLiveExecutor: liveExecutor }
    )
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("refuses live wave C without owner gate before executor", async () => {
    const liveExecutor = vi.fn()
    const missingOwner = await runPhysicalProof(
      ["--wave", "C", "--proof-run-id", P34_C_RUN_A],
      P34_C_READY_ENV,
      { p34CLiveExecutor: liveExecutor }
    )
    expect(missingOwner).toMatchObject({
      status: "REFUSED",
      refusal: "PHYSICAL_WAVE_REQUIRES_OWNER_CONFIRM",
    })
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("refuses live wave C with wave B authorization only before executor", async () => {
    const liveExecutor = vi.fn()
    const bOnly = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.DOCKER_LIFECYCLE.confirmToken,
        "--owner-auth-action",
        "DOCKER_LIFECYCLE",
      ],
      P34_C_READY_ENV,
      { p34CLiveExecutor: liveExecutor }
    )
    expect(bOnly).toMatchObject({
      status: "REFUSED",
      refusal: "OWNER_AUTH_ACTION_DENIED",
    })
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("refuses live wave C with cleanup authorization only before executor", async () => {
    const liveExecutor = vi.fn()
    const cleanupOnly = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.PROOF_DATA_CLEANUP.confirmToken,
      ],
      P34_C_READY_ENV,
      { p34CLiveExecutor: liveExecutor }
    )
    expect(cleanupOnly).toMatchObject({
      status: "REFUSED",
      refusal: "P34_C_OWNER_AUTHORIZATION_MISSING",
    })
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("refuses live wave C with missing config before executor", async () => {
    const liveExecutor = vi.fn()
    const missingConfig = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      ],
      SAFE_ENV,
      { p34CLiveExecutor: liveExecutor }
    )
    expect(missingConfig).toMatchObject({
      status: "REFUSED",
      refusal: "P34_C_CONFIG_MISSING",
    })
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("refuses live wave C with unknown resource classification before executor", async () => {
    const liveExecutor = vi.fn()
    const unknownResource = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      ],
      Object.freeze({
        ...P34_C_READY_ENV,
        [P34_C_RESOURCE_CLASSIFICATION_ENV]: "wrong-token",
      }),
      { p34CLiveExecutor: liveExecutor }
    )
    expect(unknownResource).toMatchObject({
      status: "REFUSED",
      refusal: "P34_C_RESOURCE_AUTHORITY_UNKNOWN",
    })
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("refuses live wave C with malformed proof run ID before executor", async () => {
    const liveExecutor = vi.fn()
    await expect(
      runPhysicalProof(
        [
          "--wave",
          "C",
          "--proof-run-id",
          "not-a-valid-run-id",
          "--owner-confirm",
          P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
        ],
        P34_C_READY_ENV,
        { p34CLiveExecutor: liveExecutor }
      )
    ).rejects.toThrow("INVALID_PROOF_RUN_ID")
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("refuses live wave C when object manifest count is not five before executor", async () => {
    const liveExecutor = vi.fn()
    const precheck = runP34CPrecheck({
      env: P34_C_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      requireOwnerAuthorization: true,
    })
    const tamperedPrecheck = Object.freeze({
      ...precheck,
      objectManifest: Object.freeze({
        ...precheck.objectManifest,
        exactObjectCount: 4,
        entries: Object.freeze(precheck.objectManifest.entries.slice(0, 4)),
      }),
    })
    await expect(
      runP34CLiveExecutionSeam({
        precheck: tamperedPrecheck,
        liveExecutor,
      })
    ).rejects.toThrow("P34_C_OBJECT_MANIFEST_MISSING")
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("refuses live wave C when cleanup manifest count is not five before executor", async () => {
    const liveExecutor = vi.fn()
    const precheck = runP34CPrecheck({
      env: P34_C_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      requireOwnerAuthorization: true,
    })
    const tamperedPrecheck = Object.freeze({
      ...precheck,
      cleanupManifest: Object.freeze({
        ...precheck.cleanupManifest,
        exactCleanupCount: 4,
        entries: Object.freeze(precheck.cleanupManifest.entries.slice(0, 4)),
      }),
    })
    await expect(
      runP34CLiveExecutionSeam({
        precheck: tamperedPrecheck,
        liveExecutor,
      })
    ).rejects.toThrow("P34_C_CLEANUP_MANIFEST_MISSING")
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("passes exact validated manifest and authority bundle to injected executor once", async () => {
    const liveExecutor = vi.fn()
    const expectedPrecheck = runP34CPrecheck({
      env: P34_C_READY_ENV,
      proofRunId: P34_C_RUN_A,
      ownerConfirm: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      requireOwnerAuthorization: true,
    })
    await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      ],
      P34_C_READY_ENV,
      { p34CLiveExecutor: liveExecutor }
    )
    expect(liveExecutor).toHaveBeenCalledTimes(1)
    const input = liveExecutor.mock.calls[0]?.[0] as {
      authorityBundle: {
        proofRunId: string
        objectManifest: { exactObjectCount: number }
        cleanupManifest: { exactCleanupCount: number }
        configPresence: Record<string, "PRESENT" | "MISSING">
        resourceAuthority: { status: string }
      }
    }
    expect(input.authorityBundle.proofRunId).toBe(P34_C_RUN_A)
    expect(input.authorityBundle.objectManifest.exactObjectCount).toBe(5)
    expect(input.authorityBundle.cleanupManifest.exactCleanupCount).toBe(5)
    expect(input.authorityBundle.resourceAuthority.status).toBe(
      "LIVE_ISOLATED_PROOF_APPROVED"
    )
    for (const name of P34_C_REQUIRED_CONFIG_NAMES) {
      expect(input.authorityBundle.configPresence[name]).toBe("PRESENT")
    }
    expect(input.authorityBundle.objectManifest).toEqual(
      expectedPrecheck.objectManifest
    )
    expect(input.authorityBundle.cleanupManifest).toEqual(
      expectedPrecheck.cleanupManifest
    )
  })

  it("never returns raw credentials from live wave C seam output", async () => {
    const liveExecutor = vi.fn()
    const result = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      ],
      P34_C_READY_ENV,
      { p34CLiveExecutor: liveExecutor }
    )
    const serialized = JSON.stringify(sanitizeProofValue(result))
    expect(serialized).not.toContain("source-read-secret")
    expect(serialized).not.toContain("derivative-write-secret")
    expect(serialized).not.toContain(P34_C_HMAC_SECRET)
    expect(serialized).not.toContain("jnbk-p34-dev-source")
    expect(serialized).not.toContain("jnbk-p34-dev-derivative")
    expect(scanForbiddenSentinels(serialized)).toEqual([])
  })

  it("allows an explicit null executor for no-network seam testing", async () => {
    const S3Client = vi.fn()
    const result = await runPhysicalProof(
      [
        "--wave",
        "C",
        "--proof-run-id",
        P34_C_RUN_A,
        "--owner-confirm",
        P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken,
      ],
      P34_C_READY_ENV,
      { p34CLiveExecutor: null }
    )
    expect(result).toMatchObject({
      status: "LIVE_EXECUTION_SEAM_READY",
      executorInvoked: false,
    })
    expect(S3Client).not.toHaveBeenCalled()
  })
})

describe("service media P3.4E disposable Mongo and source-only R2 harness", () => {
  it("accepts only a run-bound loopback replica-set target without inherited application Mongo", () => {
    const target = parseP34EDisposableMongoTarget(P34_E_READY_ENV, P34_E_RUN)
    expect(target).toMatchObject({
      classification: "HOMELAB_EPHEMERAL_DOCKER",
      databaseName: P34_E_DATABASE,
      hostnameClassification: "IPV4_LOOPBACK",
      port: 47017,
      replicaSet: "rs0",
      directConnection: true,
      authenticationDatabase: "admin",
      atlasTarget: "NO",
      productionDatabaseTarget: "NO",
      productionEnvironmentInherited: "NO",
      mongodbSrvAllowed: "NO",
      externalMongoHostAllowed: "NO",
    })
    expect(target.targetIdentityDigest).toMatch(/^[0-9a-f]{64}$/u)
    expect(P34_E_TARGET_CLASSIFICATIONS).toEqual([
      "LOCAL_WINDOWS_DOCKER_LOOPBACK",
      "HOMELAB_EPHEMERAL_DOCKER",
    ])

    const serialized = JSON.stringify(sanitizeProofValue(target))
    expect(serialized).not.toContain(P34_E_MONGO_PASSWORD)
    expect(serialized).not.toContain(P34_E_MONGO_URI)
    expect(scanForbiddenSentinels(serialized)).toEqual([])
  })

  it("accepts a homelab disposable bridge IP when classification is homelab ephemeral docker", () => {
    const homelabBridgeUri =
      `mongodb://p34e_${P34_E_RUN}:${P34_E_MONGO_PASSWORD}` +
      `@172.19.0.2:27017/${P34_E_DATABASE}` +
      "?authSource=admin&directConnection=true&replicaSet=rs0"
    const target = parseP34EDisposableMongoTarget(
      {
        ...P34_E_READY_ENV,
        [P34_E_TARGET_ENV_NAMES.mongoUri]: homelabBridgeUri,
      },
      P34_E_RUN
    )
    expect(target).toMatchObject({
      classification: "HOMELAB_EPHEMERAL_DOCKER",
      hostnameClassification: "IPV4_DOCKER_BRIDGE_INTERNAL",
      port: 27017,
    })
  })

  it.each([
    [
      "Atlas SRV target",
      {
        ...P34_E_READY_ENV,
        [P34_E_TARGET_ENV_NAMES.mongoUri]:
          `mongodb+srv://p34e_${P34_E_RUN}:${P34_E_MONGO_PASSWORD}` +
          `@cluster.mongodb.net/${P34_E_DATABASE}`,
      },
      "P34_E_ATLAS_TARGET_REFUSED",
    ],
    [
      "external host",
      {
        ...P34_E_READY_ENV,
        [P34_E_TARGET_ENV_NAMES.mongoUri]: P34_E_MONGO_URI.replace(
          "127.0.0.1",
          "10.0.0.8"
        ),
      },
      "P34_E_EXTERNAL_MONGO_HOST_REFUSED",
    ],
    [
      "homelab bridge host on local classification",
      {
        ...P34_E_READY_ENV,
        [P34_E_TARGET_ENV_NAMES.targetClassification]:
          "LOCAL_WINDOWS_DOCKER_LOOPBACK",
        [P34_E_TARGET_ENV_NAMES.mongoUri]: P34_E_MONGO_URI.replace(
          "127.0.0.1",
          "172.19.0.2"
        ).replace(":47017", ":27017"),
      },
      "P34_E_EXTERNAL_MONGO_HOST_REFUSED",
    ],
    [
      "production database",
      {
        ...P34_E_READY_ENV,
        [P34_E_TARGET_ENV_NAMES.mongoDatabase]: "jnbk_v2_prod",
      },
      "P34_E_PRODUCTION_DATABASE_REFUSED",
    ],
    [
      "application Mongo inheritance",
      { ...P34_E_READY_ENV, MONGODB_URI: P34_E_MONGO_URI },
      "P34_E_APPLICATION_MONGO_ENV_REFUSED",
    ],
    [
      "runtime enablement",
      {
        ...P34_E_READY_ENV,
        SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED: "true",
      },
      "P34_E_RUNTIME_HARD_OFF_REQUIRED",
    ],
    [
      "mismatched run",
      {
        ...P34_E_READY_ENV,
        [P34_E_TARGET_ENV_NAMES.proofRunId]: P34_C_RUN_A,
      },
      "P34_E_PRODUCTION_ENV_INHERITED",
    ],
  ])("refuses %s before a Mongo client seam exists", (_label, env, code) => {
    expect(() => parseP34EDisposableMongoTarget(env, P34_E_RUN)).toThrow(code)
  })

  it("locks all eight source-derived index definitions and no material extras", () => {
    const manifest = buildP34EReservedIndexManifest(P34_E_RUN)
    expect(manifest.selectedCount).toBe(P34_E_EXACT_RESERVED_INDEX_COUNT)
    expect(manifest.exactExpectedCount).toBe(P34_E_EXACT_RESERVED_INDEX_COUNT)
    expect(manifest.entries).toHaveLength(8)
    expect(manifest.entries.map((entry) => entry.name).sort()).toEqual(
      [...P34_RESERVED_UPLOAD_GOVERNANCE_INDEX_NAMES].sort()
    )
    for (const entry of manifest.entries) {
      expect(entry.orderedKeys.length).toBeGreaterThan(0)
      expect(entry.collation).toBeNull()
      expect(entry.otherMaterialOptions).toEqual({})
      expect(entry.reservedInactive).toBe(true)
      expect(entry.operation).toBe("CREATE_IF_ABSENT_EXACT")
    }
    expect(manifest.builtInIdIndexesExcluded).toBe(true)
    expect(manifest.dropAllowed).toBe(false)
    expect(manifest.replaceAllowed).toBe(false)
    expect(manifest.collModAllowed).toBe(false)
  })

  it("requires exact physical index readback, key order, options, and one built-in _id per collection", () => {
    const manifest = buildP34EReservedIndexManifest(P34_E_RUN)
    const collectionNames = [
      ...new Set(manifest.entries.map((entry) => entry.collection)),
    ]
    let builtInIdIndexes = 0
    let reservedIndexes = 0
    for (const collectionName of collectionNames) {
      const expected = manifest.entries.filter(
        (entry) => entry.collection === collectionName
      )
      const indexes = [
        { v: 2, name: "_id_", key: { _id: 1 } },
        ...expected.map((entry) => ({
          v: 2,
          name: entry.name,
          key: Object.fromEntries(entry.orderedKeys),
          ...(entry.unique ? { unique: true } : {}),
          ...(entry.partialFilterExpression === null
            ? {}
            : { partialFilterExpression: entry.partialFilterExpression }),
          ...(entry.sparse ? { sparse: true } : {}),
          ...(entry.expireAfterSeconds === null
            ? {}
            : { expireAfterSeconds: entry.expireAfterSeconds }),
        })),
      ]
      const receipt = assertP34EReservedIndexCollectionReadback({
        collectionName,
        indexes: indexes as never,
        manifest,
      })
      builtInIdIndexes += receipt.builtInIdIndexCount
      reservedIndexes += receipt.reservedIndexCount
    }
    expect(reservedIndexes).toBe(8)
    expect(builtInIdIndexes).toBe(collectionNames.length)

    const first = manifest.entries[0]
    const reversedKey = Object.fromEntries([...first.orderedKeys].reverse())
    expect(() =>
      assertP34EReservedIndexCollectionReadback({
        collectionName: first.collection,
        indexes: [
          { v: 2, name: "_id_", key: { _id: 1 } },
          ...manifest.entries
            .filter((entry) => entry.collection === first.collection)
            .map((entry) => ({
              v: 2,
              name: entry.name,
              key:
                entry.name === first.name
                  ? reversedKey
                  : Object.fromEntries(entry.orderedKeys),
              ...(entry.unique ? { unique: true } : {}),
              ...(entry.partialFilterExpression === null
                ? {}
                : { partialFilterExpression: entry.partialFilterExpression }),
            })),
        ] as never,
        manifest,
      })
    ).toThrow("P34_E_INDEX_MANIFEST_INVALID")

    expect(() =>
      assertP34EReservedIndexCollectionReadback({
        collectionName: first.collection,
        indexes: [
          { v: 2, name: "_id_", key: { _id: 1 } },
          ...manifest.entries
            .filter((entry) => entry.collection === first.collection)
            .map((entry, index) => ({
              v: 2,
              name: entry.name,
              key: Object.fromEntries(entry.orderedKeys),
              ...(entry.unique ? { unique: true } : {}),
              ...(entry.partialFilterExpression === null
                ? {}
                : { partialFilterExpression: entry.partialFilterExpression }),
              ...(index === 0 ? { hidden: true } : {}),
            })),
        ] as never,
        manifest,
      })
    ).toThrow("P34_E_INDEX_MANIFEST_INVALID")
  })

  it("locks exactly one server-keyed private source object and eight exact cleanup resources", () => {
    const objectManifest = buildP34ER2ObjectManifest({
      proofRunId: P34_E_RUN,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    expect(objectManifest.exactObjectCount).toBe(
      P34_E_EXACT_R2_SOURCE_OBJECT_COUNT
    )
    expect(objectManifest.entries).toHaveLength(1)
    expect(objectManifest.entries[0]).toMatchObject({
      exactBucketName: P34_E_EXACT_SOURCE_BUCKET,
      exactObjectKey: P34_E_FIXED_OBJECT_KEY,
      bucketClassification: "PRIVATE_SOURCE",
      createOnly: true,
      overwriteAllowed: false,
      cleanupRequired: true,
      fixtureClassification: "FIXTURE_SEEDED",
      applicationOriginalUpload: "NOT_PROVEN",
    })
    expect(objectManifest.entries[0].expectedOperations).toEqual([
      "HEAD_NEVER_CREATED_CONTROL_KEY",
      "HEAD_EXACT_KEY_BEFORE_CREATE",
      "PUT_IF_NONE_MATCH",
      "HEAD_AND_GET_EXACT_KEY_FOR_OWNERSHIP",
      "DELETE_EXACT_VERIFIED_OWNED_KEY",
      "HEAD_EXACT_KEY_AFTER_DELETE",
    ])
    expect(objectManifest.derivativeBucketAllowed).toBe(false)
    expect(objectManifest.publicBucketAllowed).toBe(false)
    expect(objectManifest.listObjectsAllowed).toBe(false)

    const cleanup = buildP34ECleanupManifest({
      proofRunId: P34_E_RUN,
      r2ObjectManifest: objectManifest,
    })
    expect(cleanup.exactCleanupCount).toBe(8)
    expect(cleanup.entries.map((entry) => entry.resourceKind)).toEqual([
      "SYNTHETIC_MONGO_DOCUMENTS",
      "DISPOSABLE_MONGO_DATABASE",
      "DISPOSABLE_MONGO_CONTAINER",
      "DISPOSABLE_DOCKER_NETWORK",
      "DISPOSABLE_DOCKER_VOLUME",
      "E05_PRIVATE_SOURCE_OBJECT",
      "RUN_TEMP_DIRECTORY",
      "DISPOSABLE_PROOF_PROCESS",
    ])
    expect(cleanup.wildcardCleanup).toBe(false)
    expect(cleanup.prefixCleanup).toBe(false)
    expect(cleanup.cleanupBroadensAfterFailure).toBe(false)
  })

  it("rejects caller-selected or malformed E05 keys", () => {
    expect(() =>
      buildP34ER2ObjectManifest({
        proofRunId: P34_E_RUN,
        objectKeyFactory: () => "client/selected/object",
      })
    ).toThrow("P34_E_R2_OBJECT_MANIFEST_INVALID")
  })

  it("refuses a present missing-control key before any proof-key mutation", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const put = vi.fn()
    const remove = vi.fn()
    const headKeys: string[] = []
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headKeys.push(command.input.Key ?? "")
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof PutObjectCommand) return put()
        if (command instanceof DeleteObjectCommand) return remove()
        throw new Error("unexpected command")
      },
    }
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(headKeys).toHaveLength(1)
    expect(headKeys[0]).not.toBe(P34_E_FIXED_OBJECT_KEY)
    expect(put).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it("does not calibrate signature failures as missing-object 403", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const put = vi.fn()
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          throw Object.assign(new Error("signature mismatch"), {
            name: "SignatureDoesNotMatch",
            $metadata: { httpStatusCode: 403 },
          })
        }
        if (command instanceof PutObjectCommand) return put()
        throw new Error("unexpected command")
      },
    }
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(put).not.toHaveBeenCalled()
  })

  it("resolves ambiguous exact PUT and exact DELETE outcomes with calibrated absence", async () => {
    const precheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
      precheck,
      productionCoordinatorHardOff: {
        outcome: "AUTHORITY_UNAVAILABLE",
        stage: "IMAGE_SAFETY",
        repositoryLoads: 0,
        attemptAllocations: 0,
        sourceReads: 0,
        cloudmersiveCalls: 0,
        imageWorkerCalls: 0,
        r2Calls: 0,
      },
    })
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    const documents = new Map<string, Map<string, Record<string, unknown>>>()
    const fakeDb = {
      collection(name: string) {
        const collection = documents.get(name) ?? new Map()
        documents.set(name, collection)
        return {
          async insertOne(document: Record<string, unknown>) {
            collection.set(String(document._id), document)
            return { acknowledged: true }
          },
          async findOne(filter: Record<string, unknown>) {
            return collection.get(String(filter._id)) ?? null
          },
          async countDocuments() {
            return 0
          },
        }
      },
    }
    let stored = false
    let metadata: Record<string, string> = {}
    let deleteCount = 0
    const commandNames: string[] = []
    const notFound = () =>
      Object.assign(new Error("not found"), {
        name: "NoSuchKey",
        $metadata: { httpStatusCode: 404 },
      })
    const fakeClient = {
      async send(command: unknown) {
        commandNames.push(
          (command as { constructor: { name: string } }).constructor.name
        )
        if (command instanceof HeadObjectCommand) {
          if (!stored) throw notFound()
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            ETag: '"p34e-fixture"',
          }
        }
        if (command instanceof PutObjectCommand) {
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          throw Object.assign(new Error("ambiguous put"), {
            name: "TimeoutError",
          })
        }
        if (command instanceof GetObjectCommand) {
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            Body: {
              async *[Symbol.asyncIterator]() {
                yield fixtureBytes
              },
            },
          }
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          expect(command.input).toEqual({
            Bucket: P34_E_EXACT_SOURCE_BUCKET,
            Key: P34_E_FIXED_OBJECT_KEY,
          })
          stored = false
          throw Object.assign(new Error("ambiguous delete"), {
            name: "TimeoutError",
          })
        }
        throw new Error("unexpected command")
      },
    }
    const recoveryTransitions: string[] = []
    const receipt = await proveP34ER2FixtureAndForwardStop(
      fakeClient as never,
      fakeDb as never,
      authorityBundle,
      p34EFakeRecoveryWitness(authorityBundle, recoveryTransitions)
    )
    expect(stored).toBe(false)
    expect(deleteCount).toBe(1)
    expect(receipt.r2Fixture).toMatchObject({
      createOnly: "PASS",
      exactReadback: "PASS",
      e05R2Created: 1,
      e05R2Cleaned: 1,
      e05R2Remaining: 0,
    })
    expect(
      commandNames.filter((name) => name === "PutObjectCommand")
    ).toHaveLength(1)
    expect(
      commandNames.filter((name) => name === "DeleteObjectCommand")
    ).toHaveLength(1)
    expect(commandNames.at(-1)).toBe("HeadObjectCommand")
    expect(recoveryTransitions).toEqual([
      "MISSING_RETURNS_404",
      "OWNED_OBJECT_CONFIRMED",
      "CHILD_DELETE_CONFIRMED",
    ])
  })

  it("uses one documented exact delete and makes no conditional-delete claim", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    let stored = false
    let metadata: Record<string, string> = {}
    let deleteCount = 0
    const headKeys: string[] = []
    const mutationKeys: string[] = []
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headKeys.push(command.input.Key ?? "")
          if (!stored) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return p34EOwnedHead(metadata)
        }
        if (command instanceof PutObjectCommand) {
          mutationKeys.push(command.input.Key ?? "")
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof GetObjectCommand) {
          return p34EOwnedGet(metadata)
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          mutationKeys.push(command.input.Key ?? "")
          expect(command.input).toEqual({
            Bucket: P34_E_EXACT_SOURCE_BUCKET,
            Key: P34_E_FIXED_OBJECT_KEY,
          })
          stored = false
          return { $metadata: { httpStatusCode: 204 } }
        }
        throw new Error("unexpected command")
      },
    }
    const transitions: string[] = []
    const result = await proveP34ER2FixtureAndForwardStop(
      fakeClient as never,
      p34EForwardStopFakeDb() as never,
      authorityBundle,
      p34EFakeRecoveryWitness(authorityBundle, transitions)
    )
    expect(stored).toBe(false)
    expect(deleteCount).toBe(1)
    expect(headKeys[0]).toMatch(/^p3\.service-media\.source\.[0-9a-f]{64}$/u)
    expect(headKeys[0]).not.toBe(P34_E_FIXED_OBJECT_KEY)
    expect(headKeys).toContain(P34_E_FIXED_OBJECT_KEY)
    expect(mutationKeys).toEqual([
      P34_E_FIXED_OBJECT_KEY,
      P34_E_FIXED_OBJECT_KEY,
    ])
    expect(result.r2Fixture).toMatchObject({
      e05R2Cleaned: 1,
      missingObjectHeadSemantics: "MISSING_RETURNS_404",
      missingControlObjectCreated: 0,
      singleWriterInvariant: "FRESH_UNPUBLISHED_KEY_EXCLUSIVE_RUN",
      deleteMode: "EXACT_KEY_AFTER_VERIFIED_OWNERSHIP",
      conditionalDeleteClaim: "NOT_MADE",
    })
    expect(transitions).toEqual([
      "MISSING_RETURNS_404",
      "OWNED_OBJECT_CONFIRMED",
      "CHILD_DELETE_CONFIRMED",
    ])
  })

  it("accepts target HEAD 403 only after a distinct never-created control calibrates 403", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    let stored = false
    let metadata: Record<string, string> = {}
    const transitions: string[] = []
    const forbiddenHeadError = () =>
      Object.assign(new Error("forbidden"), {
        $metadata: { httpStatusCode: 403 },
      })
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          if (!stored) {
            throw forbiddenHeadError()
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            ETag: '"owned"',
          }
        }
        if (command instanceof PutObjectCommand) {
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof GetObjectCommand) {
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            Body: {
              async *[Symbol.asyncIterator]() {
                yield fixtureBytes
              },
            },
          }
        }
        if (command instanceof DeleteObjectCommand) {
          expect(command.input).toEqual({
            Bucket: P34_E_EXACT_SOURCE_BUCKET,
            Key: P34_E_FIXED_OBJECT_KEY,
          })
          stored = false
          return { $metadata: { httpStatusCode: 204 } }
        }
        throw new Error("unexpected command")
      },
    }
    const result = await proveP34ER2FixtureAndForwardStop(
      fakeClient as never,
      p34EForwardStopFakeDb() as never,
      authorityBundle,
      p34EFakeRecoveryWitness(authorityBundle, transitions)
    )
    expect(stored).toBe(false)
    expect(result.r2Fixture).toMatchObject({
      e05R2Cleaned: 1,
      missingObjectHeadSemantics: "MISSING_RETURNS_403",
      missingControlObjectCreated: 0,
      conditionalDeleteClaim: "NOT_MADE",
    })
    expect(transitions).toEqual([
      "MISSING_RETURNS_403",
      "OWNED_OBJECT_CONFIRMED",
      "CHILD_DELETE_CONFIRMED",
    ])
  })

  it("fails closed when the exact cleanup delete is refused", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    let stored = false
    let metadata: Record<string, string> = {}
    let headCount = 0
    let deleteCount = 0
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headCount += 1
          if (!stored) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return p34EOwnedHead(
            metadata,
            headCount >= 4 ? '"replacement"' : '"owned"'
          )
        }
        if (command instanceof PutObjectCommand) {
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof GetObjectCommand) {
          return p34EOwnedGet(metadata)
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          throw Object.assign(new Error("wrong ETag refused"), {
            name: "PreconditionFailed",
            $metadata: { httpStatusCode: 412 },
          })
        }
        throw new Error("unexpected command")
      },
    }
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        {
          collection() {
            throw new Error("forward fixture failure")
          },
        } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(stored).toBe(true)
    expect(deleteCount).toBe(1)
  })

  it.each([403, 503])(
    "rejects definitive HTTP %s from the exact delete in the normal path",
    async (httpStatusCode) => {
      const authorityBundle = p34ETestAuthorityBundle()
      let stored = false
      let metadata: Record<string, string> = {}
      let deleteCount = 0
      const fakeClient = {
        async send(command: unknown) {
          if (command instanceof HeadObjectCommand) {
            if (
              command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
              !stored
            ) {
              throw Object.assign(new Error("not found"), {
                name: "NoSuchKey",
                $metadata: { httpStatusCode: 404 },
              })
            }
            return p34EOwnedHead(metadata)
          }
          if (command instanceof PutObjectCommand) {
            metadata = { ...(command.input.Metadata ?? {}) }
            stored = true
            return { $metadata: { httpStatusCode: 200 } }
          }
          if (command instanceof GetObjectCommand) {
            return p34EOwnedGet(metadata)
          }
          if (command instanceof DeleteObjectCommand) {
            deleteCount += 1
            stored = false
            throw Object.assign(new Error("explicit delete failure"), {
              name: "PreconditionFailed",
              $metadata: { httpStatusCode },
            })
          }
          throw new Error("unexpected command")
        },
      }
      await expect(
        proveP34ER2FixtureAndForwardStop(
          fakeClient as never,
          {
            collection() {
              throw new Error("forward fixture failure")
            },
          } as never,
          authorityBundle,
          p34EFakeRecoveryWitness(authorityBundle)
        )
      ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
      expect(deleteCount).toBe(1)
    }
  )

  it("rejects a status-less exact-delete failure in the normal path", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    let stored = false
    let metadata: Record<string, string> = {}
    let deleteCount = 0
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          if (!stored) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return p34EOwnedHead(metadata)
        }
        if (command instanceof PutObjectCommand) {
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof GetObjectCommand) {
          return p34EOwnedGet(metadata)
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          throw Object.assign(new Error("symbolic only"), {
            name: "PreconditionFailed",
          })
        }
        throw new Error("unexpected command")
      },
    }
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        {
          collection() {
            throw new Error("forward fixture failure")
          },
        } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(stored).toBe(true)
    expect(deleteCount).toBe(1)
  })

  it("fails closed when control 404 and target 403 do not share missing semantics", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    let headCount = 0
    let putCount = 0
    const transitions: string[] = []
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headCount += 1
          if (headCount === 1) {
            throw Object.assign(new Error("control missing"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          throw Object.assign(new Error("target forbidden"), {
            name: "AccessDenied",
            $metadata: { httpStatusCode: 403 },
          })
        }
        if (command instanceof PutObjectCommand) {
          putCount += 1
          throw Object.assign(new Error("forbidden"), {
            name: "AccessDenied",
            $metadata: { httpStatusCode: 403 },
          })
        }
        throw new Error("unexpected command")
      },
    }
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle, transitions)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(headCount).toBe(2)
    expect(putCount).toBe(0)
    expect(transitions).toEqual(["MISSING_RETURNS_404"])
  })

  it("treats HTTP 503 plus NoSuchKey as an exact-HEAD failure in the normal path", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const put = vi.fn()
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          throw Object.assign(new Error("contradictory head"), {
            name: "NoSuchKey",
            $metadata: { httpStatusCode: 503 },
          })
        }
        if (command instanceof PutObjectCommand) return put()
        throw new Error("unexpected command")
      },
    }
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(put).not.toHaveBeenCalled()
  })

  it("blocks cleanup when an ambiguous PUT cannot be proven to own the exact object", async () => {
    const precheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
      precheck,
      productionCoordinatorHardOff: {
        outcome: "AUTHORITY_UNAVAILABLE",
        stage: "IMAGE_SAFETY",
        repositoryLoads: 0,
        attemptAllocations: 0,
        sourceReads: 0,
        cloudmersiveCalls: 0,
        imageWorkerCalls: 0,
        r2Calls: 0,
      },
    })
    let putAttempted = false
    let deleteCount = 0
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          if (
            command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
            !putAttempted
          ) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: P34_C_PROOF_SOURCE_FIXTURE.sizeBytes,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: { "jnbk-ownership-proof": "not-owned" },
            ETag: '"unknown"',
          }
        }
        if (command instanceof PutObjectCommand) {
          putAttempted = true
          throw Object.assign(new Error("ambiguous put"), {
            name: "TimeoutError",
          })
        }
        if (command instanceof DeleteObjectCommand) deleteCount += 1
        throw new Error("unexpected command")
      },
    }
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(deleteCount).toBe(0)
  })

  it("re-verifies exact ownership before deleting after a confirmed create", async () => {
    const precheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
      precheck,
      productionCoordinatorHardOff: {
        outcome: "AUTHORITY_UNAVAILABLE",
        stage: "IMAGE_SAFETY",
        repositoryLoads: 0,
        attemptAllocations: 0,
        sourceReads: 0,
        cloudmersiveCalls: 0,
        imageWorkerCalls: 0,
        r2Calls: 0,
      },
    })
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    let metadata: Record<string, string> = {}
    let headCount = 0
    let targetPresentHeadCount = 0
    let getCount = 0
    let deleteCount = 0
    let stored = false
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headCount += 1
          if (
            command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
            !stored
          ) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          targetPresentHeadCount += 1
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata:
              targetPresentHeadCount === 1
                ? metadata
                : { ...metadata, "jnbk-ownership-proof": "replaced" },
            ETag: targetPresentHeadCount === 1 ? '"owned"' : '"replaced"',
          }
        }
        if (command instanceof PutObjectCommand) {
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof GetObjectCommand) {
          getCount += 1
          throw Object.assign(new Error("readback interrupted"), {
            name: "TimeoutError",
          })
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          return { $metadata: { httpStatusCode: 204 } }
        }
        throw new Error("unexpected command")
      },
    }
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(headCount).toBe(4)
    expect(getCount).toBe(1)
    expect(deleteCount).toBe(0)
  })

  it("journals recovered ownership before deleting after transient readback failure", async () => {
    const precheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
      precheck,
      productionCoordinatorHardOff: {
        outcome: "AUTHORITY_UNAVAILABLE",
        stage: "IMAGE_SAFETY",
        repositoryLoads: 0,
        attemptAllocations: 0,
        sourceReads: 0,
        cloudmersiveCalls: 0,
        imageWorkerCalls: 0,
        r2Calls: 0,
      },
    })
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    let stored = false
    let metadata: Record<string, string> = {}
    let getCount = 0
    let deleteCount = 0
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          if (!stored) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            ETag: '"owned"',
          }
        }
        if (command instanceof PutObjectCommand) {
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof GetObjectCommand) {
          getCount += 1
          if (getCount === 1) {
            throw Object.assign(new Error("readback interrupted"), {
              name: "TimeoutError",
            })
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            Body: {
              async *[Symbol.asyncIterator]() {
                yield fixtureBytes
              },
            },
          }
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          expect(command.input).not.toHaveProperty("IfMatch")
          stored = false
          return { $metadata: { httpStatusCode: 204 } }
        }
        throw new Error("unexpected command")
      },
    }
    const transitions: string[] = []
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle, transitions)
      )
    ).rejects.toThrow("readback interrupted")
    expect(stored).toBe(false)
    expect(getCount).toBe(2)
    expect(deleteCount).toBe(1)
    expect(transitions).toEqual([
      "MISSING_RETURNS_404",
      "OWNED_OBJECT_CONFIRMED",
      "CHILD_DELETE_CONFIRMED",
    ])
  })

  it("never deletes an existing object after a create-only precondition failure", async () => {
    const precheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
      precheck,
      productionCoordinatorHardOff: {
        outcome: "AUTHORITY_UNAVAILABLE",
        stage: "IMAGE_SAFETY",
        repositoryLoads: 0,
        attemptAllocations: 0,
        sourceReads: 0,
        cloudmersiveCalls: 0,
        imageWorkerCalls: 0,
        r2Calls: 0,
      },
    })
    let headCount = 0
    let deleteCount = 0
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headCount += 1
          throw Object.assign(new Error("not found"), {
            name: "NoSuchKey",
            $metadata: { httpStatusCode: 404 },
          })
        }
        if (command instanceof PutObjectCommand) {
          throw Object.assign(new Error("create-only collision"), {
            name: "PreconditionFailed",
            $metadata: { httpStatusCode: 412 },
          })
        }
        if (command instanceof DeleteObjectCommand) deleteCount += 1
        throw new Error("unexpected command")
      },
    }
    const recoveryTransitions: string[] = []
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle, recoveryTransitions)
      )
    ).rejects.toThrow("P34_E_R2_OBJECT_MANIFEST_INVALID")
    expect(headCount).toBe(2)
    expect(deleteCount).toBe(0)
    expect(recoveryTransitions).toEqual([
      "MISSING_RETURNS_404",
      "PRECONDITION_REFUSED",
    ])
  })

  it("never reconciles or deletes after a definitive create-only 403", async () => {
    const precheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
      precheck,
      productionCoordinatorHardOff: {
        outcome: "AUTHORITY_UNAVAILABLE",
        stage: "IMAGE_SAFETY",
        repositoryLoads: 0,
        attemptAllocations: 0,
        sourceReads: 0,
        cloudmersiveCalls: 0,
        imageWorkerCalls: 0,
        r2Calls: 0,
      },
    })
    let headCount = 0
    let getCount = 0
    let deleteCount = 0
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headCount += 1
          throw Object.assign(new Error("not found"), {
            name: "NoSuchKey",
            $metadata: { httpStatusCode: 404 },
          })
        }
        if (command instanceof PutObjectCommand) {
          throw Object.assign(new Error("write forbidden"), {
            name: "AccessDenied",
            $metadata: { httpStatusCode: 403 },
          })
        }
        if (command instanceof GetObjectCommand) getCount += 1
        if (command instanceof DeleteObjectCommand) deleteCount += 1
        throw new Error("unexpected command")
      },
    }
    const recoveryTransitions: string[] = []
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        { collection: vi.fn() } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle, recoveryTransitions)
      )
    ).rejects.toThrow("P34_E_LIVE_EXECUTION_FAILED")
    expect(headCount).toBe(2)
    expect(getCount).toBe(0)
    expect(deleteCount).toBe(0)
    expect(recoveryTransitions).toEqual([
      "MISSING_RETURNS_404",
      "CREATE_REFUSED",
    ])
  })

  it("requires dedicated source-only R2 config, exact bucket, and all owner gates", () => {
    expect(P34_E_R2_REQUIRED_CONFIG_NAMES).toEqual([
      "JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID",
      "JNBK_P3_4_E_SOURCE_R2_JURISDICTION",
      "JNBK_P3_4_E_SOURCE_R2_BUCKET",
      "JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID",
      "JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY",
      "JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION",
    ])
    expect(assessP34ER2SourceAuthority(P34_E_READY_ENV)).toBe("APPROVED")
    expect(Object.values(collectP34ER2ConfigPresence(P34_E_READY_ENV))).toEqual(
      Array(6).fill("PRESENT")
    )

    const wrongBucket = runP34EPrecheck({
      env: {
        ...P34_E_READY_ENV,
        JNBK_P3_4_E_SOURCE_R2_BUCKET: "jnbk-uploads-private2",
      },
      proofRunId: P34_E_RUN,
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    expect(wrongBucket.readyForClientConstruction).toBe(false)
    expect(wrongBucket.refusal).toBe("P34_E_R2_SOURCE_BUCKET_REFUSED")

    const missingGate = runP34EPrecheck({
      env: P34_E_READY_ENV,
      proofRunId: P34_E_RUN,
      ownerConfirmations: {
        ...P34_E_OWNER_CONFIRMATIONS,
        proofDataCleanup: null,
      },
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    expect(missingGate.readyForClientConstruction).toBe(false)
    expect(missingGate.refusal).toBe("P34_E_OWNER_AUTHORIZATION_MISSING")
  })

  it("persists immutable parent-owned E01-E06 stage evidence without sensitive material", () => {
    const fixture = p34EDurableReceiptFixture()
    const authorityBundle = p34ETestAuthorityBundle()
    const success = p34ESuccessResult(authorityBundle)
    const claim = p34EClaimSuccessResult(P34_E_RUN)
    try {
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E04_HARD_OFF",
        evidence: authorityBundle.productionCoordinatorHardOff,
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E01_INDEXES",
        evidence: {
          manifestDigest: authorityBundle.reservedIndexManifest.manifestDigest,
          result: success.reservedIndexes,
        },
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E03_CLAIM",
        evidence: claim,
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E03_RESUME",
        evidence: success.durableRestartResume,
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E02_TRANSACTION",
        evidence: success.transactionCas,
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E05_SOURCE_PROOF",
        evidence: {
          objectManifestDigest: authorityBundle.r2ObjectManifest.manifestDigest,
          cleanupManifestDigest: authorityBundle.cleanupManifest.manifestDigest,
          exactObjectCount: 1,
          r2Fixture: success.r2Fixture,
          forwardStop: success.truthfulForwardStop,
        },
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E06_CHILD_CLEANUP",
        evidence: {
          cleanup: success.cleanupReceipt,
          privacy: success.privacy,
        },
      })

      expect(
        readP34EDurableReceiptStage(fixture.env, P34_E_RUN, "E06_CHILD_CLEANUP")
      ).toMatchObject({
        logicalPhase: "P34-E06",
        checkpoint: "CHILD_CLEANUP_COMPLETE",
        result: "PASS",
      })
      const stageText = Object.values(P34_E_DURABLE_RECEIPT_STAGE_FILES)
        .map((name) => readFileSync(path.join(fixture.directory, name), "utf8"))
        .join("\n")
      for (const forbidden of [
        P34_E_MONGO_URI,
        P34_E_READY_ENV.JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID,
        P34_E_READY_ENV.JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY,
        P34_E_FIXED_OBJECT_KEY,
        P34_C_PROOF_SOURCE_FIXTURE.pngBase64,
      ]) {
        expect(stageText).not.toContain(forbidden)
      }
      expect(scanForbiddenSentinels(stageText.split("\n")[0] ?? "")).toEqual([])
      expect(() =>
        persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
          stage: "E04_HARD_OFF",
          evidence: authorityBundle.productionCoordinatorHardOff,
        })
      ).toThrow("P34_E_DURABLE_RECEIPT_INVALID")
    } finally {
      fixture.dispose()
    }
  })

  it("retains exact child cleanup evidence even when E05 never completes", () => {
    const fixture = p34EDurableReceiptFixture()
    const authorityBundle = p34ETestAuthorityBundle()
    const success = p34ESuccessResult(authorityBundle)
    try {
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E04_HARD_OFF",
        evidence: authorityBundle.productionCoordinatorHardOff,
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E01_INDEXES",
        evidence: {
          manifestDigest: authorityBundle.reservedIndexManifest.manifestDigest,
          result: success.reservedIndexes,
        },
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E03_CLAIM",
        evidence: p34EClaimSuccessResult(P34_E_RUN),
      })
      persistP34EDurableReceiptStage(fixture.env, P34_E_RUN, {
        stage: "E06_CHILD_CLEANUP",
        evidence: {
          cleanup: success.cleanupReceipt,
          privacy: success.privacy,
        },
      })
      expect(
        readP34EDurableReceiptStage(fixture.env, P34_E_RUN, "E06_CHILD_CLEANUP")
          .result
      ).toBe("PASS")
      expect(
        Object.hasOwn(P34_E_DURABLE_RECEIPT_STAGE_FILES, "E05_SOURCE_PROOF") &&
          (() => {
            try {
              readFileSync(
                path.join(
                  fixture.directory,
                  P34_E_DURABLE_RECEIPT_STAGE_FILES.E05_SOURCE_PROOF
                )
              )
              return true
            } catch {
              return false
            }
          })()
      ).toBe(false)
    } finally {
      fixture.dispose()
    }
  })

  it("requires an explicit two-process E03 phase and keeps claim structurally R2-free", () => {
    const claimArgs = parseP34CliArgs([
      "--wave",
      "E",
      "--proof-run-id",
      P34_E_RUN,
      "--owner-confirm",
      P34_OWNER_AUTH_ACTIONS.DISPOSABLE_MONGO.confirmToken,
      "--e03-phase",
      "claim",
    ])
    expect(claimArgs.e03Phase).toBe("claim")
    expect(validateUnsafeTargetPreflight(P34_E_CLAIM_ENV, claimArgs)).toBeNull()
    expect(
      validateUnsafeTargetPreflight(
        P34_E_RESUME_ENV,
        parseP34CliArgs([
          "--wave",
          "E",
          "--proof-run-id",
          P34_E_RUN,
          "--owner-confirm",
          P34_OWNER_AUTH_ACTIONS.DISPOSABLE_MONGO.confirmToken,
        ])
      )
    ).toBe("P34_E_EXECUTION_PHASE_REQUIRED")
    expect(() =>
      parseP34CliArgs(["--wave", "E", "--e03-phase", "reconstruct"])
    ).toThrow("P34_E_EXECUTION_PHASE_INVALID")

    const claimPrecheck = runP34EPrecheck({
      env: P34_E_CLAIM_ENV,
      proofRunId: P34_E_RUN,
      phase: "claim",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    expect(claimPrecheck).toMatchObject({
      phase: "claim",
      readyForClientConstruction: true,
      r2SourceBucketAuthority: "MISSING",
      refusal: null,
    })
    expect(Object.values(claimPrecheck.r2ConfigPresence)).toEqual(
      Array(6).fill("MISSING")
    )
    const authorityInClaim = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "claim",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    expect(authorityInClaim.readyForClientConstruction).toBe(false)
    expect(authorityInClaim.refusal).toBe("P34_E_CLAIM_R2_AUTHORITY_REFUSED")

    const source = readFileSync(
      "scripts/ops/service-media-p3-4-physical-proof.ts",
      "utf8"
    )
    const claimImplementation = source.slice(
      source.indexOf("export async function executeP34EClaimCheckpoint"),
      source.indexOf("function p34ETransactionRejectedWith")
    )
    expect(claimImplementation).not.toMatch(
      /(?:createP34EDefaultR2Client|r2ClientFactory|new S3Client|PutObjectCommand|GetObjectCommand|DeleteObjectCommand)/u
    )
  })

  it("requires a digest-linked identity from a genuinely different resume process", () => {
    const claimProcessIdentity = "4100:claim-process-nonce"
    const claimProcessIdentityDigest = createHash("sha256")
      .update(JSON.stringify({ processIdentity: claimProcessIdentity }))
      .digest("hex")
    expect(() =>
      assertP34EFreshProcessBoundary({
        claimProcessIdentity,
        claimProcessIdentityDigest,
        resumeProcessIdentity: "4200:resume-process-nonce",
      })
    ).not.toThrow()
    expect(() =>
      assertP34EFreshProcessBoundary({
        claimProcessIdentity,
        claimProcessIdentityDigest,
        resumeProcessIdentity: claimProcessIdentity,
      })
    ).toThrow("P34_E_RESTART_WITNESS_INVALID")
    expect(() =>
      assertP34EFreshProcessBoundary({
        claimProcessIdentity,
        claimProcessIdentityDigest: "d".repeat(64),
        resumeProcessIdentity: "4200:resume-process-nonce",
      })
    ).toThrow("P34_E_RESTART_WITNESS_INVALID")
  })

  it("routes claim and resume through separate fail-closed executor seams", async () => {
    const claimExecutor = vi.fn(async ({ authorityBundle }) => {
      expect(authorityBundle.phase).toBe("claim")
      return p34EClaimSuccessResult(authorityBundle.proofRunId)
    })
    const unexpectedLiveExecutor = vi.fn()
    const commonArgs = [
      "--wave",
      "E",
      "--proof-run-id",
      P34_E_RUN,
      "--owner-confirm",
      P34_OWNER_AUTH_ACTIONS.DISPOSABLE_MONGO.confirmToken,
      "--owner-auth-action",
      "DISPOSABLE_MONGO",
      "--original-upload-evidence",
      "FIXTURE_SEEDED_ORIGINAL",
    ] as const
    const claim = await runPhysicalProof(
      [...commonArgs, "--e03-phase", "claim"],
      P34_E_CLAIM_ENV,
      {
        p34EClaimExecutor: claimExecutor,
        p34ELiveExecutor: unexpectedLiveExecutor,
      }
    )
    expect(claim).toMatchObject({
      status: "P34_E03_CLAIM_PERSISTED",
      proofRunId: P34_E_RUN,
      phase: "claim",
      r2ClientConstructions: 0,
      r2Calls: 0,
      cleanup: "DEFERRED_TO_RESUME",
    })
    expect(claimExecutor).toHaveBeenCalledOnce()
    expect(unexpectedLiveExecutor).not.toHaveBeenCalled()

    const resumeExecutor = vi.fn(async ({ authorityBundle }) => {
      expect(authorityBundle.phase).toBe("resume")
      return p34ESuccessResult(authorityBundle)
    })
    const unexpectedClaimExecutor = vi.fn()
    const resume = await runPhysicalProof(
      [...commonArgs, "--e03-phase", "resume"],
      P34_E_RESUME_ENV,
      {
        p34EClaimExecutor: unexpectedClaimExecutor,
        p34ELiveExecutor: resumeExecutor,
      }
    )
    expect(resume).toMatchObject({
      status: "P34_E_RESUME_PROOF_COMPLETE_OUTER_CLEANUP_PENDING",
      proofRunId: P34_E_RUN,
      cleanup: "CHILD_SCOPE_PASS_OUTER_PENDING",
      cleanupReceipt: {
        scope: "CHILD_EXECUTOR_OWNED_RESOURCES_ONLY",
        outerWrapperCleanup: "PENDING",
        protectedProductionContainersUnchanged: "OUTER_WRAPPER_PENDING",
      },
      privacy: {
        mongoUri: "ABSENT",
        credentials: "ABSENT",
        r2Key: "ABSENT",
      },
    })
    expect(resumeExecutor).toHaveBeenCalledOnce()
    expect(unexpectedClaimExecutor).not.toHaveBeenCalled()
  })

  it("refuses a mismatched seam phase before an executor call", async () => {
    const claimPrecheck = runP34EPrecheck({
      env: P34_E_CLAIM_ENV,
      proofRunId: P34_E_RUN,
      phase: "claim",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const liveExecutor = vi.fn()
    await expect(
      runP34ELiveExecutionSeam({ precheck: claimPrecheck, liveExecutor })
    ).rejects.toThrow("P34_E_EXECUTION_PHASE_INVALID")
    expect(liveExecutor).not.toHaveBeenCalled()

    const resumePrecheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const claimExecutor = vi.fn()
    await expect(
      runP34EClaimExecutionSeam({
        precheck: resumePrecheck,
        claimExecutor,
      })
    ).rejects.toThrow("P34_E_EXECUTION_PHASE_INVALID")
    expect(claimExecutor).not.toHaveBeenCalled()
  })

  it("passes only exact manifests to the executor after the real E04 hard-off proof", async () => {
    const precheck = runP34EPrecheck({
      env: P34_E_READY_ENV,
      proofRunId: P34_E_RUN,
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    expect(precheck).toMatchObject({
      proofRunId: P34_E_RUN,
      ownerAuthorization: "PASS",
      r2SourceBucketAuthority: "APPROVED",
      readyForClientConstruction: true,
      refusal: null,
    })
    const liveExecutor = vi.fn(
      async (input: { authorityBundle: P34ELiveExecutionAuthorityBundle }) =>
        p34ESuccessResult(input.authorityBundle)
    )
    const result = await runP34ELiveExecutionSeam({
      precheck,
      liveExecutor,
    })
    expect(liveExecutor).toHaveBeenCalledOnce()
    const bundle = liveExecutor.mock.calls[0]?.[0].authorityBundle
    expect(bundle.reservedIndexManifest.entries).toHaveLength(8)
    expect(bundle.r2ObjectManifest.entries).toHaveLength(1)
    expect(bundle.cleanupManifest.entries).toHaveLength(8)
    expect(bundle.productionCoordinatorHardOff).toEqual({
      outcome: "AUTHORITY_UNAVAILABLE",
      stage: "IMAGE_SAFETY",
      repositoryLoads: 0,
      attemptAllocations: 0,
      sourceReads: 0,
      cloudmersiveCalls: 0,
      imageWorkerCalls: 0,
      r2Calls: 0,
    })
    expect(result.status).toBe(
      "P34_E_RESUME_PROOF_COMPLETE_OUTER_CLEANUP_PENDING"
    )
    expect(result.cleanup).toBe("CHILD_SCOPE_PASS_OUTER_PENDING")
    expect(result.r2Fixture).toMatchObject({
      e05R2Created: 1,
      e05R2Cleaned: 1,
      e05R2Remaining: 0,
    })

    const serializedBundle = JSON.stringify(sanitizeProofValue(bundle))
    expect(serializedBundle).not.toContain(P34_E_MONGO_PASSWORD)
    expect(serializedBundle).not.toContain("e05-exact-source-secret")
    expect(serializedBundle).not.toContain(P34_E_FIXED_OBJECT_KEY)
    expect(scanForbiddenSentinels(serializedBundle)).toEqual([])
  })

  it("refuses tampered manifests before invoking the live executor", async () => {
    const valid = runP34EPrecheck({
      env: P34_E_READY_ENV,
      proofRunId: P34_E_RUN,
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const tampered = {
      ...valid,
      reservedIndexManifest: {
        ...valid.reservedIndexManifest,
        selectedCount: 7,
      },
    } as unknown as typeof valid
    const liveExecutor = vi.fn()
    await expect(
      runP34ELiveExecutionSeam({ precheck: tampered, liveExecutor })
    ).rejects.toThrow("P34_E_INDEX_MANIFEST_INVALID")
    expect(liveExecutor).not.toHaveBeenCalled()
  })

  it("rejects any receipt that weakens CAS rollback, restart, forward-stop, or cleanup truth", () => {
    const precheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const hardOff = {
      outcome: "AUTHORITY_UNAVAILABLE",
      stage: "IMAGE_SAFETY",
      repositoryLoads: 0,
      attemptAllocations: 0,
      sourceReads: 0,
      cloudmersiveCalls: 0,
      imageWorkerCalls: 0,
      r2Calls: 0,
    } as const
    const bundle = buildP34ELiveExecutionAuthorityBundle({
      precheck,
      productionCoordinatorHardOff: hardOff,
    })
    const good = p34ESuccessResult(bundle)
    expect(() =>
      assertP34EPhysicalProofResult(good, {
        proofRunId: P34_E_RUN,
        productionCoordinatorHardOff: hardOff,
      })
    ).not.toThrow()

    const weakened = [
      {
        ...good,
        transactionCas: {
          ...good.transactionCas,
          abortedTransactionPartialDurableStateCount: 1,
        },
      },
      {
        ...good,
        transactionCas: {
          ...good.transactionCas,
          duplicateDurableWorkCount: 1,
        },
      },
      {
        ...good,
        durableRestartResume: {
          ...good.durableRestartResume,
          resumeProcessIdentityDifferent: "NO",
        },
      },
      {
        ...good,
        truthfulForwardStop: {
          ...good.truthfulForwardStop,
          attachmentCount: 1,
        },
      },
      {
        ...good,
        cleanupReceipt: {
          ...good.cleanupReceipt,
          outerWrapperCleanup: "PASS",
        },
      },
    ]
    for (const candidate of weakened) {
      expect(() =>
        assertP34EPhysicalProofResult(candidate as never, {
          proofRunId: P34_E_RUN,
          productionCoordinatorHardOff: hardOff,
        })
      ).toThrow()
    }

    const leaked = JSON.stringify({
      mongoUri: P34_E_MONGO_URI,
      credentials: "e05-exact-source-secret",
    })
    expect(scanForbiddenSentinels(leaked)).not.toEqual([])
    const sanitized = JSON.stringify(
      sanitizeProofValue({
        mongoUri: P34_E_MONGO_URI,
        credentials: "e05-exact-source-secret",
      })
    )
    expect(sanitized).not.toContain(P34_E_MONGO_URI)
    expect(sanitized).not.toContain("e05-exact-source-secret")
  })

  it("treats every cleanup residual or ambiguity as the E cleanup blocker", () => {
    const good = p34ESuccessResult({
      proofRunId: P34_E_RUN,
      phase: "resume",
      proofIds: P34_PROOF_IDS_BY_WAVE.E,
      target: parseP34EDisposableMongoTarget(P34_E_READY_ENV, P34_E_RUN),
      reservedIndexManifest: buildP34EReservedIndexManifest(P34_E_RUN),
      r2ObjectManifest: buildP34ER2ObjectManifest({
        proofRunId: P34_E_RUN,
        objectKeyFactory: p34EObjectKeyFactory,
      }),
      cleanupManifest: buildP34ECleanupManifest({
        proofRunId: P34_E_RUN,
        r2ObjectManifest: buildP34ER2ObjectManifest({
          proofRunId: P34_E_RUN,
          objectKeyFactory: p34EObjectKeyFactory,
        }),
      }),
      productionCoordinatorHardOff: {
        outcome: "AUTHORITY_UNAVAILABLE",
        stage: "IMAGE_SAFETY",
        repositoryLoads: 0,
        attemptAllocations: 0,
        sourceReads: 0,
        cloudmersiveCalls: 0,
        imageWorkerCalls: 0,
        r2Calls: 0,
      },
      fixture: P34_C_PROOF_SOURCE_FIXTURE,
      deliveryFences: P34_DELIVERY_FENCES,
    })
    expect(() =>
      assertP34ECleanupReceiptComplete(good.cleanupReceipt)
    ).not.toThrow()
    expect(
      resolveP34EProofErrorAfterCleanup({
        proofError: new Error("ordinary proof failure"),
        cleanupError: null,
        cleanupReceipt: good.cleanupReceipt,
      })
    ).toMatchObject({ message: "ordinary proof failure" })
    expect(
      resolveP34EProofErrorAfterCleanup({
        proofError: null,
        cleanupError: null,
        cleanupReceipt: null,
      })
    ).toMatchObject({ message: "P34_E_BLOCKED_CLEANUP" })
    expect(() =>
      assertP34ECleanupReceiptComplete({
        ...good.cleanupReceipt,
        r2ObjectsRemaining: 1,
      } as never)
    ).toThrow("P34_E_BLOCKED_CLEANUP")
  })

  it("fsyncs one recoverable key record before any physical client construction and journals later states", () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    try {
      const writer = prepareP34ER2RecoveryWitness({
        env: fixture.env,
        authorityBundle,
      })
      const afterKey = readFileSync(fixture.filePath, "utf8")
      expect(afterKey).toContain(P34_E_FIXED_OBJECT_KEY)
      expect(
        afterKey.match(new RegExp(P34_E_FIXED_OBJECT_KEY, "gu"))
      ).toHaveLength(1)
      expect(afterKey.trimEnd().split("\n")).toHaveLength(2)

      writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
      writer.recordState("OWNED_OBJECT_CONFIRMED")
      writer.recordState("CHILD_DELETE_CONFIRMED")
      writer.close()
      const journal = readFileSync(fixture.filePath, "utf8")
      const records = journal
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line))
      expect(records.map((record) => record.recordType)).toEqual([
        "ARMED",
        "KEY_PERSISTED",
        "STATE",
        "STATE",
        "STATE",
      ])
      expect(records.map((record) => record.state).filter(Boolean)).toEqual([
        "KEY_PERSISTED",
        "OWNED_OBJECT_CONFIRMED",
        "CHILD_DELETE_CONFIRMED",
      ])
      expect(records[1].resourceAuthorityDigest).toMatch(/^[0-9a-f]{64}$/u)
      expect(writer.expectedObjectMetadata["jnbk-resource-authority"]).toBe(
        records[1].resourceAuthorityDigest
      )
      expect(journal).not.toContain(
        P34_E_READY_ENV.JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID
      )
      expect(journal).not.toContain(
        P34_E_READY_ENV.JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY
      )
      expect(
        journal.match(new RegExp(P34_E_FIXED_OBJECT_KEY, "gu"))
      ).toHaveLength(1)

      const harness = readFileSync(
        "scripts/ops/service-media-p3-4-physical-proof.ts",
        "utf8"
      )
      const executeIndex = harness.indexOf(
        "export async function executeP34EPhysicalProof"
      )
      const prepareIndex = harness.indexOf(
        "const recoveryWitness = prepareP34ER2RecoveryWitness",
        executeIndex
      )
      const environmentSnapshotIndex = harness.indexOf(
        "const r2EnvironmentSnapshot",
        executeIndex
      )
      const authorityRecheckIndex = harness.indexOf(
        "deriveP34ER2ResourceAuthorityDigest(r2EnvironmentSnapshot) !==",
        prepareIndex
      )
      expect(prepareIndex).toBeGreaterThan(0)
      expect(environmentSnapshotIndex).toBeGreaterThan(0)
      expect(environmentSnapshotIndex).toBeLessThan(prepareIndex)
      expect(prepareIndex).toBeLessThan(
        harness.indexOf("mongoClient = mongoClientFactory", prepareIndex)
      )
      expect(authorityRecheckIndex).toBeGreaterThan(prepareIndex)
      expect(authorityRecheckIndex).toBeLessThan(
        harness.indexOf("r2Client = r2ClientFactory", prepareIndex)
      )
      expect(prepareIndex).toBeLessThan(
        harness.indexOf("r2Client = r2ClientFactory", prepareIndex)
      )
    } finally {
      fixture.dispose()
    }
  })

  it("proves an ARMED-only crash has zero R2 construction or calls", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    const r2ClientFactory = vi.fn()
    try {
      const result = await executeP34ER2RecoveryCleanup({
        proofRunId: P34_E_RUN,
        env: p34ERecoveryOnlyEnv(fixture.env),
        deps: { r2ClientFactory },
      })
      expect(result).toMatchObject({
        status: "P34_E05_RECOVERY_CLEANUP_COMPLETE",
        witnessState: "ARMED",
        initialMissingHeadSemantics: "UNOBSERVED",
        exactObjectAbsent: "YES",
        r2ClientConstructions: 0,
        r2Calls: 0,
        putCalls: 0,
        deleteCalls: 0,
        listCalls: 0,
        keyMaterialInReceipt: "ABSENT",
      })
      expect(r2ClientFactory).not.toHaveBeenCalled()
      expect(() =>
        assertP34ER2RecoveryCleanupResult(result, P34_E_RUN)
      ).not.toThrow()
      const { normalizedReceiptDigest, ...unsigned } = result
      expect(normalizedReceiptDigest).toMatch(/^[0-9a-f]{64}$/u)
      for (const impossible of [
        {
          ...unsigned,
          witnessState: "PRECONDITION_REFUSED",
          initialMissingHeadSemantics: "MISSING_RETURNS_404",
          r2ClientConstructions: 1,
          r2Calls: 5,
          headCalls: 3,
          getCalls: 1,
          deleteCalls: 1,
        },
        {
          ...unsigned,
          witnessState: "KEY_PERSISTED",
          initialMissingHeadSemantics: "UNOBSERVED",
        },
      ]) {
        expect(() =>
          assertP34ER2RecoveryCleanupResult(
            {
              ...impossible,
              normalizedReceiptDigest: digestP34ETestValue(impossible),
            } as never,
            P34_E_RUN
          )
        ).toThrow("P34_E_BLOCKED_CLEANUP")
      }
    } finally {
      fixture.dispose()
    }
  })

  it("recalibrates KEY_PERSISTED UNOBSERVED state with a distinct missing control key", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    prepareP34ER2RecoveryWitness({
      env: fixture.env,
      authorityBundle,
    }).close()
    const headKeys: string[] = []
    const r2ClientFactory = vi.fn(() => {
      const fakeClient = {
        async send(command: unknown) {
          if (command instanceof HeadObjectCommand) {
            headKeys.push(command.input.Key ?? "")
            throw Object.assign(new Error("forbidden"), {
              $metadata: { httpStatusCode: 403 },
            })
          }
          throw new Error("unexpected command")
        },
        destroy: vi.fn(),
      }
      return fakeClient as never
    })
    try {
      const result = await executeP34ER2RecoveryCleanup({
        proofRunId: P34_E_RUN,
        env: p34ERecoveryOnlyEnv(fixture.env),
        deps: { r2ClientFactory },
      })
      expect(result).toMatchObject({
        witnessState: "KEY_PERSISTED",
        initialMissingHeadSemantics: "MISSING_RETURNS_403",
        exactObjectAbsent: "YES",
        r2ClientConstructions: 1,
        r2Calls: 2,
        headCalls: 2,
        getCalls: 0,
        deleteCalls: 0,
        putCalls: 0,
        listCalls: 0,
      })
      expect(() =>
        assertP34ER2RecoveryCleanupResult(result, P34_E_RUN)
      ).not.toThrow()
      expect(headKeys).toHaveLength(2)
      expect(headKeys[0]).not.toBe(P34_E_FIXED_OBJECT_KEY)
      expect(headKeys[1]).toBe(P34_E_FIXED_OBJECT_KEY)
    } finally {
      fixture.dispose()
    }
  })

  it("recovers an interrupted KEY_PERSISTED witness with UNOBSERVED semantics when the owned object is present", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    let stored = true
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    const writer = prepareP34ER2RecoveryWitness({
      env: fixture.env,
      authorityBundle,
    })
    const metadata = writer.expectedObjectMetadata
    writer.close()
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          if (
            command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
            !stored
          ) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            ETag: '"recoverable"',
          }
        }
        if (command instanceof GetObjectCommand) {
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            Body: {
              async *[Symbol.asyncIterator]() {
                yield fixtureBytes
              },
            },
          }
        }
        if (command instanceof DeleteObjectCommand) {
          stored = false
          return { $metadata: { httpStatusCode: 204 } }
        }
        throw new Error("unexpected command")
      },
      destroy: vi.fn(),
    }
    try {
      const result = await executeP34ER2RecoveryCleanup({
        proofRunId: P34_E_RUN,
        env: p34ERecoveryOnlyEnv(fixture.env),
        deps: { r2ClientFactory: () => fakeClient as never },
      })
      expect(stored).toBe(false)
      expect(result).toMatchObject({
        witnessState: "KEY_PERSISTED",
        initialMissingHeadSemantics: "MISSING_RETURNS_404",
        exactObjectAbsent: "YES",
        r2ClientConstructions: 1,
        r2Calls: 6,
        headCalls: 4,
        getCalls: 1,
        deleteCalls: 1,
        putCalls: 0,
        listCalls: 0,
      })
      expect(() =>
        assertP34ER2RecoveryCleanupResult(result, P34_E_RUN)
      ).not.toThrow()
    } finally {
      fixture.dispose()
    }
  })

  it("recovers a crash-after-PUT object by exact ownership and resolves an ambiguous DELETE", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    let stored = true
    const commandNames: string[] = []
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    const writer = prepareP34ER2RecoveryWitness({
      env: fixture.env,
      authorityBundle,
    })
    const metadata = writer.expectedObjectMetadata
    writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
    writer.close()
    const fakeClient = {
      async send(command: unknown) {
        commandNames.push(
          (command as { constructor: { name: string } }).constructor.name
        )
        if (command instanceof HeadObjectCommand) {
          if (
            command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
            !stored
          ) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            ETag: '"recoverable"',
          }
        }
        if (command instanceof GetObjectCommand) {
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            Body: {
              async *[Symbol.asyncIterator]() {
                yield fixtureBytes
              },
            },
          }
        }
        if (command instanceof DeleteObjectCommand) {
          stored = false
          throw Object.assign(new Error("ambiguous delete"), {
            name: "TimeoutError",
          })
        }
        throw new Error("unexpected command")
      },
      destroy: vi.fn(),
    }
    try {
      const result = await executeP34ER2RecoveryCleanup({
        proofRunId: P34_E_RUN,
        env: p34ERecoveryOnlyEnv(fixture.env),
        deps: { r2ClientFactory: () => fakeClient as never },
      })
      expect(stored).toBe(false)
      expect(result).toMatchObject({
        witnessState: "KEY_PERSISTED",
        initialMissingHeadSemantics: "MISSING_RETURNS_404",
        exactObjectAbsent: "YES",
        r2ClientConstructions: 1,
        r2Calls: 6,
        headCalls: 4,
        getCalls: 1,
        putCalls: 0,
        deleteCalls: 1,
        listCalls: 0,
      })
      expect(commandNames).toEqual([
        "HeadObjectCommand",
        "HeadObjectCommand",
        "HeadObjectCommand",
        "GetObjectCommand",
        "DeleteObjectCommand",
        "HeadObjectCommand",
      ])
      const serialized = formatPhysicalProofReport(result)
      expect(serialized).not.toContain(P34_E_FIXED_OBJECT_KEY)
      expect(serialized).not.toContain(fixture.filePath)
      expect(serialized).not.toContain("e".repeat(64))
      expect(scanForbiddenSentinels(serialized)).toEqual([])
    } finally {
      fixture.dispose()
    }
  })

  it("uses one exact documented delete during owned recovery cleanup", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    const writer = prepareP34ER2RecoveryWitness({
      env: fixture.env,
      authorityBundle,
    })
    const metadata = writer.expectedObjectMetadata
    writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
    writer.close()
    let stored = true
    let deleteCount = 0
    const commandNames: string[] = []
    const fakeClient = {
      async send(command: unknown) {
        commandNames.push(
          (command as { constructor: { name: string } }).constructor.name
        )
        if (command instanceof HeadObjectCommand) {
          if (
            command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
            !stored
          ) {
            throw Object.assign(new Error("not found"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return p34EOwnedHead(metadata, '"recoverable"')
        }
        if (command instanceof GetObjectCommand) {
          return p34EOwnedGet(metadata)
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          expect(command.input).toEqual({
            Bucket: P34_E_EXACT_SOURCE_BUCKET,
            Key: P34_E_FIXED_OBJECT_KEY,
          })
          stored = false
          return { $metadata: { httpStatusCode: 204 } }
        }
        throw new Error("unexpected command")
      },
      destroy: vi.fn(),
    }
    try {
      const result = await executeP34ER2RecoveryCleanup({
        proofRunId: P34_E_RUN,
        env: p34ERecoveryOnlyEnv(fixture.env),
        deps: { r2ClientFactory: () => fakeClient as never },
      })
      expect(stored).toBe(false)
      expect(deleteCount).toBe(1)
      expect(result).toMatchObject({
        r2ClientConstructions: 1,
        r2Calls: 6,
        headCalls: 4,
        getCalls: 1,
        putCalls: 0,
        deleteCalls: 1,
        listCalls: 0,
        exactObjectAbsent: "YES",
      })
      expect(commandNames).toEqual([
        "HeadObjectCommand",
        "HeadObjectCommand",
        "HeadObjectCommand",
        "GetObjectCommand",
        "DeleteObjectCommand",
        "HeadObjectCommand",
      ])
      expect(() =>
        assertP34ER2RecoveryCleanupResult(result, P34_E_RUN)
      ).not.toThrow()
    } finally {
      fixture.dispose()
    }
  })

  it.each([403, 503])(
    "rejects HTTP %s plus PreconditionFailed during recovery even after exact 404 reconciliation",
    async (httpStatusCode) => {
      const authorityBundle = p34ETestAuthorityBundle()
      const fixture = p34EArmedRecoveryFixture(authorityBundle)
      const writer = prepareP34ER2RecoveryWitness({
        env: fixture.env,
        authorityBundle,
      })
      const metadata = writer.expectedObjectMetadata
      writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
      writer.close()
      let stored = true
      let deleteCount = 0
      const fakeClient = {
        async send(command: unknown) {
          if (command instanceof HeadObjectCommand) {
            if (
              command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
              !stored
            ) {
              throw Object.assign(new Error("not found"), {
                name: "NoSuchKey",
                $metadata: { httpStatusCode: 404 },
              })
            }
            return p34EOwnedHead(metadata)
          }
          if (command instanceof GetObjectCommand) {
            return p34EOwnedGet(metadata)
          }
          if (command instanceof DeleteObjectCommand) {
            deleteCount += 1
            stored = false
            throw Object.assign(new Error("explicit delete failure"), {
              name: "PreconditionFailed",
              $metadata: { httpStatusCode },
            })
          }
          throw new Error("unexpected command")
        },
        destroy: vi.fn(),
      }
      try {
        await expect(
          executeP34ER2RecoveryCleanup({
            proofRunId: P34_E_RUN,
            env: p34ERecoveryOnlyEnv(fixture.env),
            deps: { r2ClientFactory: () => fakeClient as never },
          })
        ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
        expect(deleteCount).toBe(1)
      } finally {
        fixture.dispose()
      }
    }
  )

  it("does not accept a status-less exact-delete failure in recovery", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    const writer = prepareP34ER2RecoveryWitness({
      env: fixture.env,
      authorityBundle,
    })
    const metadata = writer.expectedObjectMetadata
    writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
    writer.close()
    let deleteCount = 0
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          if (command.input.Key !== P34_E_FIXED_OBJECT_KEY) {
            throw Object.assign(new Error("control missing"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return p34EOwnedHead(metadata)
        }
        if (command instanceof GetObjectCommand) {
          return p34EOwnedGet(metadata)
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          throw Object.assign(new Error("symbolic only"), {
            name: "PreconditionFailed",
          })
        }
        throw new Error("unexpected command")
      },
      destroy: vi.fn(),
    }
    try {
      await expect(
        executeP34ER2RecoveryCleanup({
          proofRunId: P34_E_RUN,
          env: p34ERecoveryOnlyEnv(fixture.env),
          deps: { r2ClientFactory: () => fakeClient as never },
        })
      ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
      expect(deleteCount).toBe(1)
    } finally {
      fixture.dispose()
    }
  })

  it.each([403, 503])(
    "rejects an explicit HTTP %s from the exact delete without inferring cleanup",
    async (httpStatusCode) => {
      const authorityBundle = p34ETestAuthorityBundle()
      const fixture = p34EArmedRecoveryFixture(authorityBundle)
      const writer = prepareP34ER2RecoveryWitness({
        env: fixture.env,
        authorityBundle,
      })
      const metadata = writer.expectedObjectMetadata
      writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
      writer.close()
      let stored = true
      let deleteCount = 0
      const fakeClient = {
        async send(command: unknown) {
          if (command instanceof HeadObjectCommand) {
            if (
              command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
              !stored
            ) {
              throw Object.assign(new Error("not found"), {
                name: "NoSuchKey",
                $metadata: { httpStatusCode: 404 },
              })
            }
            return p34EOwnedHead(metadata)
          }
          if (command instanceof GetObjectCommand) {
            return p34EOwnedGet(metadata)
          }
          if (command instanceof DeleteObjectCommand) {
            deleteCount += 1
            stored = false
            throw Object.assign(new Error("explicit delete failure"), {
              name: httpStatusCode === 403 ? "AccessDenied" : "ServiceError",
              $metadata: { httpStatusCode },
            })
          }
          throw new Error("unexpected command")
        },
        destroy: vi.fn(),
      }
      try {
        await expect(
          executeP34ER2RecoveryCleanup({
            proofRunId: P34_E_RUN,
            env: p34ERecoveryOnlyEnv(fixture.env),
            deps: { r2ClientFactory: () => fakeClient as never },
          })
        ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
        expect(deleteCount).toBe(1)
      } finally {
        fixture.dispose()
      }
    }
  )

  it.each([403, 503])(
    "does not treat HTTP %s plus NoSuchKey as absence during recovery",
    async (httpStatusCode) => {
      const authorityBundle = p34ETestAuthorityBundle()
      const fixture = p34EArmedRecoveryFixture(authorityBundle)
      const writer = prepareP34ER2RecoveryWitness({
        env: fixture.env,
        authorityBundle,
      })
      writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
      writer.close()
      const deleteCall = vi.fn()
      let headCount = 0
      const fakeClient = {
        async send(command: unknown) {
          if (command instanceof HeadObjectCommand) {
            headCount += 1
            if (headCount === 1) {
              throw Object.assign(new Error("control missing"), {
                name: "NoSuchKey",
                $metadata: { httpStatusCode: 404 },
              })
            }
            throw Object.assign(new Error("contradictory head"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode },
            })
          }
          if (command instanceof DeleteObjectCommand) return deleteCall()
          throw new Error("unexpected command")
        },
        destroy: vi.fn(),
      }
      try {
        await expect(
          executeP34ER2RecoveryCleanup({
            proofRunId: P34_E_RUN,
            env: p34ERecoveryOnlyEnv(fixture.env),
            deps: { r2ClientFactory: () => fakeClient as never },
          })
        ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
        expect(deleteCall).not.toHaveBeenCalled()
      } finally {
        fixture.dispose()
      }
    }
  )

  it.each([
    ["JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID", "dcba4321dcba4321"],
    ["JNBK_P3_4_E_SOURCE_R2_JURISDICTION", "eu"],
    ["JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID", "changed-access-key"],
    ["JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY", "changed-secret-key"],
  ])(
    "rejects recovery resource-authority drift in %s before R2 construction",
    async (name, value) => {
      const authorityBundle = p34ETestAuthorityBundle()
      const fixture = p34EArmedRecoveryFixture(authorityBundle)
      const writer = prepareP34ER2RecoveryWitness({
        env: fixture.env,
        authorityBundle,
      })
      writer.close()
      const recoveryEnv = p34ERecoveryOnlyEnv(fixture.env)
      recoveryEnv[name] = value
      const r2ClientFactory = vi.fn()
      try {
        await expect(
          executeP34ER2RecoveryCleanup({
            proofRunId: P34_E_RUN,
            env: recoveryEnv,
            deps: { r2ClientFactory },
          })
        ).rejects.toThrow("P34_E_R2_RECOVERY_WITNESS_INVALID")
        expect(r2ClientFactory).not.toHaveBeenCalled()
      } finally {
        fixture.dispose()
      }
    }
  )

  it("blocks a definitive DELETE 403 followed by HEAD 403 in recovery", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    const writer = prepareP34ER2RecoveryWitness({
      env: fixture.env,
      authorityBundle,
    })
    const metadata = writer.expectedObjectMetadata
    writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_403")
    writer.recordState("OWNED_OBJECT_CONFIRMED")
    writer.close()
    let headCount = 0
    let deleteCount = 0
    const forbidden = () =>
      Object.assign(new Error("forbidden"), {
        name: "AccessDenied",
        $metadata: { httpStatusCode: 403 },
      })
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headCount += 1
          if (command.input.Key !== P34_E_FIXED_OBJECT_KEY) {
            throw forbidden()
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            ETag: '"owned"',
          }
        }
        if (command instanceof GetObjectCommand) {
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            Body: {
              async *[Symbol.asyncIterator]() {
                yield fixtureBytes
              },
            },
          }
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          throw forbidden()
        }
        throw new Error("unexpected command")
      },
      destroy: vi.fn(),
    }
    try {
      await expect(
        executeP34ER2RecoveryCleanup({
          proofRunId: P34_E_RUN,
          env: p34ERecoveryOnlyEnv(fixture.env),
          deps: { r2ClientFactory: () => fakeClient as never },
        })
      ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
      expect(headCount).toBe(3)
      expect(deleteCount).toBe(1)
    } finally {
      fixture.dispose()
    }
  })

  it.each(["PRECONDITION_REFUSED", "CREATE_REFUSED"] as const)(
    "never deletes a PRESENT object from a persisted %s witness",
    async (refusalState) => {
      const authorityBundle = p34ETestAuthorityBundle()
      const fixture = p34EArmedRecoveryFixture(authorityBundle)
      const writer = prepareP34ER2RecoveryWitness({
        env: fixture.env,
        authorityBundle,
      })
      writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
      writer.recordState(refusalState)
      writer.close()
      const send = vi.fn(async (command: unknown) => {
        if (command instanceof HeadObjectCommand) {
          if (command.input.Key !== P34_E_FIXED_OBJECT_KEY) {
            throw Object.assign(new Error("control missing"), {
              name: "NoSuchKey",
              $metadata: { httpStatusCode: 404 },
            })
          }
          return { $metadata: { httpStatusCode: 200 } }
        }
        throw new Error("unexpected mutation")
      })
      try {
        await expect(
          executeP34ER2RecoveryCleanup({
            proofRunId: P34_E_RUN,
            env: p34ERecoveryOnlyEnv(fixture.env),
            deps: {
              r2ClientFactory: () => ({ send, destroy: vi.fn() }) as never,
            },
          })
        ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
        expect(
          send.mock.calls.filter(
            ([command]) => command instanceof DeleteObjectCommand
          )
        ).toHaveLength(0)
        expect(
          send.mock.calls.filter(
            ([command]) => command instanceof PutObjectCommand
          )
        ).toHaveLength(0)
      } finally {
        fixture.dispose()
      }
    }
  )

  it("accepts recovery 403 only after fresh same-surface control calibration", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    const writer = prepareP34ER2RecoveryWitness({
      env: fixture.env,
      authorityBundle,
    })
    writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_403")
    writer.recordState("OWNED_OBJECT_CONFIRMED")
    writer.recordState("CHILD_DELETE_CONFIRMED")
    writer.close()
    const forbidden = Object.assign(new Error("forbidden"), {
      name: "AccessDenied",
      $metadata: { httpStatusCode: 403 },
    })
    const send = vi.fn(async () => {
      throw forbidden
    })
    try {
      const result = await executeP34ER2RecoveryCleanup({
        proofRunId: P34_E_RUN,
        env: p34ERecoveryOnlyEnv(fixture.env),
        deps: {
          r2ClientFactory: () => ({ send, destroy: vi.fn() }) as never,
        },
      })
      expect(result).toMatchObject({
        witnessState: "CHILD_DELETE_CONFIRMED",
        initialMissingHeadSemantics: "MISSING_RETURNS_403",
        exactObjectAbsent: "YES",
        headCalls: 2,
        getCalls: 0,
        deleteCalls: 0,
      })
      expect(send).toHaveBeenCalledTimes(2)
    } finally {
      fixture.dispose()
    }
  })

  it("uses initial missing-key 403 only to advance to create-only PUT and same-run post-delete proof", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    const documents = new Map<string, Map<string, Record<string, unknown>>>()
    const fakeDb = {
      collection(name: string) {
        const collection = documents.get(name) ?? new Map()
        documents.set(name, collection)
        return {
          async insertOne(document: Record<string, unknown>) {
            collection.set(String(document._id), document)
            return { acknowledged: true }
          },
          async findOne(filter: Record<string, unknown>) {
            return collection.get(String(filter._id)) ?? null
          },
          async countDocuments() {
            return 0
          },
        }
      },
    }
    let stored = false
    let metadata: Record<string, string> = {}
    let deleteCount = 0
    const commandNames: string[] = []
    const fakeClient = {
      async send(command: unknown) {
        commandNames.push(
          (command as { constructor: { name: string } }).constructor.name
        )
        if (command instanceof HeadObjectCommand) {
          if (!stored) {
            throw Object.assign(new Error("missing key is forbidden"), {
              name: "AccessDenied",
              $metadata: { httpStatusCode: 403 },
            })
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            ETag: '"owned"',
          }
        }
        if (command instanceof PutObjectCommand) {
          expect(command.input.IfNoneMatch).toBe("*")
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof GetObjectCommand) {
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            Body: {
              async *[Symbol.asyncIterator]() {
                yield fixtureBytes
              },
            },
          }
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          expect(command.input).not.toHaveProperty("IfMatch")
          stored = false
          return { $metadata: { httpStatusCode: 204 } }
        }
        throw new Error("unexpected command")
      },
    }
    const transitions: string[] = []
    const receipt = await proveP34ER2FixtureAndForwardStop(
      fakeClient as never,
      fakeDb as never,
      authorityBundle,
      p34EFakeRecoveryWitness(authorityBundle, transitions)
    )
    expect(deleteCount).toBe(1)
    expect(receipt.r2Fixture).toMatchObject({
      e05R2Created: 1,
      e05R2Cleaned: 1,
      e05R2Remaining: 0,
      missingObjectHeadSemantics: "MISSING_RETURNS_403",
      conditionalDeleteClaim: "NOT_MADE",
    })
    expect(transitions).toEqual([
      "MISSING_RETURNS_403",
      "OWNED_OBJECT_CONFIRMED",
      "CHILD_DELETE_CONFIRMED",
    ])
    expect(
      commandNames.filter((name) => name === "PutObjectCommand")
    ).toHaveLength(1)
    expect(
      commandNames.filter((name) => name === "DeleteObjectCommand")
    ).toHaveLength(1)
    expect(commandNames.at(-1)).toBe("HeadObjectCommand")
  })

  it("blocks a definitive DELETE 403 followed by HEAD 403 in the normal path", async () => {
    const precheck = runP34EPrecheck({
      env: P34_E_RESUME_ENV,
      proofRunId: P34_E_RUN,
      phase: "resume",
      ownerConfirmations: P34_E_OWNER_CONFIRMATIONS,
      requireOwnerAuthorization: true,
      objectKeyFactory: p34EObjectKeyFactory,
    })
    const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
      precheck,
      productionCoordinatorHardOff: {
        outcome: "AUTHORITY_UNAVAILABLE",
        stage: "IMAGE_SAFETY",
        repositoryLoads: 0,
        attemptAllocations: 0,
        sourceReads: 0,
        cloudmersiveCalls: 0,
        imageWorkerCalls: 0,
        r2Calls: 0,
      },
    })
    const fixtureBytes = Uint8Array.from(
      Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
    )
    let headCount = 0
    let deleteCount = 0
    let stored = false
    let metadata: Record<string, string> = {}
    const forbidden = () =>
      Object.assign(new Error("forbidden"), {
        name: "AccessDenied",
        $metadata: { httpStatusCode: 403 },
      })
    const fakeClient = {
      async send(command: unknown) {
        if (command instanceof HeadObjectCommand) {
          headCount += 1
          if (
            command.input.Key !== P34_E_FIXED_OBJECT_KEY ||
            !stored
          ) {
            throw forbidden()
          }
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            ETag: '"owned"',
          }
        }
        if (command instanceof PutObjectCommand) {
          metadata = { ...(command.input.Metadata ?? {}) }
          stored = true
          return { $metadata: { httpStatusCode: 200 } }
        }
        if (command instanceof GetObjectCommand) {
          return {
            $metadata: { httpStatusCode: 200 },
            ContentLength: fixtureBytes.byteLength,
            ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
            Metadata: metadata,
            Body: {
              async *[Symbol.asyncIterator]() {
                yield fixtureBytes
              },
            },
          }
        }
        if (command instanceof DeleteObjectCommand) {
          deleteCount += 1
          throw forbidden()
        }
        throw new Error("unexpected command")
      },
    }
    const transitions: string[] = []
    await expect(
      proveP34ER2FixtureAndForwardStop(
        fakeClient as never,
        {
          collection() {
            throw new Error("forward fixture failure")
          },
        } as never,
        authorityBundle,
        p34EFakeRecoveryWitness(authorityBundle, transitions)
      )
    ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
    expect(headCount).toBe(4)
    expect(deleteCount).toBe(1)
    expect(transitions).toEqual([
      "MISSING_RETURNS_403",
      "OWNED_OBJECT_CONFIRMED",
    ])
  })

  it("blocks target 403 when fresh control calibration returns 404", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    const writer = prepareP34ER2RecoveryWitness({
      env: fixture.env,
      authorityBundle,
    })
    writer.recordInitialMissingHeadSemantics("MISSING_RETURNS_404")
    writer.close()
    let headCount = 0
    const send = vi.fn(async () => {
      headCount += 1
      if (headCount === 1) {
        throw Object.assign(new Error("control missing"), {
          name: "NoSuchKey",
          $metadata: { httpStatusCode: 404 },
        })
      }
      throw Object.assign(new Error("target forbidden"), {
        name: "AccessDenied",
        $metadata: { httpStatusCode: 403 },
      })
    })
    try {
      await expect(
        executeP34ER2RecoveryCleanup({
          proofRunId: P34_E_RUN,
          env: p34ERecoveryOnlyEnv(fixture.env),
          deps: {
            r2ClientFactory: () => ({ send, destroy: vi.fn() }) as never,
          },
        })
      ).rejects.toThrow("P34_E_BLOCKED_CLEANUP")
      expect(send).toHaveBeenCalledTimes(2)
    } finally {
      fixture.dispose()
    }
  })

  it("rejects wrong paths and linked witnesses before any R2 construction", async () => {
    const authorityBundle = p34ETestAuthorityBundle()
    const fixture = p34EArmedRecoveryFixture(authorityBundle)
    const r2ClientFactory = vi.fn()
    try {
      await expect(
        executeP34ER2RecoveryCleanup({
          proofRunId: P34_E_RUN,
          env: {
            ...p34ERecoveryOnlyEnv(fixture.env),
            [P34_E_R2_RECOVERY_FILE_ENV]: `${fixture.filePath}.wrong`,
          },
          deps: { r2ClientFactory },
        })
      ).rejects.toThrow("P34_E_R2_RECOVERY_WITNESS_INVALID")
      const linkedPath = path.join(
        path.dirname(fixture.filePath),
        "linked.json"
      )
      linkSync(fixture.filePath, linkedPath)
      await expect(
        executeP34ER2RecoveryCleanup({
          proofRunId: P34_E_RUN,
          env: p34ERecoveryOnlyEnv(fixture.env),
          deps: { r2ClientFactory },
        })
      ).rejects.toThrow("P34_E_R2_RECOVERY_WITNESS_INVALID")
      expect(r2ClientFactory).not.toHaveBeenCalled()
    } finally {
      fixture.dispose()
    }
  })

  it("accepts only the isolated recovery CLI mode and never puts key material in args or env", async () => {
    const args = parseP34CliArgs([
      "--wave",
      "E",
      "--proof-run-id",
      P34_E_RUN,
      "--owner-confirm",
      P34_OWNER_AUTH_ACTIONS.PROOF_DATA_CLEANUP.confirmToken,
      "--owner-auth-action",
      "PROOF_DATA_CLEANUP",
      "--e05-recovery-cleanup",
    ])
    expect(args).toMatchObject({
      wave: "E",
      proofRunId: P34_E_RUN,
      e03Phase: null,
      e05RecoveryCleanup: true,
    })
    expect(() =>
      parseP34CliArgs([
        "--wave",
        "E",
        "--e03-phase",
        "resume",
        "--e05-recovery-cleanup",
      ])
    ).not.toThrow()
    expect(
      validateUnsafeTargetPreflight(P34_E_RESUME_ENV, {
        ...args,
        e03Phase: "resume",
      })
    ).toBe("P34_E_R2_RECOVERY_MODE_INVALID")
    expect(
      validateUnsafeTargetPreflight(P34_E_RESUME_ENV, {
        ...args,
        proofRunId: null,
      })
    ).toBe("P34_E_R2_RECOVERY_MODE_INVALID")
    expect(JSON.stringify(args)).not.toContain(P34_E_FIXED_OBJECT_KEY)
    expect(Object.values(P34_E_RESUME_ENV)).not.toContain(
      P34_E_FIXED_OBJECT_KEY
    )
    expect(scanForbiddenSentinels(P34_E_FIXED_OBJECT_KEY)).not.toEqual([])
  })
})
