import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import { normalizeCanonicalIdentifier } from "@/lib/domain/services/gigs/normalization"
import type {
  ReleaseKind,
  ResolvedReleaseRef,
  ServiceGigReleaseStatus,
} from "@/lib/domain/services/gigs/types"

const releaseKinds: readonly ReleaseKind[] = [
  "service-taxonomy",
  "service-gig-schema",
  "service-brief-schema",
]
const releaseStatuses: readonly ServiceGigReleaseStatus[] = [
  "candidate",
  "candidate-translation-review-required",
  "draft",
  "published",
  "deprecated",
]
const sha256Pattern = /^[a-f0-9]{64}$/
const versionPattern = /^[0-9A-Za-z](?:[0-9A-Za-z.+-]{0,63})$/

export function createResolvedReleaseRef(input: {
  kind: ReleaseKind
  id: string
  version: string
  status: ServiceGigReleaseStatus
  artifactSha256: string
}): ResolvedReleaseRef {
  const source = cloneAndDeepFreeze(input)
  const keys = Reflect.ownKeys(source)
  const expected = ["kind", "id", "version", "status", "artifactSha256"]
  if (
    keys.length !== expected.length ||
    keys.some((key) => typeof key !== "string" || !expected.includes(key))
  ) {
    throw new TypeError("Release reference has an unsupported field")
  }
  if (!releaseKinds.includes(source.kind)) {
    throw new TypeError("Unknown release kind")
  }
  const id = normalizeCanonicalIdentifier(source.id)
  if (!versionPattern.test(source.version)) {
    throw new TypeError("Invalid release version")
  }
  if (!releaseStatuses.includes(source.status)) {
    throw new TypeError("Unknown release status")
  }
  if (!sha256Pattern.test(source.artifactSha256)) {
    throw new TypeError("Invalid release artifact digest")
  }
  return cloneAndDeepFreeze({
    kind: source.kind,
    id,
    version: source.version,
    status: source.status,
    artifactSha256: source.artifactSha256,
  })
}

export function isReleaseAuthorized(
  release: ResolvedReleaseRef,
  environment: "production" | "development" | "test",
  access: "published-only" | "candidate-review"
): boolean {
  if (release.status === "published" || release.status === "deprecated") {
    return true
  }
  return (
    environment !== "production" &&
    access === "candidate-review" &&
    (release.status === "candidate" ||
      release.status === "candidate-translation-review-required")
  )
}
