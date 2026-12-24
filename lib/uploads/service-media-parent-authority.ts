import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import { digestUploadParentAuthority } from "@/lib/uploads/canonical"
import type { UploadResolvedParent } from "@/lib/uploads/contracts"
import { uploadServerNow } from "@/lib/uploads/runtime-boundary"

export const SERVICE_MEDIA_PARENT_AUTHORITY_VERSION =
  "service-media-parent-authority-v1" as const

/** Stable generation 1 derived from immutable Service creation identity. */
export const SERVICE_MEDIA_PARENT_GENERATION = 1 as const

export type ServiceMediaParentAuthorityInput = Readonly<{
  serviceId: string
  ownerUserId: InternalUserId
  providerProfileId: string
  createIdempotencyKeyDigest: string
}>

export type ServiceMediaParentAuthority = Readonly<{
  parentVersion: typeof SERVICE_MEDIA_PARENT_GENERATION
  authorityDigest: string
}>

const LOWERCASE_UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

function assertStableServiceIdentity(
  input: ServiceMediaParentAuthorityInput
): void {
  if (
    !LOWERCASE_UUID_V4_PATTERN.test(input.serviceId) ||
    !LOWERCASE_UUID_V4_PATTERN.test(input.providerProfileId) ||
    !/^[0-9a-f]{64}$/u.test(input.createIdempotencyKeyDigest)
  ) {
    throw new TypeError("Service media parent authority input is invalid")
  }
}

export function deriveServiceMediaParentAuthorityDigest(
  input: ServiceMediaParentAuthorityInput
): string {
  assertStableServiceIdentity(input)
  return digestUploadParentAuthority(
    Object.freeze({
      authorityVersion: SERVICE_MEDIA_PARENT_AUTHORITY_VERSION,
      parentType: "service_gig",
      parentId: input.serviceId,
      ownerUserId: input.ownerUserId,
      providerProfileId: input.providerProfileId,
      createIdempotencyKeyDigest: input.createIdempotencyKeyDigest,
      parentGeneration: SERVICE_MEDIA_PARENT_GENERATION,
    })
  )
}

export function deriveServiceMediaParentAuthority(
  input: ServiceMediaParentAuthorityInput
): ServiceMediaParentAuthority {
  return Object.freeze({
    parentVersion: SERVICE_MEDIA_PARENT_GENERATION,
    authorityDigest: deriveServiceMediaParentAuthorityDigest(input),
  })
}

export function resolveServiceMediaParent(
  input: ServiceMediaParentAuthorityInput &
    Readonly<{ actorUserId: InternalUserId }>
): UploadResolvedParent {
  const authority = deriveServiceMediaParentAuthority(input)
  return Object.freeze({
    purpose: "service_media",
    actorUserId: input.actorUserId,
    ownerUserId: input.ownerUserId,
    parentType: "service_gig",
    parentId: input.serviceId,
    parentVersion: authority.parentVersion,
    relationship: "OWNER",
    authorityDigest: authority.authorityDigest,
    resolvedAtIso: uploadServerNow().toISOString(),
  })
}

export function serviceMediaParentAuthorityMatches(
  expected: ServiceMediaParentAuthority,
  actual: Readonly<{
    parentVersion: number
    parentAuthorityDigest: string
  }>
): boolean {
  return (
    actual.parentVersion === expected.parentVersion &&
    actual.parentAuthorityDigest === expected.authorityDigest
  )
}
