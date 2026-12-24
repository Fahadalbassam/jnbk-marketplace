#!/usr/bin/env node
/** Full, immutable input authority for the isolated P4.4 archive. */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const scriptPath = fileURLToPath(import.meta.url)
const repoRoot = path.resolve(path.dirname(scriptPath), "../..")
const MANIFEST_NAME = "p4-4-input-manifest.json"
const AUTHORITIES = ["DEVELOPMENT_CANDIDATE", "COMMITTED"]
export const CANDIDATE_PATHS = Object.freeze([
  "tests/integration/bootstrap-p4-4-homelab-host.sh",
  "tests/integration/launch-p4-4-homelab-detached.ps1",
  "tests/integration/p4-4-input-manifest.mjs",
  "tests/integration/p4-4-start-homelab-proof.sh",
])
const ENV_EXAMPLES = new Set([
  ".env.example", ".env.production.example", ".env.test.example",
])
const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex")
const fail = (code, file = "") => { throw new Error(`${code}${file ? `: ${file}` : ""}`) }

export function validateRelativePath(value) {
  if (typeof value !== "string" || !value || /[\\:\x00-\x1f\x7f]/.test(value) ||
      value.startsWith("/") || value.split("/").some((part) => !part || part === "." || part === "..")) {
    fail("P4_4_UNSAFE_INPUT_PATH")
  }
  const basename = path.posix.basename(value)
  if ((basename === ".env" || basename.startsWith(".env.")) && !ENV_EXAMPLES.has(value)) {
    fail("P4_4_ENV_INPUT_FORBIDDEN", value)
  }
  if (basename === ".npmrc" || value.split("/").some((part) => part === ".git" || part === "node_modules")) {
    fail("P4_4_AMBIENT_INPUT_FORBIDDEN", value)
  }
  return value
}

function regularFile(root, relativePath) {
  validateRelativePath(relativePath)
  let current = root
  const segments = relativePath.split("/")
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index])
    const stat = fs.lstatSync(current)
    if (stat.isSymbolicLink() || (index === segments.length - 1 ? !stat.isFile() : !stat.isDirectory())) {
      fail("P4_4_INPUT_LINK_OR_SPECIAL_FILE", relativePath)
    }
  }
  return current
}

function aggregate(manifest) {
  return hash(JSON.stringify({
    schemaVersion: manifest.schemaVersion,
    manifestType: manifest.manifestType,
    repositoryRoot: manifest.repositoryRoot,
    repositorySha: manifest.repositorySha,
    repositoryBranch: manifest.repositoryBranch,
    authority: manifest.authority,
    files: manifest.files,
  }))
}

export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest) ||
      Object.keys(manifest).sort().join(",") !==
      "aggregateSha256,authority,files,manifestType,repositoryBranch,repositoryRoot,repositorySha,schemaVersion" ||
      manifest.schemaVersion !== 2 || manifest.manifestType !== "P4_4_PHYSICAL_INPUT" ||
      manifest.repositoryRoot !== "." || typeof manifest.repositorySha !== "string" ||
      !/^[0-9a-f]{40}$/.test(manifest.repositorySha) ||
      manifest.repositoryBranch !== "v2/main" || !AUTHORITIES.includes(manifest.authority) ||
      !Array.isArray(manifest.files) || manifest.files.length === 0 ||
      typeof manifest.aggregateSha256 !== "string" || !/^[0-9a-f]{64}$/.test(manifest.aggregateSha256)) {
    fail("P4_4_INVALID_MANIFEST")
  }
  let previous = null
  const folded = new Set()
  for (const entry of manifest.files) {
    if (!entry || typeof entry !== "object" ||
        Object.keys(entry).sort().join(",") !== "path,sha256,tracked" ||
        typeof entry.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(entry.sha256) || typeof entry.tracked !== "boolean") {
      fail("P4_4_INVALID_MANIFEST_ENTRY")
    }
    validateRelativePath(entry.path)
    if ((previous !== null && compare(previous, entry.path) >= 0) || folded.has(entry.path.toLowerCase())) {
      fail("P4_4_DUPLICATE_OR_UNSORTED_INPUT", entry.path)
    }
    if ((!entry.tracked && !CANDIDATE_PATHS.includes(entry.path)) ||
        (manifest.authority === "COMMITTED" && !entry.tracked)) fail("P4_4_UNCOMMITTED_INPUT", entry.path)
    previous = entry.path
    folded.add(entry.path.toLowerCase())
  }
  for (const required of [...CANDIDATE_PATHS, "package.json", "package-lock.json",
    "tests/integration/vitest.config.ts", "tests/integration/disposable-mongo-target.ts",
    "tests/integration/run-service-gig-mongo.ps1",
    "tests/integration/service-publication-transaction.integration.test.ts",
    "tests/integration/service-publication-transaction-participant.integration.test.ts"]) {
    if (!manifest.files.some((entry) => entry.path === required)) fail("P4_4_REQUIRED_INPUT_MISSING", required)
  }
  if (aggregate(manifest) !== manifest.aggregateSha256) fail("P4_4_MANIFEST_AGGREGATE_MISMATCH")
  return manifest
}

function readCommittedBlobs(root, blobs, consume) {
  const entries = [...blobs.entries()].sort(([left], [right]) => compare(left, right))
  const output = execFileSync("git", ["-C", root, "cat-file", "--batch"], {
    input: entries.map(([, objectId]) => `${objectId}\n`).join(""),
    maxBuffer: 512 * 1024 * 1024,
  })
  let offset = 0
  for (const [relativePath, objectId] of entries) {
    const headerEnd = output.indexOf(10, offset)
    if (headerEnd < 0) fail("P4_4_COMMITTED_BLOB_FRAMING")
    const [actualId, kind, length] = output.subarray(offset, headerEnd).toString("ascii").split(" ")
    const size = Number(length)
    const start = headerEnd + 1
    if (actualId !== objectId || kind !== "blob" || !Number.isSafeInteger(size) || size < 0 ||
        start + size >= output.length || output[start + size] !== 10) fail("P4_4_COMMITTED_BLOB_FRAMING")
    consume(relativePath, output.subarray(start, start + size))
    offset = start + size + 1
  }
  if (offset !== output.length) fail("P4_4_COMMITTED_BLOB_FRAMING")
}

export function buildManifest(root, authority = "DEVELOPMENT_CANDIDATE") {
  if (!AUTHORITIES.includes(authority)) fail("P4_4_INVALID_AUTHORITY")
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  const repositorySha = git("rev-parse", "HEAD").trim()
  const repositoryBranch = git("branch", "--show-current").trim()
  const clean = () => git("status", "--porcelain=v1", "-z", "--untracked-files=no") === ""
  if (authority === "COMMITTED" && !clean()) fail("P4_4_COMMITTED_TREE_DIRTY")
  const indexFlags = git("ls-files", "-v", "-z")
  if (authority === "COMMITTED" && indexFlags.split("\0").filter(Boolean).some((row) => row[0] !== "H")) {
    fail("P4_4_COMMITTED_INDEX_FLAGS")
  }
  const index = git("ls-files", "--stage", "-z")
  const tracked = new Set()
  const blobs = new Map()
  for (const row of index.split("\0").filter(Boolean)) {
    const separator = row.indexOf("\t")
    const [mode, objectId, stage] = row.slice(0, separator).split(" ")
    const relativePath = row.slice(separator + 1)
    if (separator < 0 || !["100644", "100755"].includes(mode) || stage !== "0" ||
        !/^[0-9a-f]{40}$/.test(objectId)) fail("P4_4_UNSAFE_GIT_ENTRY", relativePath)
    validateRelativePath(relativePath)
    tracked.add(relativePath)
    blobs.set(relativePath, objectId)
  }
  for (const candidate of CANDIDATE_PATHS) {
    if (authority === "COMMITTED" && !tracked.has(candidate)) fail("P4_4_RUNTIME_INPUT_UNTRACKED", candidate)
  }
  const committedHashes = authority === "COMMITTED" ? new Map() : null
  if (committedHashes) readCommittedBlobs(root, blobs, (relativePath, bytes) => committedHashes.set(relativePath, hash(bytes)))
  const manifest = {
    schemaVersion: 2,
    manifestType: "P4_4_PHYSICAL_INPUT",
    repositoryRoot: ".",
    repositorySha,
    repositoryBranch,
    authority,
    files: [...new Set([...tracked, ...CANDIDATE_PATHS])].sort(compare).map((relativePath) => {
      const file = regularFile(root, relativePath)
      return {
        path: relativePath,
        sha256: committedHashes ? committedHashes.get(relativePath) : hash(fs.readFileSync(file)),
        tracked: tracked.has(relativePath),
      }
    }),
  }
  manifest.aggregateSha256 = aggregate(manifest)
  if (git("rev-parse", "HEAD").trim() !== repositorySha || git("ls-files", "--stage", "-z") !== index ||
      (authority === "COMMITTED" && (!clean() || git("ls-files", "-v", "-z") !== indexFlags))) fail("P4_4_INPUT_CHANGED_DURING_MANIFEST")
  return validateManifest(manifest)
}

export function verifyManifest(root, expected, expectedAuthority = {}) {
  validateManifest(expected)
  if ((expectedAuthority.sha && expected.repositorySha !== expectedAuthority.sha) ||
      (expectedAuthority.aggregate && expected.aggregateSha256 !== expectedAuthority.aggregate) ||
      (expectedAuthority.authority && expected.authority !== expectedAuthority.authority)) fail("P4_4_MANIFEST_AUTHORITY_MISMATCH")
  const actualPaths = []
  const visit = (directory, prefix = "") => {
    for (const name of fs.readdirSync(directory)) {
      const relativePath = prefix ? `${prefix}/${name}` : name
      const stat = fs.lstatSync(path.join(directory, name))
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) fail("P4_4_INPUT_LINK_OR_SPECIAL_FILE", relativePath)
      if (stat.isDirectory()) visit(path.join(directory, name), relativePath)
      else if (relativePath !== MANIFEST_NAME) actualPaths.push(validateRelativePath(relativePath))
    }
  }
  visit(root)
  actualPaths.sort(compare)
  if (JSON.stringify(actualPaths) !== JSON.stringify(expected.files.map((entry) => entry.path))) fail("P4_4_INPUT_INVENTORY_MISMATCH")
  for (const entry of expected.files) {
    if (hash(fs.readFileSync(regularFile(root, entry.path))) !== entry.sha256) fail("P4_4_INPUT_HASH_MISMATCH", entry.path)
  }
  return { ok: true, repositorySha: expected.repositorySha, authority: expected.authority, aggregateSha256: expected.aggregateSha256, fileCount: expected.files.length }
}

export function materializeCommittedInputs(root, destination, expectedSha, expectedAggregate) {
  if (typeof expectedSha !== "string" || !/^[0-9a-f]{40}$/.test(expectedSha) ||
      typeof expectedAggregate !== "string" || !/^[0-9a-f]{64}$/.test(expectedAggregate)) fail("P4_4_MATERIALIZE_AUTHORITY_REQUIRED")
  const proof = path.resolve(destination)
  const stage = path.dirname(proof)
  const match = /^jnbk-p44-stage-([0-9a-f]{32})$/.exec(path.basename(stage))
  if (!path.isAbsolute(destination) || path.basename(proof) !== "proof" || !match ||
      path.dirname(stage) !== path.resolve(os.tmpdir()) ||
      proof === path.resolve(root) || path.resolve(root).startsWith(`${proof}${path.sep}`) ||
      proof.startsWith(`${path.resolve(root)}${path.sep}`)) fail("P4_4_UNSAFE_MATERIALIZE_DESTINATION")
  for (const directory of [stage, proof]) {
    const info = fs.lstatSync(directory)
    if (!info.isDirectory() || info.isSymbolicLink() ||
        (typeof process.getuid === "function" && info.uid !== process.getuid())) fail("P4_4_MATERIALIZE_DIRECTORY_LINK")
  }
  const owner = fs.readFileSync(regularFile(stage, "owner"), "utf8")
  if (owner !== `${match[1]} ${expectedSha} ${expectedAggregate}\n`) fail("P4_4_MATERIALIZE_OWNER_MISMATCH")
  const inspect = (directory) => {
    for (const name of fs.readdirSync(directory)) {
      const file = path.join(directory, name)
      const info = fs.lstatSync(file)
      if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile())) fail("P4_4_MATERIALIZE_INPUT_LINK")
      if (info.isDirectory()) inspect(file)
    }
  }
  inspect(proof)
  const manifest = buildManifest(root, "COMMITTED")
  if (manifest.repositorySha !== expectedSha || manifest.aggregateSha256 !== expectedAggregate) fail("P4_4_MANIFEST_AUTHORITY_MISMATCH")
  const tree = execFileSync("git", ["-C", root, "ls-tree", "--full-tree", "-r", "-z", expectedSha], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  const blobs = new Map()
  for (const row of tree.split("\0").filter(Boolean)) {
    const separator = row.indexOf("\t")
    const [mode, kind, objectId] = row.slice(0, separator).split(" ")
    const relativePath = row.slice(separator + 1)
    if (separator < 0 || !["100644", "100755"].includes(mode) || kind !== "blob" ||
        !/^[0-9a-f]{40}$/.test(objectId)) fail("P4_4_UNSAFE_GIT_ENTRY", relativePath)
    validateRelativePath(relativePath)
    blobs.set(relativePath, objectId)
  }
  if (JSON.stringify([...blobs.keys()].sort(compare)) !== JSON.stringify(manifest.files.map((entry) => entry.path))) fail("P4_4_COMMITTED_TREE_INVENTORY_MISMATCH")
  readCommittedBlobs(root, blobs, (relativePath, bytes) => {
    const expected = manifest.files.find((entry) => entry.path === relativePath)
    if (!expected || expected.sha256 !== hash(bytes)) fail("P4_4_COMMITTED_BLOB_HASH_MISMATCH", relativePath)
    const target = path.join(proof, relativePath)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    const descriptor = fs.openSync(target, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW ?? 0), 0o600)
    try { fs.writeFileSync(descriptor, bytes) } finally { fs.closeSync(descriptor) }
  })
  return verifyManifest(proof, manifest, { sha: expectedSha, aggregate: expectedAggregate, authority: "COMMITTED" })
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  try {
    const options = {}
    const names = new Set(["--verify", "--authority", "--expected-sha", "--expected-aggregate", "--expected-authority", "--materialize-committed"])
    const args = process.argv.slice(2)
    for (let index = 0; index < args.length; index += 2) {
      const flag = args[index]
      if (!names.has(flag) || !args[index + 1] || options[flag]) fail("P4_4_INVALID_MANIFEST_ARGUMENTS")
      options[flag] = args[index + 1]
    }
    if (options["--materialize-committed"]) {
      if (options["--verify"] || options["--authority"] || options["--expected-authority"]) fail("P4_4_INVALID_MATERIALIZE_ARGUMENTS")
      console.log(JSON.stringify(materializeCommittedInputs(repoRoot, options["--materialize-committed"], options["--expected-sha"], options["--expected-aggregate"])))
    } else if (options["--verify"]) {
      if (options["--verify"] !== MANIFEST_NAME || options["--authority"]) fail("P4_4_INVALID_VERIFY_ARGUMENTS")
      const expected = JSON.parse(fs.readFileSync(regularFile(repoRoot, MANIFEST_NAME), "utf8").replace(/^\uFEFF/, ""))
      console.log(JSON.stringify(verifyManifest(repoRoot, expected, {
        sha: options["--expected-sha"], aggregate: options["--expected-aggregate"], authority: options["--expected-authority"],
      })))
    } else {
      if (options["--expected-sha"] || options["--expected-aggregate"] || options["--expected-authority"]) fail("P4_4_INVALID_BUILD_ARGUMENTS")
      process.stdout.write(`${JSON.stringify(buildManifest(repoRoot, options["--authority"]), null, 2)}\n`)
    }
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : "P4_4_MANIFEST_FAILED" }))
    process.exitCode = 1
  }
}
