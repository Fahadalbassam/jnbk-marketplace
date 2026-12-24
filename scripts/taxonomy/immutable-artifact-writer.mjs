/**
 * Shared immutable release artifact writer for taxonomy generators.
 */
import { createHash } from "node:crypto"
import {
  existsSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"

export function sha256Bytes(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

export function serializeJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`
}

function writeImmutableBytes(path, bytes, options = {}) {
  const sha256 = sha256Bytes(bytes)

  if (existsSync(path)) {
    const existing = readFileSync(path)
    if (existing.equals(bytes)) {
      return { path, sha256, bytes: bytes.length, wrote: false }
    }
    const releaseHint = options.releaseId
      ? ` for release ID ${options.releaseId}`
      : ""
    throw new Error(
      `Immutable artifact bytes differ at ${path}${releaseHint}. Create a new release ID instead of overwriting.`
    )
  }

  writeFileSync(path, bytes)
  return { path, sha256, bytes: bytes.length, wrote: true }
}

export function writeImmutableJson(path, value, options = {}) {
  const json = serializeJson(value)
  return writeImmutableBytes(path, Buffer.from(json, "utf8"), options)
}

export function writeImmutableText(path, text, options = {}) {
  const normalized = text.endsWith("\n") ? text : `${text}\n`
  return writeImmutableBytes(path, Buffer.from(normalized, "utf8"), options)
}

export function copyImmutableFile(sourcePath, destinationPath, options = {}) {
  const bytes = readFileSync(sourcePath)
  return writeImmutableBytes(destinationPath, bytes, options)
}

function manifestEntries(value) {
  return value.releases ?? value.bundles ?? []
}

function assertCompleteVerifiedHashes(manifestValue, verifiedArtifactHashes) {
  const entries = manifestEntries(manifestValue)
  for (const entry of entries) {
    const verified = verifiedArtifactHashes[entry.id]
    if (!verified) {
      throw new Error(
        `Manifest write blocked: missing verified hash for ${entry.id}`
      )
    }
    if (verified !== entry.sha256) {
      throw new Error(
        `Manifest write blocked: artifact hash mismatch for ${entry.id}`
      )
    }
  }
}

function assertExistingEntriesImmutable(existingEntries, nextEntries) {
  for (let index = 0; index < existingEntries.length; index += 1) {
    const existing = existingEntries[index]
    const next = nextEntries[index]
    if (!next || next.id !== existing.id) {
      throw new Error(
        `Manifest write blocked: existing entry order changed at ${existing.id}`
      )
    }
    for (const field of ["version", "status", "artifactPath", "sha256"]) {
      if (next[field] !== existing[field]) {
        throw new Error(
          `Manifest write blocked: existing entry ${field} changed for ${existing.id}`
        )
      }
    }
  }
}

function assertNoReviewRollback(existingValue, nextValue, selectionKey) {
  const existingId = existingValue?.[selectionKey]
  const nextId = nextValue?.[selectionKey]
  if (!existingId || !nextId || existingId === nextId) {
    return
  }

  const existingEntries = manifestEntries(existingValue)
  const nextEntries = manifestEntries(nextValue)
  const existingIndex = existingEntries.findIndex((entry) => entry.id === existingId)
  const nextIndex = nextEntries.findIndex((entry) => entry.id === nextId)

  if (nextIndex < 0) {
    throw new Error(
      `Manifest write blocked: ${selectionKey} points to unlisted entry ${nextId}`
    )
  }

  if (existingIndex >= 0 && nextIndex < existingIndex) {
    throw new Error(
      `Manifest write blocked: ${selectionKey} rollback from ${existingId} to ${nextId}`
    )
  }
}

function assertNoRemovedEntries(existingValue, nextValue) {
  const existingEntries = manifestEntries(existingValue)
  const nextIds = new Set(manifestEntries(nextValue).map((entry) => entry.id))
  for (const entry of existingEntries) {
    if (!nextIds.has(entry.id)) {
      throw new Error(
        `Manifest write blocked: later manifest entry removed (${entry.id})`
      )
    }
  }
}

function validateCompletedManifest(nextValue) {
  if (!nextValue || typeof nextValue !== "object") {
    throw new Error("Manifest write blocked: completed manifest is invalid")
  }
  const entries = manifestEntries(nextValue)
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("Manifest write blocked: completed manifest has no entries")
  }
}

export function writeManifestJsonAtomic(
  path,
  value,
  verifiedArtifactHashes = {},
  options = {}
) {
  const json = serializeJson(value)
  const nextValue = JSON.parse(json)
  assertCompleteVerifiedHashes(nextValue, verifiedArtifactHashes)
  validateCompletedManifest(nextValue)

  if (existsSync(path) && !options.allowReviewRollback) {
    const existingValue = JSON.parse(readFileSync(path, "utf8"))
    const existingEntries = manifestEntries(existingValue)
    const nextEntries = manifestEntries(nextValue)
    assertExistingEntriesImmutable(existingEntries, nextEntries)
    assertNoReviewRollback(
      existingValue,
      nextValue,
      options.selectionKey ?? "currentReviewReleaseId"
    )
    assertNoReviewRollback(existingValue, nextValue, "currentReviewBundleId")
    assertNoRemovedEntries(existingValue, nextValue)
  }

  const tempPath = `${path}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tempPath, json, "utf8")
  try {
    if (options.simulateRenameFailure) {
      throw new Error("Simulated manifest rename failure")
    }
    renameSync(tempPath, path)
  } catch (error) {
    try {
      unlinkSync(tempPath)
    } catch {
      // ignore cleanup failure
    }
    throw error
  }

  return { path, sha256: sha256Bytes(json), bytes: json.length, wrote: true }
}

/** @deprecated Use writeManifestJsonAtomic */
export function writeManifestJson(path, value, verifiedArtifactHashes = {}) {
  return writeManifestJsonAtomic(path, value, verifiedArtifactHashes)
}

export function verifyOnlyManifest(path) {
  if (!existsSync(path)) {
    throw new Error(`Manifest verify-only target is missing: ${path}`)
  }
  return JSON.parse(readFileSync(path, "utf8"))
}

export function isLaterReviewFoundationPresent(servicesDir) {
  const bundleManifestPath = join(
    servicesDir,
    "service-release-bundle.release-manifest.json"
  )
  if (!existsSync(bundleManifestPath)) {
    return false
  }
  const manifest = verifyOnlyManifest(bundleManifestPath)
  return Boolean(
    manifest.currentReviewBundleId &&
      Array.isArray(manifest.bundles) &&
      manifest.bundles.length > 0
  )
}

export function refuseHistoricalManifestMutation(servicesDir, generatorName) {
  if (!isLaterReviewFoundationPresent(servicesDir)) {
    return false
  }
  console.log(
    JSON.stringify({
      mode: "verify-only",
      generator: generatorName,
      reason: "release bundle manifest foundation present",
    })
  )
  return true
}
