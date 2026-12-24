import "server-only"

import type { ServiceGigVisibilityState } from "@/lib/domain/services/gigs/lifecycle"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import {
  parseLowercaseUuid,
  parsePositiveInteger,
} from "@/lib/db/repositories/service-persistence"

export type ServiceGigOwnerPublicationLifecycleDto = Readonly<{
  serviceId: string
  version: number
  visibilityState: ServiceGigVisibilityState
  activePublication: Readonly<{
    publicationId: string
    revision: number
  }> | null
}>

const FORBIDDEN_DTO_KEYS = Object.freeze([
  "ownerUserId",
  "providerProfileId",
  "beneficiaryId",
  "beneficiary",
  "phone",
  "email",
  "uploadId",
  "referenceId",
  "snapshot",
  "hash",
  "policyVersion",
  "releaseVersion",
  "idempotency",
  "auditId",
  "storageKey",
  "bucket",
  "r2",
  "governance",
  "scan",
  "raw",
  "requestDigest",
  "keyFingerprint",
  "agreement",
  "capability",
] as const)

export function mapServiceGigOwnerPublicationLifecycleDto(
  head: ServiceGigHeadRecord
): ServiceGigOwnerPublicationLifecycleDto {
  const serviceId = parseLowercaseUuid(head.serviceId, "Service Gig serviceId")
  const version = parsePositiveInteger(head.version, "Service Gig version")
  const activePublication =
    head.activePublicationId === null
      ? null
      : Object.freeze({
          publicationId: parseLowercaseUuid(
            head.activePublicationId,
            "Service Gig active publicationId"
          ),
          revision: parsePositiveInteger(
            head.lastPublicationRevision,
            "Service Gig publication revision"
          ),
        })
  return Object.freeze({
    serviceId,
    version,
    visibilityState: head.visibilityState,
    activePublication,
  })
}

export function assertServiceGigOwnerPublicationLifecycleDtoPrivacy(
  dto: ServiceGigOwnerPublicationLifecycleDto
): void {
  const serialized = JSON.stringify(dto)
  for (const forbidden of FORBIDDEN_DTO_KEYS) {
    if (serialized.includes(`"${forbidden}"`)) {
      throw new TypeError(
        `Owner publication lifecycle DTO leaked forbidden key: ${forbidden}`
      )
    }
  }
}
