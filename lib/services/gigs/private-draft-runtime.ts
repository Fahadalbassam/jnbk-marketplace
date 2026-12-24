import "server-only"

import { randomUUID } from "node:crypto"

import type { Db, MongoClient } from "mongodb"

import type { PrivateServiceDraftDependencies } from "@/lib/services/gigs/private-draft-application"
import { resolveServiceAuthoringValidationContext } from "@/lib/services/gigs/authoring-validation-context"
import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import {
  parseServiceGigReleaseRefs,
  type ServiceGigReleaseRefs,
} from "@/lib/db/repositories/service-persistence"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import { isReleaseAuthorized } from "@/lib/domain/services/gigs/release-reference"
import { resolveServiceBriefRelease } from "@/lib/taxonomy/data/service-brief-release-registry"
import {
  listServiceReleaseBundleManifest,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import { resolveServiceGigRelease } from "@/lib/taxonomy/data/service-gig-release-registry"
import { resolveServiceTaxonomyRelease } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import { resolveServiceReleaseSet } from "@/lib/taxonomy/internal/service-release-set-selection"
import type { ResolvedReleaseRef } from "@/lib/domain/services/gigs/types"

type RegisteredReleaseArtifact = Readonly<{
  release: Readonly<{ id: string; version: string; status: string }>
  manifest: Readonly<{ sha256: string }>
}>

export type PrivateServiceDraftRuntimeInput = Readonly<{
  client: MongoClient
  db: Db
  now?: () => Date
  uuid?: () => string
}>

function latchTrustedRuntimeNow(source: () => Date): () => Date {
  const value = source()
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new TypeError("Private Service draft trusted time is invalid")
  }
  const timestamp = value.getTime()
  return () => new Date(timestamp)
}

function exactReleaseMatches(
  reference: ResolvedReleaseRef,
  artifact: RegisteredReleaseArtifact
): boolean {
  return (
    reference.id === artifact.release.id &&
    reference.version === artifact.release.version &&
    reference.status === artifact.release.status &&
    reference.artifactSha256 === artifact.manifest.sha256
  )
}

function assertExactStoredRelease(
  reference: ResolvedReleaseRef,
  artifact: RegisteredReleaseArtifact,
  label: string
): void {
  if (
    !isReleaseAuthorized(reference, "production", "published-only") ||
    !exactReleaseMatches(reference, artifact)
  ) {
    throw new TypeError(`${label} does not match its registered artifact`)
  }
}

function releaseRefsMatchRegisteredProductionBundle(
  releaseRefs: ServiceGigReleaseRefs
): boolean {
  return listServiceReleaseBundleManifest().some((entry) => {
    const artifact = resolveServiceReleaseBundle(entry.id)
    if (
      artifact.release.status !== "published" &&
      artifact.release.status !== "deprecated"
    ) {
      return false
    }

    const components = artifact.data.components
    return (
      components.taxonomy.id === releaseRefs.taxonomy.id &&
      components.taxonomy.version === releaseRefs.taxonomy.version &&
      components.taxonomy.status === releaseRefs.taxonomy.status &&
      components.taxonomy.sha256 === releaseRefs.taxonomy.artifactSha256 &&
      components.gigSchema.id === releaseRefs.gigSchema.id &&
      components.gigSchema.version === releaseRefs.gigSchema.version &&
      components.gigSchema.status === releaseRefs.gigSchema.status &&
      components.gigSchema.sha256 === releaseRefs.gigSchema.artifactSha256 &&
      releaseRefs.briefSchema !== null &&
      components.briefSchema.id === releaseRefs.briefSchema.id &&
      components.briefSchema.version === releaseRefs.briefSchema.version &&
      components.briefSchema.status === releaseRefs.briefSchema.status &&
      components.briefSchema.sha256 === releaseRefs.briefSchema.artifactSha256
    )
  })
}

/** Resolve the current exact-four production bundle without client authority. */
export function resolvePrivateServiceDraftPublishedReleaseRefs(): ServiceGigReleaseRefs {
  const releaseSet = resolveServiceReleaseSet("published-only")
  const components = releaseSet.snapshot.componentRefs
  return parseServiceGigReleaseRefs(
    {
      taxonomy: { kind: "service-taxonomy", ...components.taxonomy },
      gigSchema: { kind: "service-gig-schema", ...components.gigSchema },
      briefSchema: { kind: "service-brief-schema", ...components.briefSchema },
    },
    "Published Service Gig release refs"
  )
}

/**
 * Re-resolve frozen draft references from the immutable registries. A newer
 * current bundle is irrelevant: existing drafts keep their exact registered
 * published artifacts until an explicit migration command changes them.
 */
export function assertPrivateServiceDraftStoredReleaseRefs(
  input: ServiceGigReleaseRefs
): void {
  const releaseRefs = parseServiceGigReleaseRefs(
    input,
    "Stored Service Gig release refs"
  )
  assertExactStoredRelease(
    releaseRefs.taxonomy,
    resolveServiceTaxonomyRelease(releaseRefs.taxonomy.id),
    "Stored Service taxonomy release"
  )
  assertExactStoredRelease(
    releaseRefs.gigSchema,
    resolveServiceGigRelease(releaseRefs.gigSchema.id),
    "Stored Service Gig schema release"
  )
  if (releaseRefs.briefSchema === null) {
    throw new TypeError("Stored Service Brief schema release is missing")
  }
  assertExactStoredRelease(
    releaseRefs.briefSchema,
    resolveServiceBriefRelease(releaseRefs.briefSchema.id),
    "Stored Service Brief schema release"
  )
  if (!releaseRefsMatchRegisteredProductionBundle(releaseRefs)) {
    throw new TypeError(
      "Stored Service Gig release refs do not belong to one published bundle"
    )
  }
}

/** Construct the production Mongo/release boundary used by owner draft APIs. */
export function createPrivateServiceDraftRuntimeDependencies(
  input: PrivateServiceDraftRuntimeInput
): PrivateServiceDraftDependencies {
  const now = latchTrustedRuntimeNow(input.now ?? (() => new Date()))
  return Object.freeze({
    providerProfiles: new ProviderProfileRepository({ db: input.db, now }),
    providerRestrictions: new ProviderRestrictionRepository({ db: input.db }),
    capabilityGrants: new CapabilityGrantRepository({ db: input.db, now }),
    serviceGigs: new ServiceGigRepository({ db: input.db, now }),
    audit: new ServiceGigAuditRepository({ db: input.db }),
    idempotency: new ServiceGigIdempotencyRepository({ db: input.db, now }),
    runTransaction: (context, run) =>
      runServiceGigTransaction(input.client, context, run),
    resolvePublishedReleaseRefs: resolvePrivateServiceDraftPublishedReleaseRefs,
    assertStoredReleaseRefs: assertPrivateServiceDraftStoredReleaseRefs,
    resolveValidationContext: resolveServiceAuthoringValidationContext,
    now,
    uuid: input.uuid ?? randomUUID,
  })
}
