import type { ReleaseManifestEntry } from "@/lib/taxonomy/data/service-release-manifest-validation"
import { ServiceReleaseManifestError } from "@/lib/taxonomy/data/service-release-manifest-validation"
export { ServiceReleaseManifestError }
import type {
  ReleaseBundleComponentRef,
  ServiceReleaseBundleComponents,
  ServiceReleaseBundleData,
  ServiceReleaseBundleManifest,
  ServiceReleaseBundleManifestEntry,
} from "@/lib/taxonomy/data/service-release-bundle-types"

const SHA256_RE = /^[a-f0-9]{64}$/
const RELEASE_PATH_RE =
  /^data\/taxonomy\/services\/releases\/[a-z0-9][a-z0-9._-]+\.json$/

const BUNDLE_MANIFEST_TOP_LEVEL_KEYS = new Set([
  "schema",
  "domain",
  "currentReviewBundleId",
  "currentPublishedBundleId",
  "bundles",
])
const BUNDLE_MANIFEST_ENTRY_KEYS = new Set([
  "id",
  "version",
  "status",
  "artifactPath",
  "sha256",
])
const BUNDLE_COMPONENT_KEYS = new Set([
  "taxonomy",
  "gigSchema",
  "briefSchema",
  "availability",
])
const BUNDLE_COMPONENT_REF_KEYS = new Set([
  "id",
  "version",
  "status",
  "artifactPath",
  "sha256",
])
const BUNDLE_RELEASE_KEYS = new Set([
  "id",
  "version",
  "status",
  "domain",
  "generatedAt",
  "source",
  "activationRule",
  "componentSummary",
])

export type BundleSelectionRole = "review" | "published" | "historical"

const REVIEW_BUNDLE_STATUSES = new Set(["candidate"])
const PUBLISHED_BUNDLE_STATUSES = new Set(["published"])
const HISTORICAL_BUNDLE_STATUSES = new Set([
  "candidate",
  "published",
  "deprecated",
  "draft",
])
const REVIEW_COMPONENT_STATUSES = new Set([
  "candidate",
  "candidate-translation-review-required",
  "draft",
])
const PUBLISHED_COMPONENT_STATUSES = new Set(["published"])

function assertNonBlank(value: string, label: string): void {
  if (!value.trim()) {
    throw new ServiceReleaseManifestError(`Release bundle ${label} is blank`)
  }
}

function assertSha256(value: string, releaseId: string): void {
  if (!SHA256_RE.test(value)) {
    throw new ServiceReleaseManifestError(
      `Release bundle SHA-256 must be 64 lowercase hex characters for ${releaseId}`
    )
  }
}

function assertReleasePath(value: string, releaseId: string): void {
  if (!RELEASE_PATH_RE.test(value)) {
    throw new ServiceReleaseManifestError(
      `Release bundle artifact path is invalid for ${releaseId}: ${value}`
    )
  }
}

function rejectUnknownKeys(
  record: Readonly<Record<string, unknown>> | undefined,
  allowed: ReadonlySet<string>,
  context: string
): void {
  if (!record || typeof record !== "object") {
    throw new ServiceReleaseManifestError(`Release bundle ${context} is missing`)
  }
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new ServiceReleaseManifestError(`Unknown ${context} key: ${key}`)
    }
  }
}

function validateComponentRef(
  ref: ReleaseBundleComponentRef | undefined,
  label: string,
  role: BundleSelectionRole
): void {
  if (!ref) {
    throw new ServiceReleaseManifestError(`Missing ${label} component ref`)
  }
  const record = ref as unknown as Record<string, unknown>
  rejectUnknownKeys(record, BUNDLE_COMPONENT_REF_KEYS, `${label} component ref`)
  assertNonBlank(ref.id, `${label} id`)
  assertNonBlank(ref.version, `${label} version`)
  assertNonBlank(ref.status, `${label} status`)
  assertNonBlank(ref.artifactPath, `${label} artifactPath`)
  assertReleasePath(ref.artifactPath, ref.id)
  assertSha256(ref.sha256, ref.id)

  if (role === "published" && !PUBLISHED_COMPONENT_STATUSES.has(ref.status)) {
    throw new ServiceReleaseManifestError(
      `Published bundle component ${label} must be published: ${ref.id}`
    )
  }
  if (role === "review" && !REVIEW_COMPONENT_STATUSES.has(ref.status)) {
    throw new ServiceReleaseManifestError(
      `Review bundle component ${label} must use an approved review status: ${ref.id}`
    )
  }
}

export function resolveBundleSelectionRole(input: {
  bundleId: string
  bundleStatus: string
  currentReviewBundleId?: string
  currentPublishedBundleId?: string
}): BundleSelectionRole {
  if (input.bundleId === input.currentPublishedBundleId) {
    return "published"
  }
  if (input.bundleId === input.currentReviewBundleId) {
    return "review"
  }
  if (!HISTORICAL_BUNDLE_STATUSES.has(input.bundleStatus)) {
    throw new ServiceReleaseManifestError(
      `Unknown historical bundle status: ${input.bundleStatus}`
    )
  }
  return "historical"
}

export function validateServiceReleaseBundleData(input: {
  data: ServiceReleaseBundleData
  role: BundleSelectionRole
}): void {
  const { data, role } = input
  const releaseRecord = data.release as unknown as Record<string, unknown>
  rejectUnknownKeys(releaseRecord, BUNDLE_RELEASE_KEYS, "bundle release")
  assertNonBlank(data.release.id, "bundle release id")
  assertNonBlank(data.release.version, "bundle release version")
  assertNonBlank(data.release.status, "bundle release status")
  assertNonBlank(data.release.domain, "bundle release domain")

  if (data.release.domain !== "services") {
    throw new ServiceReleaseManifestError(
      `Release bundle domain must be services: ${data.release.domain}`
    )
  }

  if (role === "review" && !REVIEW_BUNDLE_STATUSES.has(data.release.status)) {
    throw new ServiceReleaseManifestError(
      `Review-selected bundle must have candidate status: ${data.release.id}`
    )
  }
  if (
    role === "published" &&
    !PUBLISHED_BUNDLE_STATUSES.has(data.release.status)
  ) {
    throw new ServiceReleaseManifestError(
      `Published-selected bundle must have published status: ${data.release.id}`
    )
  }
  if (
    role === "historical" &&
    !HISTORICAL_BUNDLE_STATUSES.has(data.release.status)
  ) {
    throw new ServiceReleaseManifestError(
      `Historical bundle has unknown status: ${data.release.status}`
    )
  }

  const components = data.components as unknown as Record<string, unknown>
  rejectUnknownKeys(components, BUNDLE_COMPONENT_KEYS, "bundle components")

  for (const key of BUNDLE_COMPONENT_KEYS) {
    validateComponentRef(
      data.components[key as keyof ServiceReleaseBundleComponents],
      key,
      role
    )
  }
}

export function validateBundleComponentCompatibility(input: {
  bundle: ServiceReleaseBundleData
  domainManifestEntries: Readonly<{
    taxonomy: readonly ReleaseManifestEntry[]
    gigSchema: readonly ReleaseManifestEntry[]
    briefSchema: readonly ReleaseManifestEntry[]
    availability: readonly ReleaseManifestEntry[]
  }>
}): void {
  const pairs = [
    ["taxonomy", input.domainManifestEntries.taxonomy] as const,
    ["gigSchema", input.domainManifestEntries.gigSchema] as const,
    ["briefSchema", input.domainManifestEntries.briefSchema] as const,
    ["availability", input.domainManifestEntries.availability] as const,
  ]

  for (const [componentKey, manifestEntries] of pairs) {
    const ref =
      input.bundle.components[
        componentKey as keyof ServiceReleaseBundleComponents
      ]
    const manifestEntry = manifestEntries.find((entry) => entry.id === ref.id)
    if (!manifestEntry) {
      throw new ServiceReleaseManifestError(
        `Bundle component ${componentKey} is absent from domain manifest: ${ref.id}`
      )
    }
    if (
      manifestEntry.version !== ref.version ||
      manifestEntry.status !== ref.status ||
      manifestEntry.artifactPath !== ref.artifactPath ||
      manifestEntry.sha256 !== ref.sha256
    ) {
      throw new ServiceReleaseManifestError(
        `Bundle component metadata mismatch for ${componentKey}: ${ref.id}`
      )
    }
  }
}

export function resolveCurrentReviewBundleId(
  manifest: ServiceReleaseBundleManifest
): string {
  const reviewId = manifest.currentReviewBundleId ?? ""
  if (!reviewId) {
    throw new ServiceReleaseManifestError(
      "Release bundle manifest is missing currentReviewBundleId"
    )
  }
  return reviewId
}

export function resolveCurrentPublishedBundleId(
  manifest: ServiceReleaseBundleManifest
): string | undefined {
  return manifest.currentPublishedBundleId || undefined
}

function validateBundleSelectionEntry(
  manifest: ServiceReleaseBundleManifest,
  bundleId: string,
  role: "review" | "published"
): ServiceReleaseBundleManifestEntry {
  const entry = manifest.bundles.find((item) => item.id === bundleId)
  if (!entry) {
    throw new ServiceReleaseManifestError(
      `Current ${role} bundle is absent from manifest: ${bundleId}`
    )
  }
  if (role === "review" && !REVIEW_BUNDLE_STATUSES.has(entry.status)) {
    throw new ServiceReleaseManifestError(
      `Current review bundle must be candidate status: ${bundleId}`
    )
  }
  if (role === "published" && !PUBLISHED_BUNDLE_STATUSES.has(entry.status)) {
    throw new ServiceReleaseManifestError(
      `Current published bundle must have status=published: ${bundleId}`
    )
  }
  return entry
}

export function validateServiceReleaseBundleManifest(input: {
  manifest: ServiceReleaseBundleManifest
  expectedSchema: string
  expectedDomain: string
  bundles: readonly ServiceReleaseBundleData[]
}): void {
  const { manifest, expectedSchema, expectedDomain, bundles } = input
  const manifestRecord = manifest as unknown as Record<string, unknown>
  rejectUnknownKeys(manifestRecord, BUNDLE_MANIFEST_TOP_LEVEL_KEYS, "bundle manifest")

  assertNonBlank(manifest.schema, "schema")
  assertNonBlank(manifest.domain, "domain")

  if (manifest.schema !== expectedSchema) {
    throw new ServiceReleaseManifestError(
      `Unsupported release bundle manifest schema: ${manifest.schema}`
    )
  }
  if (manifest.domain !== expectedDomain) {
    throw new ServiceReleaseManifestError(
      `Release bundle manifest has the wrong domain: ${manifest.domain}`
    )
  }

  const currentReviewBundleId = resolveCurrentReviewBundleId(manifest)
  validateBundleSelectionEntry(manifest, currentReviewBundleId, "review")

  const currentPublishedBundleId = resolveCurrentPublishedBundleId(manifest)
  if (currentPublishedBundleId) {
    validateBundleSelectionEntry(manifest, currentPublishedBundleId, "published")
    if (currentPublishedBundleId === currentReviewBundleId) {
      throw new ServiceReleaseManifestError(
        "Current published bundle cannot equal current review bundle"
      )
    }
  }

  const manifestIds = new Set<string>()
  const artifactPaths = new Set<string>()

  for (const entry of manifest.bundles) {
    const entryRecord = entry as unknown as Record<string, unknown>
    rejectUnknownKeys(entryRecord, BUNDLE_MANIFEST_ENTRY_KEYS, "bundle manifest entry")
    assertNonBlank(entry.id, "bundle id")
    assertNonBlank(entry.version, "bundle version")
    assertNonBlank(entry.artifactPath, "artifactPath")
    assertReleasePath(entry.artifactPath, entry.id)
    assertSha256(entry.sha256, entry.id)

    if (manifestIds.has(entry.id)) {
      throw new ServiceReleaseManifestError(
        `Duplicate release bundle manifest ID: ${entry.id}`
      )
    }
    manifestIds.add(entry.id)
    if (artifactPaths.has(entry.artifactPath)) {
      throw new ServiceReleaseManifestError(
        `Duplicate release bundle manifest artifact path: ${entry.artifactPath}`
      )
    }
    artifactPaths.add(entry.artifactPath)
  }

  const bundleById = new Map(bundles.map((bundle) => [bundle.release.id, bundle]))
  const importedIds = new Set<string>()

  for (const bundle of bundles) {
    if (importedIds.has(bundle.release.id)) {
      throw new ServiceReleaseManifestError(
        `Duplicate imported release bundle ID: ${bundle.release.id}`
      )
    }
    importedIds.add(bundle.release.id)
    const role = resolveBundleSelectionRole({
      bundleId: bundle.release.id,
      bundleStatus: bundle.release.status,
      currentReviewBundleId,
      currentPublishedBundleId,
    })
    validateServiceReleaseBundleData({ data: bundle, role })
  }

  for (const entry of manifest.bundles) {
    const bundle = bundleById.get(entry.id)
    if (!bundle) {
      throw new ServiceReleaseManifestError(
        `Release bundle artifact missing for manifest entry: ${entry.id}`
      )
    }
    if (
      entry.id !== bundle.release.id ||
      entry.version !== bundle.release.version ||
      entry.status !== bundle.release.status
    ) {
      throw new ServiceReleaseManifestError(
        `Release bundle manifest metadata mismatch for ${entry.id}`
      )
    }
  }

  for (const bundle of bundles) {
    if (!manifestIds.has(bundle.release.id)) {
      throw new ServiceReleaseManifestError(
        `Imported release bundle is not manifest-listed: ${bundle.release.id}`
      )
    }
  }
}

export type ServiceReleaseBundleArtifact = Readonly<{
  release: Readonly<{ id: string; version: string; status: string }>
  manifest: ServiceReleaseBundleManifestEntry
  data: ServiceReleaseBundleData
}>

export function buildServiceReleaseBundleRegistry(input: {
  manifest: ServiceReleaseBundleManifest
  bundles: readonly ServiceReleaseBundleData[]
  expectedSchema: string
  expectedDomain: string
  unknownMessage: string
}): Readonly<{
  currentReviewBundleId: string
  currentPublishedBundleId?: string
  manifestEntries: readonly ServiceReleaseBundleManifestEntry[]
  resolve: (bundleId: string) => ServiceReleaseBundleArtifact
}> {
  validateServiceReleaseBundleManifest({
    manifest: input.manifest,
    expectedSchema: input.expectedSchema,
    expectedDomain: input.expectedDomain,
    bundles: input.bundles,
  })

  const manifestById = new Map(
    input.manifest.bundles.map((entry) => [entry.id, entry])
  )
  const registry = new Map(
    input.bundles.map((bundle) => [bundle.release.id, bundle])
  )

  return Object.freeze({
    currentReviewBundleId: resolveCurrentReviewBundleId(input.manifest),
    currentPublishedBundleId: resolveCurrentPublishedBundleId(input.manifest),
    manifestEntries: Object.freeze(
      input.manifest.bundles.map((entry) => Object.freeze({ ...entry }))
    ),
    resolve(bundleId: string): ServiceReleaseBundleArtifact {
      const bundle = registry.get(bundleId)
      const manifestEntry = manifestById.get(bundleId)
      if (!bundle || !manifestEntry) {
        throw new ServiceReleaseManifestError(
          `${input.unknownMessage}: ${bundleId}`
        )
      }
      return Object.freeze({
        release: Object.freeze({
          id: bundle.release.id,
          version: bundle.release.version,
          status: bundle.release.status,
        }),
        manifest: Object.freeze({ ...manifestEntry }),
        data: bundle,
      })
    },
  })
}
