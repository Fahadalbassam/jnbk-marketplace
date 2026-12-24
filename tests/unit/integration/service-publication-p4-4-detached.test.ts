// @vitest-environment node
import crypto from "node:crypto"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  buildManifest,
  CANDIDATE_PATHS,
  materializeCommittedInputs,
  validateManifest,
  validateRelativePath,
  verifyManifest,
} from "../../integration/p4-4-input-manifest.mjs"

const roots: string[] = []
type ManifestEntry = { path: string; sha256: string; tracked: boolean }
const temporaryParent = path.resolve(os.tmpdir())
const requiredPaths = [
  ...CANDIDATE_PATHS,
  "package.json",
  "package-lock.json",
  "tests/integration/vitest.config.ts",
  "tests/integration/disposable-mongo-target.ts",
  "tests/integration/run-service-gig-mongo.ps1",
  "tests/integration/service-publication-transaction.integration.test.ts",
  "tests/integration/service-publication-transaction-participant.integration.test.ts",
  "lib/publication-dependency.ts",
]

function temporaryDirectory() {
  const root = fs.mkdtempSync(path.join(temporaryParent, "jnbk-p44-manifest-"))
  roots.push(root)
  return root
}

function committedStage(manifest: ReturnType<typeof buildManifest>) {
  const runId = crypto.randomBytes(16).toString("hex")
  const stage = path.join(temporaryParent, `jnbk-p44-stage-${runId}`)
  fs.mkdirSync(stage)
  roots.push(stage)
  fs.mkdirSync(path.join(stage, "proof"))
  write(stage, "owner", `${runId} ${manifest.repositorySha} ${manifest.aggregateSha256}\n`)
  return stage
}

function write(root: string, relativePath: string, content: string) {
  const file = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function fixture(untrackedRuntime = false, crlfCheckout = false) {
  const root = temporaryDirectory()
  for (const file of requiredPaths) write(root, file, `fixture ${file}\n`)
  if (crlfCheckout) write(root, ".gitattributes", "lib/publication-dependency.ts text eol=crlf\n")
  execFileSync("git", ["init", "--quiet", "--initial-branch=v2/main", root])
  const tracked = requiredPaths.filter(
    (file) => !untrackedRuntime || !CANDIDATE_PATHS.includes(file)
  )
  if (crlfCheckout) tracked.push(".gitattributes")
  execFileSync("git", ["-C", root, "-c", "core.autocrlf=false", "add", "--", ...tracked])
  execFileSync("git", [
    "-C", root, "-c", "user.name=P4.4 fixture", "-c", "user.email=p44-fixture@example.invalid",
    "-c", "commit.gpgsign=false", "-c", "core.hooksPath=.git/hooks",
    "commit", "--quiet", "-m", "Isolated manifest fixture",
  ])
  return root
}

function transported(root: string, manifest: ReturnType<typeof buildManifest>) {
  const destination = temporaryDirectory()
  for (const file of manifest.files) {
    write(destination, file.path, fs.readFileSync(path.join(root, file.path), "utf8"))
  }
  write(destination, "p4-4-input-manifest.json", JSON.stringify(manifest))
  return destination
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    const resolved = path.resolve(root)
    if (path.dirname(resolved) !== temporaryParent ||
        (!path.basename(resolved).startsWith("jnbk-p44-manifest-") && !/^jnbk-p44-stage-[0-9a-f]{32}$/.test(path.basename(resolved)))) {
      throw new Error("Refusing cleanup outside owned manifest fixture")
    }
    fs.rmSync(resolved, { recursive: true, force: true })
  }
})

describe("P4.4 complete detached input authority", () => {
  it("binds production dependencies and the lockfile while excluding untracked owner files", () => {
    const root = fixture(true)
    write(root, "tmp/owner-note.txt", "unrelated owner work")
    const manifest = buildManifest(root)
    expect(manifest.files.map((entry: ManifestEntry) => entry.path)).toEqual([...requiredPaths].sort())
    expect(manifest.files.find((entry: ManifestEntry) => entry.path === "lib/publication-dependency.ts")?.tracked).toBe(true)
    expect(manifest.files.find((entry: ManifestEntry) => entry.path === CANDIDATE_PATHS[0])?.tracked).toBe(false)
    expect(verifyManifest(transported(root, manifest), manifest)).toMatchObject({ ok: true })
    expect(() => buildManifest(root, "COMMITTED")).toThrow("P4_4_RUNTIME_INPUT_UNTRACKED")
  })

  it("allows candidate overlay bytes but refuses to label a dirty tracked tree committed", () => {
    const root = fixture()
    const committed = buildManifest(root, "COMMITTED")
    write(root, "tests/integration/run-service-gig-mongo.ps1", "reviewed repair\n")
    const development = buildManifest(root)
    expect(development.aggregateSha256).not.toBe(committed.aggregateSha256)
    expect(verifyManifest(transported(root, development), development)).toMatchObject({ ok: true })
    expect(() => buildManifest(root, "COMMITTED")).toThrow("P4_4_COMMITTED_TREE_DIRTY")
  })

  it("rejects a changed application dependency after transport", () => {
    const root = fixture()
    const manifest = buildManifest(root)
    const proof = transported(root, manifest)
    write(proof, "lib/publication-dependency.ts", "different production behavior\n")
    expect(() => verifyManifest(proof, manifest)).toThrow("P4_4_INPUT_HASH_MISMATCH")
  })

  it("binds committed Git bytes when a clean Windows checkout has CRLF conversion", () => {
    const root = fixture(false, true)
    const dependency = "lib/publication-dependency.ts"
    const originalBytes = fs.readFileSync(path.join(root, dependency))
    execFileSync("git", ["-C", root, "config", "core.autocrlf", "true"])
    write(root, dependency, originalBytes.toString("utf8").replace(/\n/g, "\r\n"))
    // Refresh the index stat cache; normalization must preserve the committed blob.
    execFileSync("git", ["-C", root, "add", "--", dependency])
    execFileSync("git", ["-C", root, "diff", "--cached", "--quiet", "--", dependency])
    const status = execFileSync("git", ["-C", root, "status", "--porcelain=v1", "--untracked-files=no"], { encoding: "utf8" })
    expect(status).toBe("")
    const manifest = buildManifest(root, "COMMITTED")
    expect(manifest.files.find((entry: ManifestEntry) => entry.path === dependency)?.sha256).toBe(
      crypto.createHash("sha256").update(originalBytes).digest("hex")
    )
    expect(() => verifyManifest(transported(root, manifest), manifest)).toThrow("P4_4_INPUT_HASH_MISMATCH")
    const stage = committedStage(manifest)
    const proof = path.join(stage, "proof")
    const archive = path.join(temporaryDirectory(), "committed.tar")
    execFileSync("git", ["-C", root, "archive", "--format=tar", "-o", archive, manifest.repositorySha])
    // Read from stdin: GNU tar, which Git Bash puts first on PATH, treats the
    // drive colon of a Windows path as a remote host name.
    execFileSync("tar", ["-xf", "-"], { cwd: proof, input: fs.readFileSync(archive) })
    expect(materializeCommittedInputs(root, proof, manifest.repositorySha, manifest.aggregateSha256)).toMatchObject({ ok: true })
    write(proof, "p4-4-input-manifest.json", JSON.stringify(manifest))
    expect(verifyManifest(proof, manifest)).toMatchObject({ ok: true, authority: "COMMITTED" })
  })

  it("refuses committed materialization outside an exactly owned staging directory", () => {
    const root = fixture()
    const manifest = buildManifest(root, "COMMITTED")
    expect(() => materializeCommittedInputs(root, root, manifest.repositorySha, manifest.aggregateSha256)).toThrow("P4_4_UNSAFE_MATERIALIZE_DESTINATION")
    const stage = committedStage(manifest)
    write(stage, "owner", "foreign owner\n")
    expect(() => materializeCommittedInputs(root, path.join(stage, "proof"), manifest.repositorySha, manifest.aggregateSha256)).toThrow("P4_4_MATERIALIZE_OWNER_MISMATCH")
  })

  it.each(["--assume-unchanged", "--skip-worktree"])("rejects hidden tracked changes under %s", (flag) => {
    const root = fixture()
    execFileSync("git", ["-C", root, "update-index", flag, "--", "lib/publication-dependency.ts"])
    write(root, "lib/publication-dependency.ts", "hidden change\n")
    expect(() => buildManifest(root, "COMMITTED")).toThrow("P4_4_COMMITTED_INDEX_FLAGS")
  })

  it("rejects unexpected files and a self-consistent manifest that omits an archived file", () => {
    const root = fixture()
    const manifest = buildManifest(root)
    const proof = transported(root, manifest)
    const { aggregateSha256, ...body } = manifest
    void aggregateSha256
    body.files = body.files.filter((entry: ManifestEntry) => entry.path !== "lib/publication-dependency.ts")
    const incomplete = { ...body, aggregateSha256: crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex") }
    expect(() => verifyManifest(proof, incomplete)).toThrow("P4_4_INPUT_INVENTORY_MISMATCH")
    write(proof, "unexpected-executable.mjs", "process.exit(0)\n")
    expect(() => verifyManifest(proof, manifest)).toThrow("P4_4_INPUT_INVENTORY_MISMATCH")
  })

  it("rejects a directory link in transported inputs", () => {
    const root = fixture()
    const manifest = buildManifest(root)
    const proof = transported(root, manifest)
    const original = path.join(proof, "original-lib")
    fs.renameSync(path.join(proof, "lib"), original)
    fs.symlinkSync(original, path.join(proof, "lib"), process.platform === "win32" ? "junction" : "dir")
    expect(() => verifyManifest(proof, manifest)).toThrow("P4_4_INPUT_LINK_OR_SPECIAL_FILE")
  })

  it("rejects a tampered authority header or manifest schema", () => {
    const manifest = buildManifest(fixture())
    expect(() => validateManifest({ ...manifest, schemaVersion: 1 })).toThrow("P4_4_INVALID_MANIFEST")
    expect(() => validateManifest({ ...manifest, repositorySha: "a".repeat(40) })).toThrow("P4_4_MANIFEST_AGGREGATE_MISMATCH")
    expect(() => validateManifest({ ...manifest, files: [] })).toThrow("P4_4_INVALID_MANIFEST")
  })

  it.each(["../package.json", "/tmp/input", "C:/input", "a\\b", "a/../b", ".env.production", "nested/.npmrc"])(
    "rejects unsafe or ambient input %s",
    (input) => expect(() => validateRelativePath(input)).toThrow()
  )
})
