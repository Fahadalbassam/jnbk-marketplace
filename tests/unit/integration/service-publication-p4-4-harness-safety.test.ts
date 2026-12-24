import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

const repoRoot = path.resolve(__dirname, "../../..")
const integrationDir = path.join(repoRoot, "tests/integration")
const runnerPath = path.join(integrationDir, "run-service-gig-mongo.ps1")

const P4_4_PUBLICATION_FILES = [
  "service-publication-transaction.integration.test.ts",
  "service-publication-transaction-participant.integration.test.ts",
] as const

const INDEX_CREATING_INTEGRATION_FILES = [
  "mongo-foundation.integration.test.ts",
  "rate-limit-mongo.integration.test.ts",
  "service-gig-persistence.integration.test.ts",
  "settlement-beneficiary-persistence.integration.test.ts",
] as const

function readIntegrationSource(basename: string) {
  return fs.readFileSync(path.join(integrationDir, basename), "utf8")
}

function historicalIntegrationInventory() {
  const result = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "Get-ChildItem -LiteralPath 'tests/integration' -Filter '*.integration.test.ts' | Sort-Object Name | ForEach-Object { $_.Name }",
    ],
    { cwd: repoRoot, encoding: "utf8", timeout: 30_000 }
  )
  expect(result.status).toBe(0)
  return (result.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.endsWith(".integration.test.ts"))
}

function invokeValidationOnly(
  testFileNames: string[] = [],
  options: Readonly<{
    pathPrefix?: string
    timeoutMs?: number
    cwd?: string
    executionMode?: "LaptopTunnel" | "HomelabHost" | "HomelabHostDetached"
  }> = {}
) {
  const workingDir = options.cwd ?? repoRoot
  const escapedNames = testFileNames
    .map((name) => `'${name.replace(/'/g, "''")}'`)
    .join(",")
  const testFileArgs =
    testFileNames.length > 0 ? `-TestFileNames @(${escapedNames})` : ""
  const modeArg = options.executionMode
    ? `-ExecutionMode ${options.executionMode}`
    : ""
  const command = `Set-Location '${workingDir.replace(/'/g, "''")}'; & '${runnerPath.replace(/'/g, "''")}' -ValidateTestFileNames ${modeArg} ${testFileArgs}`.trim()
  const env = { ...process.env }
  if (options.pathPrefix) {
    env.Path = `${options.pathPrefix};${env.Path ?? ""}`
  }
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command],
    {
      encoding: "utf8",
      timeout: options.timeoutMs ?? 30_000,
      env,
    }
  )
  return {
    exitCode: result.status ?? -1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  }
}

function parseValidatedBasenames(output: string) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.endsWith(".integration.test.ts"))
}

function expectValidationFailure(testFileNames: string[]) {
  const result = invokeValidationOnly(testFileNames)
  expect(result.exitCode).not.toBe(0)
  expect(result.error).toBeUndefined()
}

const P4_4_PROVISION_READ_CHAIN =
  "IFS= read -r key_material && IFS= read -r password_material && IFS= read -r ping_material && IFS= read -r initiate_material && IFS= read -r primary_material &&"

const P4_4_PROVISION_INPUT_ASSIGNMENT =
  '$provisionInput = "$keyBase64`n$databasePassword`n$pingScriptBase64`n$initiateScriptBase64`n$primaryScriptBase64`n"'

const P4_4_PROVISION_FIELD_NAMES = [
  "key_material",
  "password_material",
  "ping_material",
  "initiate_material",
  "primary_material",
] as const

function readRunnerSource() {
  return fs.readFileSync(runnerPath, "utf8")
}

function runRunnerFunctions(names: string[], body: string) {
  const command = `
$ErrorActionPreference = "Stop"
$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile('${runnerPath.replace(/'/g, "''")}', [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -ne 0) { throw "Runner parse failed" }
foreach ($functionName in @(${names.map((name) => `'${name}'`).join(",")})) {
  $definition = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $functionName }, $true)
  if ($null -eq $definition) { throw "Runner function missing" }
  Invoke-Expression $definition.Extent.Text
}
${body}
`.trim()
  const result = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command", command], {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: 30_000,
  })
  expect(result.error).toBeUndefined()
  if (result.status !== 0) {
    throw new Error(`Runner function probe failed: ${result.stderr || result.stdout}`)
  }
  return JSON.parse(result.stdout.trim()) as Record<string, unknown>
}

function bashReadR(input: string, offset: number) {
  let line = ""
  let index = offset
  while (index < input.length && input[index] !== "\n") {
    line += input[index]
    index += 1
  }
  if (index < input.length && input[index] === "\n") {
    return { line, nextOffset: index + 1, exitCode: 0 }
  }
  return { line, nextOffset: index, exitCode: line.length > 0 ? 1 : 1 }
}

function simulateProvisionReadChain(input: string) {
  let offset = 0
  const records: string[] = []
  for (const fieldName of P4_4_PROVISION_FIELD_NAMES) {
    const result = bashReadR(input, offset)
    records.push(result.line)
    offset = result.nextOffset
    if (result.exitCode !== 0) {
      return { exitCode: result.exitCode, records, failedField: fieldName }
    }
  }
  return { exitCode: 0, records, failedField: null }
}

function loadIntegrationVitestConfig() {
  const loader = `
import config from "./tests/integration/vitest.config.ts";
console.log(JSON.stringify({
  envDir: config.envDir,
  environment: config.test.environment,
  fileParallelism: config.test.fileParallelism,
  maxWorkers: config.test.maxWorkers,
  setupFiles: config.test.setupFiles,
}));
`.trim()
  const tsxCli = path.join(repoRoot, "node_modules/tsx/dist/cli.mjs")
  const result = spawnSync(
    process.execPath,
    [tsxCli, "-e", loader],
    { cwd: repoRoot, encoding: "utf8", timeout: 60_000 }
  )
  if (result.status !== 0) {
    throw new Error(
      `Unable to load integration Vitest config: ${result.stderr || result.stdout}`
    )
  }
  return JSON.parse(result.stdout.trim()) as {
    envDir: boolean
    environment: string
    fileParallelism: boolean
    maxWorkers: number
    setupFiles: string[]
  }
}

describe("P4.4 harness safety contract", () => {
  it("imports the integration Vitest config with envDir disabled", () => {
    const vitestConfig = loadIntegrationVitestConfig()
    expect(vitestConfig.envDir).toBe(false)
    expect(vitestConfig.environment).toBe("node")
    expect(vitestConfig.fileParallelism).toBe(false)
    expect(vitestConfig.maxWorkers).toBe(1)
    expect(vitestConfig.setupFiles).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/disposable-mongo-target\.ts$/),
      ])
    )
  })

  it("validates the exact P4.4 publication selection through the runner", () => {
    const result = invokeValidationOnly([...P4_4_PUBLICATION_FILES])
    expect(result.exitCode).toBe(0)
    expect(result.error).toBeUndefined()
    expect(parseValidatedBasenames(result.stdout)).toEqual([
      ...P4_4_PUBLICATION_FILES,
    ])
  })

  it("preserves no-argument historical integration inventory selection", () => {
    const result = invokeValidationOnly()
    expect(result.exitCode).toBe(0)
    expect(parseValidatedBasenames(result.stdout)).toEqual(
      historicalIntegrationInventory()
    )
  })

  it("rejects unsafe bounded selector basenames in validation-only mode", () => {
    expectValidationFailure(["../escape.integration.test.ts"])
    expectValidationFailure(["..\\escape.integration.test.ts"])
    expectValidationFailure(["sub/escape.integration.test.ts"])
    expectValidationFailure(["sub\\escape.integration.test.ts"])
    expectValidationFailure([
      path.join(integrationDir, "service-publication-transaction.integration.test.ts"),
    ])
    expectValidationFailure(["*.integration.test.ts"])
    expectValidationFailure(["missing.integration.test.ts"])
    expectValidationFailure(["not-an-integration.test.ts"])
  })

  it("rejects duplicate selected basenames in validation-only mode", () => {
    expectValidationFailure([
      "service-publication-transaction.integration.test.ts",
      "service-publication-transaction.integration.test.ts",
    ])
  })

  it("rejects explicit filesystem-link escape attempts in validation-only mode", () => {
    const outsideDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "p44-link-outside-")
    )
    const outsideTarget = path.join(
      outsideDir,
      "outside-target.integration.test.ts"
    )
    const linkBasename = "p44-link-escape.integration.test.ts"
    const linkPath = path.join(integrationDir, linkBasename)
    fs.writeFileSync(outsideTarget, "// outside target\n")
    try {
      fs.linkSync(outsideTarget, linkPath)
      expectValidationFailure([linkBasename])
      const regular = invokeValidationOnly([
        "service-publication-transaction.integration.test.ts",
      ])
      expect(regular.exitCode).toBe(0)
      expect(parseValidatedBasenames(regular.stdout)).toEqual([
        "service-publication-transaction.integration.test.ts",
      ])
    } finally {
      if (fs.existsSync(linkPath)) {
        fs.unlinkSync(linkPath)
      }
      fs.rmSync(outsideDir, { recursive: true, force: true })
    }
  })

  it("rejects default-selection filesystem-link escape in validation-only mode", () => {
    const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "p44-ssh-stub-"))
    const markerPath = path.join(stubDir, "ssh-invoked.marker")
    const sshStubPath = path.join(stubDir, "ssh.cmd")
    fs.writeFileSync(
      sshStubPath,
      `@echo off\r\n(echo invoked)>"${markerPath.replace(/\\/g, "\\\\")}"\r\nexit 1\r\n`
    )
    const outsideDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "p44-default-link-outside-")
    )
    const outsideTarget = path.join(
      outsideDir,
      "outside-default.integration.test.ts"
    )
    const linkBasename = "p44-default-link-escape.integration.test.ts"
    const linkPath = path.join(integrationDir, linkBasename)
    fs.writeFileSync(outsideTarget, "// outside default target\n")
    try {
      fs.linkSync(outsideTarget, linkPath)
      const result = invokeValidationOnly([], {
        pathPrefix: stubDir,
        timeoutMs: 30_000,
      })
      expect(result.exitCode).not.toBe(0)
      expect(result.error).toBeUndefined()
      expect(parseValidatedBasenames(result.stdout)).not.toContain(linkBasename)
      expect(fs.existsSync(markerPath)).toBe(false)
    } finally {
      if (fs.existsSync(linkPath)) {
        fs.unlinkSync(linkPath)
      }
      fs.rmSync(outsideDir, { recursive: true, force: true })
      fs.rmSync(stubDir, { recursive: true, force: true })
    }
  })

  it("rejects integration-root junction escape in validation-only mode", () => {
    const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "p44-ssh-stub-"))
    const markerPath = path.join(stubDir, "ssh-invoked.marker")
    const sshStubPath = path.join(stubDir, "ssh.cmd")
    fs.writeFileSync(
      sshStubPath,
      `@echo off\r\n(echo invoked)>"${markerPath.replace(/\\/g, "\\\\")}"\r\nexit 1\r\n`
    )
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "p44-root-reparse-"))
    const outsideDir = path.join(tempRoot, "outside-target")
    const junctionPath = path.join(tempRoot, "tests", "integration")
    const outsideTest = path.join(
      outsideDir,
      "p44-root-junction.integration.test.ts"
    )
    fs.mkdirSync(outsideDir, { recursive: true })
    fs.mkdirSync(path.dirname(junctionPath), { recursive: true })
    fs.writeFileSync(outsideTest, "// outside junction target\n")
    const junction = spawnSync(
      "cmd.exe",
      ["/c", "mklink", "/J", junctionPath, outsideDir],
      { encoding: "utf8", timeout: 15_000 }
    )
    expect(junction.status).toBe(0)
    try {
      const result = invokeValidationOnly([], {
        cwd: tempRoot,
        pathPrefix: stubDir,
        timeoutMs: 30_000,
      })
      expect(result.exitCode).not.toBe(0)
      expect(result.error).toBeUndefined()
      expect(parseValidatedBasenames(result.stdout)).toEqual([])
      expect(fs.existsSync(markerPath)).toBe(false)
    } finally {
      if (fs.existsSync(junctionPath)) {
        fs.rmSync(junctionPath, { recursive: true, force: true })
      }
      fs.rmSync(tempRoot, { recursive: true, force: true })
      fs.rmSync(stubDir, { recursive: true, force: true })
    }
  })

  it("does not invoke SSH during validation-only mode", () => {
    const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "p44-ssh-stub-"))
    const markerPath = path.join(stubDir, "ssh-invoked.marker")
    const sshStubPath = path.join(stubDir, "ssh.cmd")
    fs.writeFileSync(
      sshStubPath,
      `@echo off\r\n(echo invoked)>"${markerPath.replace(/\\/g, "\\\\")}"\r\nexit 1\r\n`
    )
    try {
      const result = invokeValidationOnly([...P4_4_PUBLICATION_FILES], {
        pathPrefix: stubDir,
      })
      expect(result.exitCode).toBe(0)
      expect(fs.existsSync(markerPath)).toBe(false)
    } finally {
      fs.rmSync(stubDir, { recursive: true, force: true })
    }
  })

  it("preserves five-line newline-terminated provision stdin wiring", () => {
    const runner = readRunnerSource()
    expect(runner).toContain(P4_4_PROVISION_READ_CHAIN)
    expect(runner).toContain(P4_4_PROVISION_INPUT_ASSIGNMENT)
    expect(runner).not.toContain(
      '$provisionInput = "$keyBase64`n$databasePassword`n$pingScriptBase64`n$initiateScriptBase64`n$primaryScriptBase64"'
    )
    const readMatches = runner.match(/IFS= read -r \w+_material/g) ?? []
    const provisionReads = readMatches.filter((match) =>
      P4_4_PROVISION_FIELD_NAMES.some((field) => match.endsWith(field))
    )
    expect(provisionReads).toHaveLength(5)
    expect(provisionReads).toEqual(
      P4_4_PROVISION_FIELD_NAMES.map((field) => `IFS= read -r ${field}`)
    )

    const sampleFields = [
      "sample-key-base64",
      "sample-password",
      "sample-ping-base64",
      "sample-initiate-base64",
      "sample-primary-base64",
    ]
    const terminatedWire = `${sampleFields.join("\n")}\n`
    const untrimmedWire = sampleFields.join("\n")
    const terminated = simulateProvisionReadChain(terminatedWire)
    const untrimmed = simulateProvisionReadChain(untrimmedWire)
    expect(terminated.exitCode).toBe(0)
    expect(terminated.records).toEqual(sampleFields)
    expect(untrimmed.exitCode).toBe(1)
    expect(untrimmed.failedField).toBe("primary_material")
    expect(untrimmed.records).toEqual(sampleFields)
  })

  it("binds runner-selected P4.4 files to index-free source inspection", () => {
    const result = invokeValidationOnly([...P4_4_PUBLICATION_FILES])
    expect(result.exitCode).toBe(0)
    const selected = parseValidatedBasenames(result.stdout)
    expect(selected).toEqual([...P4_4_PUBLICATION_FILES])
    for (const basename of selected) {
      expect(readIntegrationSource(basename)).not.toMatch(/\bcreateIndex\s*\(/)
    }
    for (const basename of INDEX_CREATING_INTEGRATION_FILES) {
      expect(selected).not.toContain(basename)
      expect(readIntegrationSource(basename)).toMatch(/\bcreateIndex\s*\(/)
    }
  })

  it("declares homelab-host detached execution and tunnel-interrupt safety", () => {
    const runner = readRunnerSource()
    expect(runner).toContain('ValidateSet("LaptopTunnel", "HomelabHost", "HomelabHostDetached")')
    expect(runner).toContain("launch-p4-4-homelab-detached.ps1")
    expect(runner).toContain("Test-P44HomelabHostTarget")
    expect(runner).toContain("tunnel lost during active test (interrupted)")
    expect(runner).not.toMatch(
      /if \(\$tunnel\.HasExited\) \{\s*\$tunnel\.Dispose\(\)[\s\S]*?\$tunnel = Start-LocalTunnel \$tunnelArguments \$localPort[\s\S]*?Write-Output "Disposable Mongo integration: tunnel restarted"[\s\S]*?\}\s*if \(\$childExited\)/
    )
    expect(fs.existsSync(path.join(integrationDir, "bootstrap-p4-4-homelab-host.sh"))).toBe(true)
    expect(fs.existsSync(path.join(integrationDir, "launch-p4-4-homelab-detached.ps1"))).toBe(true)
    expect(fs.existsSync(path.join(integrationDir, "p4-4-input-manifest.mjs"))).toBe(true)
  })

  it("keeps detached and host validation entirely before launch or target access", () => {
    const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "p44-validation-stub-"))
    const marker = path.join(stubDir, "transport.marker")
    for (const executable of ["ssh", "scp", "docker"]) {
      fs.writeFileSync(path.join(stubDir, `${executable}.cmd`), `@echo off\r\n(echo invoked)>"${marker}"\r\nexit 97\r\n`)
    }
    try {
      for (const executionMode of ["HomelabHost", "HomelabHostDetached"] as const) {
        const valid = invokeValidationOnly([], { executionMode, pathPrefix: stubDir })
        expect(valid.exitCode).toBe(0)
        expect(parseValidatedBasenames(valid.stdout).sort()).toEqual([...P4_4_PUBLICATION_FILES].sort())
        const invalid = invokeValidationOnly([INDEX_CREATING_INTEGRATION_FILES[0]], { executionMode, pathPrefix: stubDir })
        expect(invalid.exitCode).not.toBe(0)
        expect(fs.existsSync(marker)).toBe(false)
      }
    } finally {
      fs.rmSync(stubDir, { recursive: true, force: true })
    }
  })

  it("awaits real redirected string tasks in the isolated local Bash helper", () => {
    const gitBash = path.join(process.env.ProgramFiles ?? "C:/Program Files", "Git/bin/bash.exe")
    const bash = process.platform === "win32" && fs.existsSync(gitBash) ? gitBash : "/bin/bash"
    const result = runRunnerFunctions(["Invoke-LocalHomelabResult"], `
function Get-Command { [pscustomobject]@{ Source = '${bash.replace(/'/g, "''")}' } }
$env:P44_FORBIDDEN_INHERITED_VALUE = "must-not-reach-child"
$command = 'set -e; IFS= read -r input; printf "%s\\n" "$input"; test -z "$P44_FORBIDDEN_INHERITED_VALUE"; printf "unset\\n"; printf "%s\\n" "$LC_ALL"; printf "diagnostic" >&2'
$result = Invoke-LocalHomelabResult $command ("harmless-input" + [char]10)
$waitExpressions = @($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.InvokeMemberExpressionAst] -and $node.Extent.Text -match '^\\[System.Threading.Tasks.Task\\]::WhenAll' -and $node.Extent.Text -notmatch '\\.Wait\\(' }, $true))
if ($waitExpressions.Count -ne 2) { throw "Both output wait sites must exist" }
$stdoutTask = [System.Threading.Tasks.Task]::FromResult([string]"stdout")
$stderrTask = [System.Threading.Tasks.Task]::FromResult([string]"stderr")
$waitResults = @($waitExpressions | ForEach-Object {
  $wait = Invoke-Expression $_.Extent.Text
  $wait.Wait(1000)
})
[ordered]@{ exitCode=$result.ExitCode; output=@($result.Output); hadStandardError=$result.HadStandardError; waitResults=$waitResults } | ConvertTo-Json -Depth 4
`)
    expect(result).toEqual({
      exitCode: 0,
      output: ["harmless-input", "unset", "C"],
      hadStandardError: true,
      waitResults: [true, true],
    })
  })

  it("accepts a scalar protected snapshot intact and rejects missing, malformed, or multiple rows", () => {
    const result = runRunnerFunctions(["Get-ProtectedContainerState"], `
function Invoke-Remote { $script:protectedOutput }
$full = ('a' * 64) + '|running|2|{"proof-network":{"NetworkID":"example","IPAddress":"172.30.0.2"}}'
$script:protectedOutput = $full
$accepted = Get-ProtectedContainerState "jnbk-app"
$rejected = [System.Collections.Generic.List[bool]]::new()
foreach ($fixture in @(
  [pscustomobject]@{ rows=@() },
  [pscustomobject]@{ rows=@('invalid') },
  [pscustomobject]@{ rows=@(('a' * 64) + '|running|0') },
  [pscustomobject]@{ rows=@($full, $full) }
)) {
  $script:protectedOutput = $fixture.rows
  try { $null = Get-ProtectedContainerState "jnbk-nginx"; $rejected.Add($false) }
  catch { $rejected.Add($_.Exception.Message -ceq "Protected homelab container state could not be determined.") }
}
[ordered]@{ acceptedIntact=($accepted -ceq $full); rejected=$rejected.ToArray() } | ConvertTo-Json
`)
    expect(result).toEqual({ acceptedIntact: true, rejected: [true, true, true, true] })
  })

  it("requires only the named data volume plus configdb tmpfs and removes owned anonymous volumes", () => {
    const result = runRunnerFunctions(["Assert-P44ContainerMountIsolation"], `
function Invoke-Remote { $script:mountRows }
function MountResponse([string]$Mounts) { '{"mounts":' + $Mounts + ',"tmpfs":{"/data/configdb":"rw,nosuid,nodev,noexec,size=16m,mode=0700"}}' }
$good = MountResponse '[{"Type":"volume","Name":"owned-volume","Destination":"/data/db"},{"Type":"tmpfs","Destination":"/data/configdb"},{"Type":"bind","Destination":"/run/jnbk-ping.js"}]'
$script:mountRows = $good
Assert-P44ContainerMountIsolation "owned-container" "owned-volume"
$script:mountRows = MountResponse '[{"Type":"volume","Name":"owned-volume","Destination":"/data/db"}]'
Assert-P44ContainerMountIsolation "owned-container" "owned-volume"
$rejected = [System.Collections.Generic.List[bool]]::new()
foreach ($fixture in @(
  [pscustomobject]@{ rows=@() },
  [pscustomobject]@{ rows=@('invalid-json') },
  [pscustomobject]@{ rows=@($good, $good) },
  [pscustomobject]@{ rows=@($good.Replace('owned-volume', 'foreign-volume')) },
  [pscustomobject]@{ rows=@($good.Replace('"tmpfs":{"/data/configdb":"rw,nosuid,nodev,noexec,size=16m,mode=0700"}', '"tmpfs":{}')) },
  [pscustomobject]@{ rows=@((MountResponse '[{"Type":"volume","Name":"owned-volume","Destination":"/data/db"},{"Type":"volume","Name":"anonymous-config","Destination":"/data/configdb"}]')) },
  [pscustomobject]@{ rows=@((MountResponse '[{"Type":"volume","Name":"owned-volume","Destination":"/data/db"},{"Type":"tmpfs","Destination":"/data/configdb"},{"Type":"volume","Name":"anonymous-extra","Destination":"/unexpected"}]')) }
)) {
  $script:mountRows = $fixture.rows
  try { Assert-P44ContainerMountIsolation "owned-container" "owned-volume"; $rejected.Add($false) }
  catch { $rejected.Add($_.Exception.Message -ceq "Disposable Mongo container mount isolation was not established.") }
}
[ordered]@{ rejected=$rejected.ToArray() } | ConvertTo-Json
`)
    expect(result).toEqual({ rejected: [true, true, true, true, true, true, true] })
    const runner = readRunnerSource()
    expect(runner).toContain("--tmpfs '/data/configdb:rw,nosuid,nodev,noexec,size=16m,mode=0700'")
    expect(runner).toContain("Assert-P44ContainerMountIsolation $containerName $volumeName")
    expect(runner).toContain("sudo -n docker rm -f -v --")
    expect(runner).toContain("sudo -n docker container rm -f -v --")
    expect(runner).not.toMatch(/sudo -n docker (?:container )?rm -f --/)
  })

  it("parses real Vitest totals and distinguishes skipped, failed, and missing results", () => {
    const parsed = runRunnerFunctions(["Get-P44TestCounts"], `
[ordered]@{
  pass = Get-P44TestCounts "      Tests  3 passed (3)"
  fail = Get-P44TestCounts "      Tests  2 failed | 3 passed (5)"
  skipped = Get-P44TestCounts "      Tests  2 passed | 1 skipped (3)"
  missing = Get-P44TestCounts "A process exited without a Vitest summary"
} | ConvertTo-Json -Depth 4
`)
    expect(parsed.pass).toMatchObject({ passed: 3, failed: 0, total: 3, skipped: 0, observed: true })
    expect(parsed.fail).toMatchObject({ passed: 3, failed: 2, total: 5 })
    expect(parsed.skipped).toMatchObject({ passed: 2, skipped: 1, total: 3 })
    expect(parsed.missing).toMatchObject({ observed: false, passed: 0 })
  })

  it("never reports COMPLETE for failed cleanup, changed networks, or a retried file", () => {
    const results = runRunnerFunctions(["New-P44FinalReceipt"], `
$ExecutionMode = "HomelabHost"
$script:runStartedAtUtc = "2026-01-01T00:00:00Z"
$script:physicalBasenames = @("service-publication-transaction-participant.integration.test.ts", "service-publication-transaction.integration.test.ts")
$script:fileExecutionRecords = [System.Collections.Generic.List[object]]::new()
$script:attemptRecords = [System.Collections.Generic.List[object]]::new()
foreach ($name in $script:physicalBasenames) {
  $count = if ($name -match "participant") { 3 } else { 5 }
  $script:fileExecutionRecords.Add([ordered]@{ testFile=$name; attempts=1; exitCode=0; outcome="PASS"; interrupted=$false; tunnelRestartsDuringAttempt=0; testsPassed=$count; testsTotal=$count; testsFailed=0; testsSkipped=0 })
}
$cleanup = [ordered]@{ containerResidual=0; volumeResidual=0; networkResidual=0; remoteTempResidual=0; childProcessResidual=0; tunnelResidual=0 }
$before = [ordered]@{ app='id|running|0|{"network":"original"}'; nginx='nginx|running|0|{}' }
$after = [ordered]@{ app=$before.app; nginx=$before.nginx }
$parameters = @{ RunId=('a'*32); Identity=@{repositorySha=('b'*40);aggregate=('c'*64)}; TestsCompleted=$true; Cleanup=$cleanup; ProtectedBefore=$before; ProtectedAfter=$after; CleanupFailures=@(); TunnelRestarts=0; FailureSummary="" }
$good = New-P44FinalReceipt @parameters
$cleanup.networkResidual = 1
$badCleanup = New-P44FinalReceipt @parameters
$cleanup.networkResidual = 0
$after.app = 'id|running|0|{"network":"changed"}'
$badNetwork = New-P44FinalReceipt @parameters
$after.app = $before.app
$script:fileExecutionRecords[0].attempts = 2
$retried = New-P44FinalReceipt @parameters
[ordered]@{ good=$good.status; goodExit=$good.exitCode; cleanup=$badCleanup.status; cleanupExit=$badCleanup.exitCode; network=$badNetwork.status; retried=$retried.status } | ConvertTo-Json
`)
    expect(results).toEqual({ good: "COMPLETE", goodExit: 0, cleanup: "FAILED", cleanupExit: 1, network: "FAILED", retried: "FAILED" })
  })

  it("publishes receipt contents atomically and refuses an existing receipt", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "p44-receipt-atomic-"))
    const receiptPath = path.join(tempDir, "99-final-receipt.json")
    try {
      const result = runRunnerFunctions(["Write-P44AtomicText"], `
$destination = '${receiptPath.replace(/'/g, "''")}'
Write-P44AtomicText $destination '{"status":"FAILED"}'
$rejected = $false
try { Write-P44AtomicText $destination '{"status":"COMPLETE"}' } catch { $rejected = $true }
[ordered]@{ rejected=$rejected; content=(Get-Content -LiteralPath $destination -Raw) } | ConvertTo-Json
`)
      expect(result).toEqual({ rejected: true, content: '{"status":"FAILED"}' })
      expect(fs.readdirSync(tempDir)).toEqual(["99-final-receipt.json"])
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it("terminates the live test tree through the host .NET API without taskkill", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "p44-process-tree-"))
    const marker = path.join(tempDir, "child.pid")
    try {
      const result = runRunnerFunctions(["Stop-ExactProcessTree"], `
$script:homelabHostExecution = $true
function taskkill.exe { throw "Windows-only fallback invoked" }
$marker = '${marker.replace(/'/g, "''")}'
$pwshPath = (Get-Command pwsh).Source
$parentCode = @'
$info = [Diagnostics.ProcessStartInfo]::new()
$info.FileName = '__PWSH__'
$info.UseShellExecute = $false
$info.CreateNoWindow = $true
foreach ($arg in @('-NoProfile', '-NonInteractive', '-Command', 'Start-Sleep -Seconds 60')) { $info.ArgumentList.Add($arg) }
$worker = [Diagnostics.Process]::Start($info)
[IO.File]::WriteAllText('__MARKER__', [string]$worker.Id)
Start-Sleep -Seconds 60
'@
$parentCode = $parentCode.Replace('__PWSH__', $pwshPath.Replace("'", "''")).Replace('__MARKER__', $marker.Replace("'", "''"))
$info = [Diagnostics.ProcessStartInfo]::new()
$info.FileName = $pwshPath
$info.UseShellExecute = $false
$info.CreateNoWindow = $true
foreach ($arg in @('-NoProfile', '-NonInteractive', '-EncodedCommand', [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($parentCode)))) { $info.ArgumentList.Add($arg) }
$parentProcess = [Diagnostics.Process]::Start($info)
$workerProcess = $null
try {
  $deadline = [DateTime]::UtcNow.AddSeconds(5)
  while (-not (Test-Path -LiteralPath $marker) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
  $workerProcess = [Diagnostics.Process]::GetProcessById([int](Get-Content -LiteralPath $marker -Raw))
  $terminated = Stop-ExactProcessTree $parentProcess 5000
  [void]$workerProcess.WaitForExit(5000)
  [ordered]@{ terminated=$terminated; parentExited=$parentProcess.HasExited; workerExited=$workerProcess.HasExited } | ConvertTo-Json
} finally {
  foreach ($owned in @($parentProcess, $workerProcess)) {
    if ($null -ne $owned) { if (-not $owned.HasExited) { $owned.Kill($true); [void]$owned.WaitForExit(5000) }; $owned.Dispose() }
  }
}
`)
      expect(result).toEqual({ terminated: true, parentExited: true, workerExited: true })
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  }, 30_000)

  it("claims and cleans only fresh owned resources while preserving a colliding nonce", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "p44-resource-claim-"))
    const claimDir = path.join(tempDir, "claim").replace(/\\/g, "/")
    const collisionDir = path.join(tempDir, "collision").replace(/\\/g, "/")
    try {
      const commands = runRunnerFunctions([], `
$containerName = $volumeName = $networkName = "jnbk-t2b2-mongo-test"
$remoteTempDir = '${claimDir.replace(/'/g, "''")}'
$ownershipMarker = "$remoteTempDir/run-owner"
$ownershipToken = "A" * 32
$assignment = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.AssignmentStatementAst] -and $node.Left.Extent.Text -eq '$claimCommand' }, $true)
$first = Invoke-Expression $assignment.Right.Extent.Text
$ownershipToken = "B" * 32
$duplicate = Invoke-Expression $assignment.Right.Extent.Text
$remoteKeyFile = "$remoteTempDir/keyfile"
$remotePasswordFile = "$remoteTempDir/root-password"
$remotePingFile = "$remoteTempDir/ping.js"
$remoteInitiateFile = "$remoteTempDir/initiate.js"
$remotePrimaryFile = "$remoteTempDir/primary.js"
$cleanupAssignment = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.AssignmentStatementAst] -and $node.Left.Extent.Text -eq '$cleanupCommand' }, $true)
$cleanupDuplicate = Invoke-Expression $cleanupAssignment.Right.Extent.Text
$ownershipToken = "A" * 32
$cleanupOwned = Invoke-Expression $cleanupAssignment.Right.Extent.Text
$remoteTempDir = '${collisionDir.replace(/'/g, "''")}'
$ownershipMarker = "$remoteTempDir/run-owner"
$collision = Invoke-Expression $assignment.Right.Extent.Text
[ordered]@{first=$first; duplicate=$duplicate; collision=$collision; cleanupOwned=$cleanupOwned; cleanupDuplicate=$cleanupDuplicate} | ConvertTo-Json
`) as Record<string, string>
      // The real shell executes the actual generated claim. Every Docker call
      // terminates in this in-process stub; only the isolated temp paths exist.
      const fakeDocker = `
sudo() {
  if [ "$1" = -n ]; then shift; fi
  if [ "$1" = docker ]; then
    shift
    case "$1" in
      version) printf '7.0.16\\n' ;;
      container|volume|network) [ "$2" = ls ] || return 98; if [ "\${P44_FAKE_COLLISION:-0}" = 1 ]; then printf 'occupied\\n'; fi ;;
      *) return 99 ;;
    esac
  elif [ "$1" = mkdir ]; then
    # NTFS cannot model the Linux mode; retain the real atomic mkdir operation.
    shift; [ "$1" = -m ] && [ "$2" = 700 ] || return 96
    shift 2; command mkdir "$@"
  elif [ "$1" = chmod ]; then
    [ "$2" = 400 ] || return 96
  else command "$@"; fi
}
`
      const gitBash = path.join(process.env.ProgramFiles ?? "C:/Program Files", "Git/bin/bash.exe")
      const bash = process.platform === "win32" && fs.existsSync(gitBash) ? gitBash : "bash"
      const invoke = (command: string, collision = false) => spawnSync(bash, ["-c", fakeDocker + command], {
        cwd: tempDir, encoding: "utf8", timeout: 15_000,
        env: { ...process.env, BASH_ENV: "", ENV: "", P44_FAKE_COLLISION: collision ? "1" : "0" },
      })
      const firstClaim = invoke(commands.first!)
      expect(firstClaim.status, firstClaim.stderr).toBe(0)
      expect(fs.readFileSync(path.join(claimDir, "run-owner"), "utf8").trim()).toBe("A".repeat(32))
      expect(invoke(commands.duplicate!).status).toBe(61)
      expect(fs.readFileSync(path.join(claimDir, "run-owner"), "utf8").trim()).toBe("A".repeat(32))
      expect(invoke(commands.first!).status).toBe(0)
      expect(invoke(commands.cleanupDuplicate!).status).toBe(31)
      expect(fs.readFileSync(path.join(claimDir, "run-owner"), "utf8").trim()).toBe("A".repeat(32))
      expect(invoke(commands.cleanupOwned!).status).toBe(0)
      expect(fs.existsSync(claimDir)).toBe(false)
      expect(invoke(commands.cleanupOwned!).status).toBe(0)
      expect(invoke(commands.collision!, true).status).toBe(63)
      expect(fs.existsSync(collisionDir)).toBe(false)
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  }, 30_000)
})
