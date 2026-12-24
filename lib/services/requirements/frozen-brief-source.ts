import "server-only"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import manifest from "@/data/taxonomy/services/service-brief-schema.release-manifest.json"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  normalizePublicationDefinition,
  requireCondition,
} from "@/lib/domain/services/requirements/definitions"
import { requirementsDefinitionSnapshotSchema } from "@/lib/contracts/services/managed-requirements-v2"
import type { PublicationCheckoutSnapshot } from "@/lib/domain/services/checkout/publication-selection"

/** Resolve exact historical bytes. No currentPublished/currentReview selection. */
export async function frozenPublicationRequirements(
  snapshot: PublicationCheckoutSnapshot
) {
  const ref = snapshot.provenance.releaseSet.briefSchema
  if (snapshot.terms.requirements.length === 0)
    return requirementsDefinitionSnapshotSchema.parse({
      contractVersion: "managed-requirements-definition-v1",
      sourceKind: "publication_brief_artifact_v1",
      sourceRef: {
        id: ref.id,
        version: ref.version,
        digest: `sha256:${ref.artifactSha256}`,
      },
      definitions: [],
    })
  const entry = manifest.releases.find(
    (r) =>
      r.id === ref.id &&
      r.version === ref.version &&
      r.sha256 === ref.artifactSha256
  )
  requireCondition(entry, "POLICY_UNAVAILABLE")
  const root = path.resolve("data/taxonomy/services/releases"),
    file = path.resolve(entry.artifactPath)
  requireCondition(file.startsWith(root + path.sep), "POLICY_UNAVAILABLE")
  const bytes = await readFile(file)
  requireCondition(
    bytes.length <= 10_000_000 &&
      createHash("sha256").update(bytes).digest("hex") === ref.artifactSha256,
    "POLICY_UNAVAILABLE"
  )
  const artifact = JSON.parse(bytes.toString("utf8")) as {
    release?: { id?: string; version?: string }
    categoryBriefSpecs?: Record<string, unknown[]>
  }
  requireCondition(
    artifact.release?.id === ref.id &&
      artifact.release.version === ref.version &&
      artifact.categoryBriefSpecs,
    "POLICY_UNAVAILABLE"
  )
  const fields = Object.values(artifact.categoryBriefSpecs).flat()
  const definitions = snapshot.terms.requirements.map((requirement, order) => {
    const matches = fields.filter(
      (f) =>
        typeof f === "object" &&
        f !== null &&
        (f as { definitionKey?: string }).definitionKey === requirement.key
    )
    requireCondition(matches.length > 0, "POLICY_UNAVAILABLE")
    const normalized = matches.map((f) =>
      normalizePublicationDefinition(f, requirement, order)
    )
    requireCondition(
      new Set(normalized.map((f) => hashCanonicalJson(f))).size === 1,
      "POLICY_UNAVAILABLE"
    )
    return normalized[0]
  })
  return requirementsDefinitionSnapshotSchema.parse({
    contractVersion: "managed-requirements-definition-v1",
    sourceKind: "publication_brief_artifact_v1",
    sourceRef: {
      id: ref.id,
      version: ref.version,
      digest: `sha256:${ref.artifactSha256}`,
    },
    definitions,
  })
}
