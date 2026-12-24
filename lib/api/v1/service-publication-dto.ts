import "server-only"

import type { ServiceSafeResponseRef } from "@/lib/db/repositories/service-gig-governance.repository"
import { parseLowercaseUuid, parsePositiveInteger } from "@/lib/db/repositories/service-persistence"

export type ServicePublicationSubmitResultDto = Readonly<{
  serviceId: string
  publicationId: string
  revision: number
}>

export function mapServicePublicationSubmitResultDto(
  serviceId: string,
  response: ServiceSafeResponseRef
): ServicePublicationSubmitResultDto {
  if (response.resourceType !== "service_publication") {
    throw new TypeError("Publication response resource type is invalid")
  }
  const publicationId = parseLowercaseUuid(
    response.resourceId,
    "Publication response identity"
  )
  const revision = parsePositiveInteger(
    response.resourceVersion,
    "Publication response revision"
  )
  const parsedServiceId = parseLowercaseUuid(serviceId, "Publication service")
  if (response.statusCode !== 201) {
    throw new TypeError("Publication response status is invalid")
  }
  return Object.freeze({
    serviceId: parsedServiceId,
    publicationId,
    revision,
  })
}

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
] as const)

export function assertServicePublicationSubmitDtoPrivacy(
  dto: ServicePublicationSubmitResultDto
): void {
  const serialized = JSON.stringify(dto)
  for (const forbidden of FORBIDDEN_DTO_KEYS) {
    if (serialized.includes(`"${forbidden}"`)) {
      throw new TypeError(`Publication DTO leaked forbidden key: ${forbidden}`)
    }
  }
}
