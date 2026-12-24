import type { ServiceGigPublicCandidate } from "@/lib/db/repositories/service-gig.repository"
import type { PersistedServicePublicationRecord } from "@/lib/db/repositories/service-publication-document"
import { parseServiceGigImmutableSnapshotV2, isServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/snapshot"
import type { ServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/types"

export type PublicServicePublicationBinding = Readonly<{
  publicationId: string
  serviceId: string
  ownerUserId: string
  providerProfileId: string
  dispositionState: "ACTIVE"
  activatedAt: Date
  snapshot: ServiceGigImmutableSnapshotV2
}>

export type PublicServiceLiveAuthority = Readonly<{
  eligible: boolean
  dependencyUnavailable: boolean
}>

export function bindActivePublicationForPublicRead(
  head: ServiceGigPublicCandidate,
  publication: PersistedServicePublicationRecord | null | undefined
): PublicServicePublicationBinding | null {
  if (!publication) return null
  if (publication.publicationId !== head.activePublicationId) return null
  if (publication.serviceId !== head.serviceId) return null
  if (publication.ownerUserId !== head.ownerUserId) return null
  if (publication.providerProfileId !== head.providerProfileId) return null
  if (publication.disposition.dispositionState !== "ACTIVE") return null
  if (publication.disposition.activatedAt === null) return null
  if (
    publication.retention.deletionState !== "active" ||
    publication.retention.deletedAt !== null
  ) {
    return null
  }
  if (!isServiceGigImmutableSnapshotV2(publication.snapshot)) {
    return null
  }
  let snapshot: ServiceGigImmutableSnapshotV2
  try {
    snapshot = parseServiceGigImmutableSnapshotV2(publication.snapshot)
  } catch {
    return null
  }
  if (
    snapshot.snapshot.ownerUserId !== publication.ownerUserId ||
    snapshot.snapshot.serviceId !== head.serviceId ||
    snapshot.snapshot.publicationId !== head.activePublicationId ||
    snapshot.snapshot.providerProfileId !== head.providerProfileId
  ) {
    return null
  }
  if (
    snapshot.snapshot.providerPublicSnapshot.providerProfileId !==
    head.providerProfileId
  ) {
    return null
  }
  return Object.freeze({
    publicationId: publication.publicationId,
    serviceId: head.serviceId,
    ownerUserId: publication.ownerUserId,
    providerProfileId: head.providerProfileId,
    dispositionState: "ACTIVE",
    activatedAt: publication.disposition.activatedAt,
    snapshot,
  })
}

export function mergeLiveAuthorityEligibility(
  authority: PublicServiceLiveAuthority
): boolean {
  if (authority.dependencyUnavailable) {
    throw new TypeError("PUBLIC_SERVICE_AUTHORITY_UNAVAILABLE")
  }
  return authority.eligible
}
