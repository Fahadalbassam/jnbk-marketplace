export type ReleaseManifestEntry = Readonly<{
  id: string
  version: string
  status: string
  artifactPath: string
  sha256: string
}>

export type ReleaseManifest = Readonly<{
  schema: string
  domain: string
  currentReviewReleaseId?: string
  currentPublishedReleaseId?: string
  releases: readonly ReleaseManifestEntry[]
}>

export type ReleaseArtifactBinding = Readonly<{
  id: string
  data: Readonly<{ release: Readonly<{ id: string; version: string; status: string }> }>
}>

const SHA256_RE = /^[a-f0-9]{64}$/
const MANIFEST_TOP_LEVEL_KEYS = new Set([
  "schema",
  "domain",
  "currentReviewReleaseId",
  "currentPublishedReleaseId",
  "releases",
])
const MANIFEST_ENTRY_KEYS = new Set([
  "id",
  "version",
  "status",
  "artifactPath",
  "sha256",
])
const REVIEW_STATUSES = new Set([
  "candidate",
  "candidate-translation-review-required",
  "draft",
])
const PUBLISHED_STATUSES = new Set(["published"])

export class ServiceReleaseManifestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceReleaseManifestError"
  }
}

function rejectUnknownKeys(
  record: Readonly<Record<string, unknown>>,
  allowed: ReadonlySet<string>,
  context: string
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new ServiceReleaseManifestError(`Unknown ${context} key: ${key}`)
    }
  }
}

export function resolveCurrentReviewReleaseId(
  manifest: ReleaseManifest
): string {
  const reviewId = manifest.currentReviewReleaseId ?? ""
  if (!reviewId) {
    throw new ServiceReleaseManifestError(
      "Release manifest is missing currentReviewReleaseId"
    )
  }
  return reviewId
}

export function resolveCurrentPublishedReleaseId(
  manifest: ReleaseManifest
): string | undefined {
  return manifest.currentPublishedReleaseId || undefined
}

function assertNonBlank(value: string, label: string): void {
  if (!value.trim()) {
    throw new ServiceReleaseManifestError(`Release manifest ${label} is blank`)
  }
}

function assertSha256(value: string, releaseId: string): void {
  if (!SHA256_RE.test(value)) {
    throw new ServiceReleaseManifestError(
      `Release manifest SHA-256 must be 64 lowercase hex characters for ${releaseId}`
    )
  }
}

function validateSelectionEntry(
  manifest: ReleaseManifest,
  releaseId: string,
  role: "review" | "published"
): ReleaseManifestEntry {
  const entry = manifest.releases.find((item) => item.id === releaseId)
  if (!entry) {
    throw new ServiceReleaseManifestError(
      `Current ${role} release is absent from manifest: ${releaseId}`
    )
  }
  if (role === "review" && !REVIEW_STATUSES.has(entry.status)) {
    throw new ServiceReleaseManifestError(
      `Current review release must be candidate/draft status: ${releaseId}`
    )
  }
  if (role === "published" && !PUBLISHED_STATUSES.has(entry.status)) {
    throw new ServiceReleaseManifestError(
      `Current published release must have status=published: ${releaseId}`
    )
  }
  return entry
}

export function validateReleaseManifest(input: {
  manifest: ReleaseManifest
  expectedSchema: string
  expectedDomain: string
  artifacts: readonly ReleaseArtifactBinding[]
  allowedStatuses?: readonly string[]
  requireAllManifestArtifacts?: boolean
}): void {
  const { manifest, expectedSchema, expectedDomain, artifacts } = input
  const requireAllManifestArtifacts = input.requireAllManifestArtifacts ?? true
  const allowedStatuses = input.allowedStatuses ?? [
    "candidate",
    "candidate-translation-review-required",
    "draft",
    "deprecated",
    "published",
  ]

  const manifestRecord = manifest as unknown as Record<string, unknown>
  rejectUnknownKeys(manifestRecord, MANIFEST_TOP_LEVEL_KEYS, "release manifest")

  assertNonBlank(manifest.schema, "schema")
  assertNonBlank(manifest.domain, "domain")

  if (manifest.schema !== expectedSchema) {
    throw new ServiceReleaseManifestError(
      `Unsupported release manifest schema: ${manifest.schema}`
    )
  }
  if (manifest.domain !== expectedDomain) {
    throw new ServiceReleaseManifestError(
      `Release manifest has the wrong domain: ${manifest.domain}`
    )
  }

  const currentReviewReleaseId = resolveCurrentReviewReleaseId(manifest)
  validateSelectionEntry(manifest, currentReviewReleaseId, "review")

  const currentPublishedReleaseId = resolveCurrentPublishedReleaseId(manifest)
  if (currentPublishedReleaseId) {
    validateSelectionEntry(manifest, currentPublishedReleaseId, "published")
    if (currentPublishedReleaseId === currentReviewReleaseId) {
      throw new ServiceReleaseManifestError(
        "Current published release cannot equal current review release"
      )
    }
  }

  const manifestIds = new Set<string>()
  const artifactPaths = new Set<string>()

  for (const entry of manifest.releases) {
    const entryRecord = entry as unknown as Record<string, unknown>
    rejectUnknownKeys(entryRecord, MANIFEST_ENTRY_KEYS, "release manifest entry")
    assertNonBlank(entry.id, "release id")
    assertNonBlank(entry.version, "release version")
    assertNonBlank(entry.artifactPath, "artifactPath")
    assertSha256(entry.sha256, entry.id)

    if (manifestIds.has(entry.id)) {
      throw new ServiceReleaseManifestError(
        `Duplicate release manifest ID: ${entry.id}`
      )
    }
    manifestIds.add(entry.id)
    if (artifactPaths.has(entry.artifactPath)) {
      throw new ServiceReleaseManifestError(
        `Duplicate release manifest artifact path: ${entry.artifactPath}`
      )
    }
    artifactPaths.add(entry.artifactPath)
    if (!allowedStatuses.includes(entry.status)) {
      throw new ServiceReleaseManifestError(
        `Unsupported release status in manifest: ${entry.status}`
      )
    }
  }

  const artifactById = new Map(artifacts.map((item) => [item.id, item.data]))
  const importedIds = new Set<string>()

  for (const artifact of artifacts) {
    if (importedIds.has(artifact.id)) {
      throw new ServiceReleaseManifestError(
        `Duplicate imported release artifact ID: ${artifact.id}`
      )
    }
    importedIds.add(artifact.id)
    if (artifact.data.release.id !== artifact.id) {
      throw new ServiceReleaseManifestError(
        `Imported artifact release.id mismatch for ${artifact.id}`
      )
    }
  }

  for (const entry of manifest.releases) {
    const data = artifactById.get(entry.id)
    if (!data) {
      if (requireAllManifestArtifacts) {
        throw new ServiceReleaseManifestError(
          `Release artifact missing for manifest entry: ${entry.id}`
        )
      }
      continue
    }
    const release = data.release
    if (
      entry.id !== release.id ||
      entry.version !== release.version ||
      entry.status !== release.status
    ) {
      throw new ServiceReleaseManifestError(
        `Release manifest metadata mismatch for ${entry.id}`
      )
    }
  }

  for (const artifact of artifacts) {
    if (!manifestIds.has(artifact.id)) {
      throw new ServiceReleaseManifestError(
        `Imported release artifact is not manifest-listed: ${artifact.id}`
      )
    }
  }
}

export function buildReleaseRegistry<
  TData,
  TArtifact extends { release: unknown; manifest: ReleaseManifestEntry; data: TData },
>(input: {
  manifest: ReleaseManifest
  artifacts: readonly ReleaseArtifactBinding[]
  expectedSchema: string
  expectedDomain: string
  toArtifact: (entry: ReleaseManifestEntry, data: TData) => TArtifact
  unknownMessage: string
  requireAllManifestArtifacts?: boolean
  skipPublishedPointerValidation?: boolean
}): Readonly<{
  currentReviewReleaseId: string
  currentPublishedReleaseId?: string
  manifestEntries: readonly ReleaseManifestEntry[]
  resolve: (releaseId: string) => TArtifact
}> {
  validateReleaseManifest({
    manifest: input.manifest,
    expectedSchema: input.expectedSchema,
    expectedDomain: input.expectedDomain,
    artifacts: input.artifacts,
    requireAllManifestArtifacts: input.requireAllManifestArtifacts,
  })

  const requireAllManifestArtifacts = input.requireAllManifestArtifacts ?? true
  const artifactDataById = new Map(
    input.artifacts.map((artifact) => [artifact.id, artifact.data as TData])
  )
  const registry = new Map<string, TArtifact>()

  for (const entry of input.manifest.releases) {
    const data = artifactDataById.get(entry.id)
    if (!data) {
      if (requireAllManifestArtifacts) {
        throw new ServiceReleaseManifestError(
          `Release artifact missing for ${entry.id}`
        )
      }
      continue
    }
    registry.set(entry.id, input.toArtifact(entry, data))
  }

  const currentReviewReleaseId = resolveCurrentReviewReleaseId(input.manifest)
  if (!registry.has(currentReviewReleaseId)) {
    throw new ServiceReleaseManifestError(
      `Release artifact missing for current review release: ${currentReviewReleaseId}`
    )
  }
  const currentPublishedReleaseId = resolveCurrentPublishedReleaseId(
    input.manifest
  )
  if (
    !input.skipPublishedPointerValidation &&
    currentPublishedReleaseId &&
    !registry.has(currentPublishedReleaseId)
  ) {
    throw new ServiceReleaseManifestError(
      `Release artifact missing for current published release: ${currentPublishedReleaseId}`
    )
  }
  const manifestEntries = Object.freeze(
    input.manifest.releases.map((entry) => Object.freeze({ ...entry }))
  )

  return Object.freeze({
    currentReviewReleaseId,
    currentPublishedReleaseId,
    manifestEntries,
    resolve(releaseId: string) {
      const release = registry.get(releaseId)
      if (!release) {
        throw new ServiceReleaseManifestError(
          `${input.unknownMessage}: ${releaseId}`
        )
      }
      return release
    },
  })
}
