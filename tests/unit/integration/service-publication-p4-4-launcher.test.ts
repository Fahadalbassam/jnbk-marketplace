import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { beforeAll, describe, expect, it } from "vitest"

const repoRoot = path.resolve(__dirname, "../../..")
const launcherPath = path.join(
  repoRoot,
  "tests/integration/launch-p4-4-homelab-detached.ps1"
)
const runId = "0123456789abcdef0123456789abcdef"
const repositorySha = "a".repeat(40)
const aggregate = "b".repeat(64)
const participantFile =
  "service-publication-transaction-participant.integration.test.ts"
const publicationFile = "service-publication-transaction.integration.test.ts"

function powershellLiteral(value: string) {
  return `'${value.replace(/'/g, "''")}'`
}

/** Parse and load named function definitions only; never evaluate launcher main. */
function runHelperFixture(
  names: readonly string[],
  body: string,
  data: unknown = {},
  prepare?: (directory: string) => void
): unknown {
  const tempParent = path.resolve(os.tmpdir())
  const directory = fs.mkdtempSync(path.join(tempParent, "p44-launcher-test-"))
  try {
    prepare?.(directory)
    const dataPath = path.join(directory, "fixture.json")
    const scriptPath = path.join(directory, "fixture.ps1")
    fs.writeFileSync(dataPath, JSON.stringify(data), { flag: "wx" })
    fs.writeFileSync(
      scriptPath,
      `$ErrorActionPreference = 'Stop'
$tokens = $null
$parseErrors = $null
$launcherAst = [Management.Automation.Language.Parser]::ParseFile(${powershellLiteral(launcherPath)}, [ref]$tokens, [ref]$parseErrors)
if (@($parseErrors).Count -ne 0) { throw 'P44_LAUNCHER_PARSE_ERROR' }
foreach ($helperName in @(${names.map(powershellLiteral).join(",")})) {
  $definitions = @($launcherAst.FindAll({
    param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $helperName
  }, $true))
  if ($definitions.Count -ne 1) { throw 'P44_HELPER_DEFINITION_NOT_UNIQUE' }
  . ([scriptblock]::Create($definitions[0].Extent.Text))
}
function ssh { throw 'P44_FIXTURE_REAL_SSH_FORBIDDEN' }
function scp { throw 'P44_FIXTURE_REAL_SCP_FORBIDDEN' }
function docker { throw 'P44_FIXTURE_REAL_DOCKER_FORBIDDEN' }
$repoRoot = ${powershellLiteral(directory)}
$fixtureRoot = $repoRoot
$fixtureData = Get-Content -LiteralPath ${powershellLiteral(dataPath)} -Encoding UTF8 -Raw | ConvertFrom-Json
${body}
`,
      { flag: "wx" }
    )
    const environment: NodeJS.ProcessEnv = { NODE_ENV: "test" }
    const allowedNames = new Set([
      "path",
      "pathext",
      "systemroot",
      "windir",
      "comspec",
      "userprofile",
      "homedrive",
      "homepath",
      "appdata",
      "localappdata",
      "programdata",
      "allusersprofile",
      "systemdrive",
    ])
    for (const [name, value] of Object.entries(process.env)) {
      if (allowedNames.has(name.toLowerCase())) environment[name] = value
    }
    environment.TEMP = directory
    environment.TMP = directory
    environment.P44_UNSAFE_INHERITED_TEST_VALUE = "fixture-only"
    const result = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptPath,
      ],
      {
        cwd: directory,
        env: environment,
        encoding: "utf8",
        timeout: 30_000,
        windowsHide: true,
      }
    )
    if (result.error) throw result.error
    if (result.status !== 0) {
      throw new Error(
        `P44_HELPER_FIXTURE_FAILED:${result.status}:${result.stderr}`
      )
    }
    return JSON.parse(result.stdout.trim()) as unknown
  } finally {
    // Recursive teardown is limited to the exact fresh fixture directory.
    if (path.dirname(path.resolve(directory)) !== tempParent) {
      throw new Error("P44_FIXTURE_TEARDOWN_PATH_ESCAPE")
    }
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

function successfulReceiptFixture() {
  const identity = {
    proofRunId: runId,
    repositorySha,
    inputManifestAggregate: aggregate,
  }
  const app = 'app-id|true|0|{"production":{"NetworkID":"app-network"}}'
  const nginx = 'nginx-id|true|0|{"production":{"NetworkID":"app-network"}}'
  const fileExecutions = [
    [participantFile, 3],
    [publicationFile, 5],
  ].map(([testFile, count]) => ({
    testFile: String(testFile),
    attempts: 1,
    exitCode: 0,
    outcome: "PASS",
    interrupted: false,
    tunnelRestartsDuringAttempt: 0,
    testsPassed: Number(count),
    testsFailed: 0,
    testsTotal: Number(count),
    testsSkipped: 0,
    logPath: "/tmp/run-owned/sanitized.log",
    failureSummary: "",
  }))
  return {
    parent: {
      ...identity,
      schemaVersion: 2,
      receiptType: "P4_4_PARENT_OWNED_DURABLE_RECEIPT",
      repositoryBranch: "v2/main",
      authority: "COMMITTED",
      testFileNames: [participantFile, publicationFile],
    },
    workflow: {
      ...identity,
      schemaVersion: 1,
      receiptType: "P4_4_WORKFLOW_FINAL",
      repositoryBranch: "v2/main",
      authority: "COMMITTED",
      status: "COMPLETE",
      exitCode: 0,
      stage: "COMPLETE",
      runnerStarted: true,
      runnerFinished: true,
      runnerReceiptAccepted: true,
      workspaceResidual: 0,
      childProcessResidual: 0,
    },
    final: {
      ...identity,
      schemaVersion: 2,
      receiptType: "P4_4_FINAL_RUN_RECEIPT",
      executionMode: "HomelabHost",
      status: "COMPLETE",
      exitCode: 0,
      tunnelRestarts: 0,
      selectedFiles: [participantFile, publicationFile],
      fileExecutions,
      attemptRecords: fileExecutions.map((record) => ({ ...record })),
      cleanup: {
        containerResidual: 0,
        volumeResidual: 0,
        networkResidual: 0,
        remoteTempResidual: 0,
        childProcessResidual: 0,
        tunnelResidual: 0,
      },
      cleanupFailures: [] as string[],
      protected: {
        before: { app, nginx },
        after: { app, nginx },
        equal: true,
      },
      failureSummary: "",
    },
  }
}

type ReceiptFixture = ReturnType<typeof successfulReceiptFixture>
type ReceiptCase = {
  name: string
  accepted: boolean
  change?: (fixture: ReceiptFixture) => void
}

const receiptCases: ReceiptCase[] = [
  {
    name: "accepts exactly eight first-attempt cases with complete cleanup",
    accepted: true,
  },
  ...(["final", "workflow"] as const).flatMap((receipt) =>
    ["0", false].map((value) => ({
      name: `rejects ${receipt} ${typeof value} exit code`,
      accepted: false,
      change: (fixture: ReceiptFixture) => {
        Reflect.set(fixture[receipt], "exitCode", value)
      },
    }))
  ),
  ...(["final", "workflow"] as const).flatMap((receipt) =>
    (["proofRunId", "repositorySha", "inputManifestAggregate"] as const).map(
      (key) => ({
        name: `rejects ${receipt} ${key} from another authority`,
        accepted: false,
        change: (fixture: ReceiptFixture) => {
          fixture[receipt][key] = "c".repeat(fixture[receipt][key].length)
        },
      })
    )
  ),
  ...(
    [
      "containerResidual",
      "volumeResidual",
      "networkResidual",
      "remoteTempResidual",
      "childProcessResidual",
      "tunnelResidual",
    ] as const
  ).flatMap((key) => [
    {
      name: `rejects missing ${key} cleanup proof`,
      accepted: false,
      change: (fixture: ReceiptFixture) => {
        Reflect.deleteProperty(fixture.final.cleanup, key)
      },
    },
    {
      name: `rejects nonzero ${key} cleanup proof`,
      accepted: false,
      change: (fixture: ReceiptFixture) => {
        fixture.final.cleanup[key] = 1
      },
    },
  ]),
  {
    name: "rejects COMPLETE with a cleanup failure",
    accepted: false,
    change: (f) => {
      f.final.cleanupFailures.push("owned remote cleanup not proven")
    },
  },
  {
    name: "rejects missing workflow workspace cleanup",
    accepted: false,
    change: (f) => {
      Reflect.deleteProperty(f.workflow, "workspaceResidual")
    },
  },
  {
    name: "rejects a surviving workflow workspace",
    accepted: false,
    change: (f) => {
      f.workflow.workspaceResidual = 1
    },
  },
  {
    name: "rejects a surviving workflow child",
    accepted: false,
    change: (f) => {
      f.workflow.childProcessResidual = 1
    },
  },
  {
    name: "rejects final failure disguised by workflow exit zero",
    accepted: false,
    change: (f) => {
      f.final.exitCode = 1
      f.final.status = "FAILED"
    },
  },
  {
    name: "rejects workflow failure disguised by final exit zero",
    accepted: false,
    change: (f) => {
      f.workflow.exitCode = 1
      f.workflow.status = "FAILED"
    },
  },
  {
    name: "rejects a workflow whose status disagrees with its zero exit",
    accepted: false,
    change: (f) => {
      f.workflow.status = "FAILED"
    },
  },
  {
    name: "rejects an unaccepted runner receipt",
    accepted: false,
    change: (f) => {
      f.workflow.runnerReceiptAccepted = false
    },
  },
  {
    name: "rejects a runner that never started",
    accepted: false,
    change: (f) => {
      f.workflow.runnerStarted = false
    },
  },
  {
    name: "rejects a runner that never finished",
    accepted: false,
    change: (f) => {
      f.workflow.runnerFinished = false
    },
  },
  {
    name: "rejects a changed protected app network despite an equal claim",
    accepted: false,
    change: (f) => {
      f.final.protected.after.app = f.final.protected.before.app.replace(
        "app-network",
        "changed-network"
      )
    },
  },
  {
    name: "rejects a changed protected nginx network despite an equal claim",
    accepted: false,
    change: (f) => {
      f.final.protected.after.nginx = f.final.protected.before.nginx.replace(
        "app-network",
        "changed-network"
      )
    },
  },
  {
    name: "rejects absent protected-container baseline",
    accepted: false,
    change: (f) => {
      f.final.protected.before.app = ""
      f.final.protected.after.app = ""
    },
  },
  {
    name: "rejects a false protected invariance result",
    accepted: false,
    change: (f) => {
      f.final.protected.equal = false
    },
  },
  {
    name: "rejects a second file attempt",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions[0].attempts = 2
    },
  },
  {
    name: "rejects skipped tests even when totals claim eight",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions[0].testsSkipped = 1
    },
  },
  {
    name: "rejects missing skip-count evidence",
    accepted: false,
    change: (f) => {
      Reflect.deleteProperty(f.final.fileExecutions[0], "testsSkipped")
    },
  },
  {
    name: "rejects seven passed tests",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions[1].testsPassed = 4
    },
  },
  {
    name: "rejects a wrong total despite eight passed",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions[1].testsTotal = 6
    },
  },
  {
    name: "rejects any failed test",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions[1].testsFailed = 1
    },
  },
  {
    name: "rejects duplicate selected file execution",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions[1].testFile = participantFile
    },
  },
  {
    name: "rejects a third integration file",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions.push({
        ...f.final.fileExecutions[0],
        testFile: "unrelated.integration.test.ts",
      })
    },
  },
  {
    name: "rejects an interrupted test execution",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions[0].interrupted = true
    },
  },
  {
    name: "rejects a restarted Mongo data path",
    accepted: false,
    change: (f) => {
      f.final.fileExecutions[0].tunnelRestartsDuringAttempt = 1
    },
  },
  {
    name: "rejects a nonzero aggregate tunnel restart count",
    accepted: false,
    change: (f) => {
      f.final.tunnelRestarts = 1
    },
  },
  {
    name: "rejects an incomplete final status",
    accepted: false,
    change: (f) => {
      f.final.status = "FAILED"
    },
  },
]

const workflowFailureCases: ReceiptCase[] = [
  {
    name: "accepts an owned FAILED receipt with a nonzero exit",
    accepted: true,
  },
  {
    name: "accepts UNKNOWN authority for a bootstrap failure",
    accepted: true,
    change: (f) => {
      f.workflow.authority = "UNKNOWN"
    },
  },
  {
    name: "accepts the matching development candidate authority",
    accepted: true,
    change: (f) => {
      f.parent.authority = "DEVELOPMENT_CANDIDATE"
      f.workflow.authority = "DEVELOPMENT_CANDIDATE"
    },
  },
  ...[
    ["null", null],
    ["string", "17"],
    ["boolean", true],
    ["zero", 0],
    ["negative", -1],
    ["fractional", 1.5],
  ].map(([name, value]) => ({
    name: `rejects a ${name} failure exit code`,
    accepted: false,
    change: (f: ReceiptFixture) => {
      Reflect.set(f.workflow, "exitCode", value)
    },
  })),
  {
    name: "rejects a missing failure exit code before integer conversion",
    accepted: false,
    change: (f) => {
      Reflect.deleteProperty(f.workflow, "exitCode")
    },
  },
  ...(["proofRunId", "repositorySha", "inputManifestAggregate"] as const).map(
    (key) => ({
      name: `rejects failure ${key} from another authority`,
      accepted: false,
      change: (f: ReceiptFixture) => {
        f.workflow[key] = "c".repeat(f.workflow[key].length)
      },
    })
  ),
  ...[
    ["schemaVersion", 2],
    ["receiptType", "P4_4_FINAL_RUN_RECEIPT"],
    ["repositoryBranch", "unrelated"],
    ["authority", "DEVELOPMENT_CANDIDATE"],
    ["status", "COMPLETE"],
  ].map(([key, value]) => ({
    name: `rejects a mismatched failure ${key}`,
    accepted: false,
    change: (f: ReceiptFixture) => {
      Reflect.set(f.workflow, String(key), value)
    },
  })),
  ...(["workspaceResidual", "childProcessResidual"] as const).flatMap((key) => [
    {
      name: `rejects missing failure ${key} proof`,
      accepted: false,
      change: (f: ReceiptFixture) => {
        Reflect.deleteProperty(f.workflow, key)
      },
    },
    {
      name: `rejects nonzero failure ${key} proof`,
      accepted: false,
      change: (f: ReceiptFixture) => {
        f.workflow[key] = 1
      },
    },
  ]),
]

describe.runIf(process.platform === "win32")(
  "P4.4 Windows launcher receipt authority",
  () => {
    let results: Array<{ name: string; accepted: boolean; error: string }>
    beforeAll(() => {
      const cases = receiptCases.map(({ name, change }) => {
        const fixture = successfulReceiptFixture()
        change?.(fixture)
        return { name, ...fixture }
      })
      results = runHelperFixture(
        ["Assert-P44FinalReceipt"],
        `$results = @(foreach ($case in $fixtureData) {
  try {
    Assert-P44FinalReceipt $case.final $case.workflow $case.parent
    [pscustomobject]@{ name=$case.name; accepted=$true; error='' }
  } catch {
    [pscustomobject]@{ name=$case.name; accepted=$false; error=$_.Exception.Message }
  }
})
ConvertTo-Json -InputObject $results -Compress -Depth 8`,
        cases
      ) as typeof results
    }, 35_000)

    it.each(receiptCases)("$name", ({ name, accepted }) => {
      const observed = results.find((result) => result.name === name)
      expect(observed, name).toBeDefined()
      expect(observed?.accepted, `${name}: ${observed?.error}`).toBe(accepted)
    })
  }
)

describe.runIf(process.platform === "win32")(
  "P4.4 Windows launcher workflow failure authority",
  () => {
    let results: Array<{ name: string; accepted: boolean; error: string }>
    beforeAll(() => {
      const cases = workflowFailureCases.map(({ name, change }) => {
        const fixture = successfulReceiptFixture()
        fixture.workflow.status = "FAILED"
        fixture.workflow.exitCode = 17
        fixture.workflow.runnerStarted = false
        fixture.workflow.runnerFinished = false
        fixture.workflow.runnerReceiptAccepted = false
        change?.(fixture)
        return { name, parent: fixture.parent, workflow: fixture.workflow }
      })
      results = runHelperFixture(
        ["Assert-P44WorkflowFailureReceipt"],
        `$results = @(foreach ($case in $fixtureData) {
  try {
    Assert-P44WorkflowFailureReceipt $case.workflow $case.parent
    [pscustomobject]@{ name=$case.name; accepted=$true; error='' }
  } catch {
    [pscustomobject]@{ name=$case.name; accepted=$false; error=$_.Exception.Message }
  }
})
ConvertTo-Json -InputObject $results -Compress -Depth 8`,
        cases
      ) as typeof results
    }, 35_000)

    it.each(workflowFailureCases)("$name", ({ name, accepted }) => {
      const observed = results.find((result) => result.name === name)
      expect(observed, name).toBeDefined()
      expect(observed?.accepted, `${name}: ${observed?.error}`).toBe(accepted)
      if (!accepted) {
        expect(observed?.error).toBe("P4_4_WORKFLOW_FAILURE_RECEIPT_INVALID")
      }
    })
  }
)

describe.runIf(process.platform === "win32")(
  "P4.4 Windows launcher local boundaries",
  () => {
    it("round-trips native arguments without evaluating shell syntax or inheriting application values", () => {
      const values = [
        "",
        "plain",
        "two words",
        "\ttabbed value\t",
        'embedded "quotes"',
        'backslash\\"before quote',
        "trailing\\",
        "C:\\directory with spaces\\",
        "two trailing\\\\",
        'quotes "and space"\\',
        "العربية English",
        "literal $HOME; $(Write-Output unsafe) & | < >",
      ]
      const result = runHelperFixture(
        ["ConvertTo-P44NativeArgument", "Invoke-P44Native"],
        `$nativeArguments = @((Join-Path $fixtureRoot 'argument probe with spaces.cjs')) + @($fixtureData.values)
$result = Invoke-P44Native $fixtureData.node $nativeArguments 10
ConvertTo-Json -InputObject $result -Compress`,
        { node: process.execPath, values },
        (directory) =>
          fs.writeFileSync(
            path.join(directory, "argument probe with spaces.cjs"),
            'process.stdout.write(Buffer.from(JSON.stringify({args:process.argv.slice(2),inherited:Object.hasOwn(process.env,"P44_UNSAFE_INHERITED_TEST_VALUE")}),"utf8").toString("base64"))',
            { flag: "wx" }
          )
      ) as { ExitCode: number; Stdout: string; Stderr: string }
      expect(result.ExitCode, result.Stderr).toBe(0)
      expect(
        JSON.parse(Buffer.from(result.Stdout, "base64").toString("utf8"))
      ).toEqual({ args: values, inherited: false })
    }, 35_000)

    it("bounds inherited pipe readers and reaps an owned child after its parent exits", () => {
      const result = runHelperFixture(
        ["ConvertTo-P44NativeArgument", "Invoke-P44Native"],
        `$identityPath = Join-Path $fixtureRoot 'pipe-child.json'
$watch = [Diagnostics.Stopwatch]::StartNew()
$nativeResult = $null
$nativeError = ''
try {
  $nativeResult = Invoke-P44Native $fixtureData.node @((Join-Path $fixtureRoot 'exited parent.cjs'), $identityPath) 1
} catch { $nativeError = $_.Exception.Message }
$elapsed = $watch.ElapsedMilliseconds
$watch.Stop()
$identity = Get-Content -LiteralPath $identityPath -Encoding UTF8 -Raw | ConvertFrom-Json
$remainingChild = Get-Process -Id ([int]$identity.child) -ErrorAction SilentlyContinue
$childAliveAtReturn = $null -ne $remainingChild
if ($null -ne $remainingChild) {
  # The local fixture self-exits after eight seconds. Waiting here keeps even a
  # failing implementation from leaving a test process behind; no foreign kill.
  try {
    if (-not $remainingChild.WaitForExit(10000)) { throw 'P44_PIPE_FIXTURE_DID_NOT_SELF_TERMINATE' }
  } finally { $remainingChild.Dispose() }
}
[pscustomobject]@{
  exitCode=$(if ($null -eq $nativeResult) {$null} else {$nativeResult.ExitCode})
  error=$nativeError
  elapsedMilliseconds=$elapsed
  childAliveAtReturn=$childAliveAtReturn
} | ConvertTo-Json -Compress`,
        { node: process.execPath },
        (directory) =>
          fs.writeFileSync(
            path.join(directory, "exited parent.cjs"),
            `const fs = require("node:fs");
const { spawn } = require("node:child_process");
const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"], {
  stdio: ["ignore", "inherit", "inherit"], windowsHide: true, detached: true,
});
fs.writeFileSync(process.argv[2], JSON.stringify({ parent: process.pid, child: child.pid }));
setTimeout(() => process.exit(0), 300);
`,
            { flag: "wx" }
          )
      ) as {
        exitCode: number | null
        error: string
        elapsedMilliseconds: number
        childAliveAtReturn: boolean
      }
      expect(result.error).toBe("")
      expect(result.exitCode).toBe(255)
      expect(result.childAliveAtReturn).toBe(false)
      // One-second operation budget plus bounded process reconciliation, well
      // before the fixture's eight-second natural pipe close.
      expect(result.elapsedMilliseconds).toBeLessThan(6_000)
    }, 35_000)

    it("requires exact resumed directory ownership and rejects escaped, missing, or linked targets", () => {
      const result = runHelperFixture(
        ["Assert-P44LocalDirectory", "Remove-P44OwnedStage"],
        `$expectedName = 'jnbk-p44-stage-${runId}'
$owned = Join-Path $fixtureRoot $expectedName
$owner = '${runId} ${repositorySha} ${aggregate}'
[void][IO.Directory]::CreateDirectory($owned)
[IO.File]::WriteAllText((Join-Path $owned 'owner'), $owner + [Environment]::NewLine)
function Capture-Validation([string]$Name, [scriptblock]$Action) {
  try { & $Action; [pscustomobject]@{ name=$Name; accepted=$true; error='' } }
  catch { [pscustomobject]@{ name=$Name; accepted=$false; error=$_.Exception.Message } }
}
$results = @()
$results += Capture-Validation 'owned' { Assert-P44LocalDirectory $owned $expectedName $owner }
$results += Capture-Validation 'wrong-owner' { Assert-P44LocalDirectory $owned $expectedName ($owner + 'different') }
$results += Capture-Validation 'path-escape' { Assert-P44LocalDirectory (Join-Path $owned '../foreign') $expectedName $owner }
[IO.File]::Delete((Join-Path $owned 'owner'))
$results += Capture-Validation 'missing-marker' { Assert-P44LocalDirectory $owned $expectedName $owner }
[IO.File]::WriteAllText((Join-Path $owned 'owner'), $owner)
$outside = Join-Path $fixtureRoot 'retained-foreign-fixture'
[void][IO.Directory]::CreateDirectory($outside)
[IO.File]::WriteAllText((Join-Path $outside 'sentinel'), 'retained')
[void](New-Item -ItemType Junction -Path (Join-Path $owned 'linked-child') -Target $outside)
$results += Capture-Validation 'nested-link-removal' { Remove-P44OwnedStage $owned '${runId}' $owner }
$results += [pscustomobject]@{ name='foreign-preserved'; accepted=(Test-Path -LiteralPath (Join-Path $outside 'sentinel')); error='' }
$linkedName = 'jnbk-p44-receipt-${runId}'
$linkedPath = Join-Path $fixtureRoot $linkedName
[void](New-Item -ItemType Junction -Path $linkedPath -Target $owned)
$results += Capture-Validation 'linked-resume-directory' { Assert-P44LocalDirectory $linkedPath $linkedName $owner }
ConvertTo-Json -InputObject $results -Compress -Depth 8`
      ) as Array<{ name: string; accepted: boolean; error: string }>
      expect(result.map(({ name, accepted }) => ({ name, accepted }))).toEqual([
        { name: "owned", accepted: true },
        { name: "wrong-owner", accepted: false },
        { name: "path-escape", accepted: false },
        { name: "missing-marker", accepted: false },
        { name: "nested-link-removal", accepted: false },
        { name: "foreign-preserved", accepted: true },
        { name: "linked-resume-directory", accepted: false },
      ])
      expect(result.find((item) => item.name === "wrong-owner")?.error).toBe(
        "P4_4_LOCAL_OWNER_MISMATCH"
      )
      expect(result.find((item) => item.name === "path-escape")?.error).toBe(
        "P4_4_LOCAL_PATH_ESCAPE"
      )
      expect(
        result.find((item) => item.name === "nested-link-removal")?.error
      ).toBe("P4_4_STAGE_LINK_REFUSES_REMOVAL")
      expect(
        result.find((item) => item.name === "linked-resume-directory")?.error
      ).toBe("P4_4_LOCAL_PATH_LINK")
    }, 35_000)
  }
)
