#!/usr/bin/env node
/**
 * VNX1-B2B — Compose final semantic vocabulary and 700-source migration
 * from sealed B2A authorities without mutating accepted overlay bytes.
 */
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const runner = join(ROOT, "scripts/taxonomy/compose-vnx1-b2b-service-vocabulary-runner.ts")
const command = process.platform === "win32" ? "npx.cmd" : "npx"
const result = spawnSync(command, ["tsx", runner], {
  cwd: ROOT,
  stdio: "inherit",
  shell: process.platform === "win32",
})

process.exit(result.status ?? 1)
