import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"

import { describe, expect, it } from "vitest"

import {
  loadLocalEnvForScripts,
  resetLocalEnvLoaderForTests,
} from "@/scripts/load-local-env"

const EXPECTED_BCRYPT_FIXTURE = `$2y$10$${"a".repeat(53)}`
const BCRYPT_SHAPE = /^\$2y\$10\$[A-Za-z0-9./]{53}$/
// Resolve like a repository module, while keeping dotenv input in the owned
// temporary project. An inline node -e probe otherwise resolves from its CWD.
const nextEnvModule = createRequire(import.meta.url).resolve("@next/env")

type ProbeResult = Readonly<{
  structural: boolean
  length: number
}>

function childEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "development",
  }
  delete environment.AUTHENTICA_API_KEY
  delete environment.__NEXT_PROCESSED_ENV
  return environment
}

function runProbe(projectDir: string, script: string): ProbeResult {
  return JSON.parse(
    execFileSync(process.execPath, ["-e", script], {
      cwd: projectDir,
      env: childEnvironment(),
      encoding: "utf8",
    })
  ) as ProbeResult
}

function restoreEnvironment(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key]
  } else {
    process.env[key] = value
  }
}

describe("operator environment loading", () => {
  it("matches the application loader for escaped-dollar bcrypt values", () => {
    const projectDir = mkdtempSync(path.join(os.tmpdir(), "jnbk-env-parity-"))
    try {
      writeFileSync(
        path.join(projectDir, ".env"),
        `AUTHENTICA_API_KEY=\\$2y\\$10\\$${"a".repeat(53)}\n`
      )

      const application = runProbe(
        projectDir,
        `const { loadEnvConfig } = require(${JSON.stringify(nextEnvModule)})
loadEnvConfig(process.cwd(), true)
const value = process.env.AUTHENTICA_API_KEY ?? ""
const expected = "$2y$10$" + "a".repeat(53)
process.stdout.write(JSON.stringify({
  structural: value === expected && /^\\$2y\\$10\\$[A-Za-z0-9./]{53}$/.test(value),
  length: value.length,
}))`
      )
      const operator = runProbe(
        projectDir,
        `require(${JSON.stringify(path.resolve("scripts/prepare-script-env.cjs"))})
const value = process.env.AUTHENTICA_API_KEY ?? ""
const expected = "$2y$10$" + "a".repeat(53)
process.stdout.write(JSON.stringify({
  structural: value === expected && /^\\$2y\\$10\\$[A-Za-z0-9./]{53}$/.test(value),
  length: value.length,
}))`
      )

      expect(application).toEqual({ structural: true, length: 60 })
      expect(operator).toEqual(application)
    } finally {
      rmSync(projectDir, { recursive: true, force: true })
    }
  })

  it("uses @next/env in the TypeScript script-loader helper", () => {
    const projectDir = mkdtempSync(path.join(os.tmpdir(), "jnbk-env-helper-"))
    const previous = new Map<string, string | undefined>([
      ["NODE_ENV", process.env.NODE_ENV],
      ["APP_ENV", process.env.APP_ENV],
      ["AUTHENTICA_API_KEY", process.env.AUTHENTICA_API_KEY],
    ])
    try {
      writeFileSync(
        path.join(projectDir, ".env"),
        `APP_ENV=test\nAUTHENTICA_API_KEY=\\$2y\\$10\\$${"a".repeat(53)}\n`
      )
      delete process.env.APP_ENV
      delete process.env.AUTHENTICA_API_KEY
      const environment = process.env as Record<string, string | undefined>
      environment.NODE_ENV = "test"
      resetLocalEnvLoaderForTests()

      loadLocalEnvForScripts(projectDir)

      expect(process.env.AUTHENTICA_API_KEY).toBe(EXPECTED_BCRYPT_FIXTURE)
      expect(BCRYPT_SHAPE.test(process.env.AUTHENTICA_API_KEY ?? "")).toBe(true)
      expect(process.env.APP_ENV).toBe("test")
    } finally {
      for (const [key, value] of previous) {
        restoreEnvironment(key, value)
      }
      resetLocalEnvLoaderForTests()
      rmSync(projectDir, { recursive: true, force: true })
    }
  })
})
