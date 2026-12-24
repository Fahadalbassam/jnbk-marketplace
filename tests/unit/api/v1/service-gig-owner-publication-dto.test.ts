import {
  assertServiceGigOwnerPublicationLifecycleDtoPrivacy,
  mapServiceGigOwnerPublicationLifecycleDto,
} from "@/lib/api/v1/service-gig-owner-publication-dto"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import {
  createServiceGigHeadRecord,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { describe, expect, it } from "vitest"

function collectKeys(value: unknown, keys: string[] = []): readonly string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys)
    return keys
  }
  if (value === null || typeof value !== "object") return keys
  for (const [key, item] of Object.entries(value)) {
    keys.push(key)
    collectKeys(item, keys)
  }
  return keys
}

function publishedHead(
  overrides: Partial<ServiceGigHeadRecord> = {}
): ServiceGigHeadRecord {
  return createServiceGigHeadRecord({
    draftState: "SUBMITTED",
    moderationState: "NOT_REQUIRED",
    visibilityState: "ACTIVE",
    activePublicationId: PUBLICATION_ID,
    lastPublicationRevision: 2,
    version: 9,
    ...overrides,
  })
}

describe("Service Gig owner publication lifecycle DTO", () => {
  it("maps visibility and active publication identity only", () => {
    const record = publishedHead()
    const dto = mapServiceGigOwnerPublicationLifecycleDto(record)

    expect(dto).toEqual({
      serviceId: record.serviceId,
      version: record.version,
      visibilityState: "ACTIVE",
      activePublication: {
        publicationId: PUBLICATION_ID,
        revision: 2,
      },
    })
    expect(Object.isFrozen(dto)).toBe(true)
    expect(Object.isFrozen(dto.activePublication)).toBe(true)
  })

  it("maps null activePublication when no publication is bound", () => {
    const record = createServiceGigHeadRecord({
      activePublicationId: null,
      lastPublicationRevision: 0,
      visibilityState: "UNPUBLISHED",
    })
    const dto = mapServiceGigOwnerPublicationLifecycleDto(record)

    expect(dto).toEqual({
      serviceId: record.serviceId,
      version: record.version,
      visibilityState: "UNPUBLISHED",
      activePublication: null,
    })
  })

  it("assertServiceGigOwnerPublicationLifecycleDtoPrivacy rejects forbidden keys", () => {
    const dto = mapServiceGigOwnerPublicationLifecycleDto(publishedHead())
    expect(() =>
      assertServiceGigOwnerPublicationLifecycleDtoPrivacy(dto)
    ).not.toThrow()

    const forged = {
      ...dto,
      ownerUserId: OWNER_ID,
    } as typeof dto & { ownerUserId: string }
    expect(() =>
      assertServiceGigOwnerPublicationLifecycleDtoPrivacy(forged)
    ).toThrow(
      "Owner publication lifecycle DTO leaked forbidden key: ownerUserId"
    )
  })

  it.each(["ACTIVE", "PAUSED", "ARCHIVED"] as const)(
    "excludes private sentinels for %s visibility",
    (visibilityState) => {
      const record = publishedHead({ visibilityState })
      const dto = mapServiceGigOwnerPublicationLifecycleDto(record)
      const keys = new Set(collectKeys(dto))

      for (const forbidden of [
        "ownerUserId",
        "providerProfileId",
        "content",
        "releaseRefs",
        "retention",
        "snapshot",
        "beneficiaryId",
        "requestDigest",
        "keyFingerprint",
      ]) {
        expect(keys.has(forbidden), forbidden).toBe(false)
      }

      const serialized = JSON.stringify(dto)
      expect(serialized).not.toContain(OWNER_ID)
      expect(serialized).not.toContain(PROVIDER_ID)
      expect(() =>
        assertServiceGigOwnerPublicationLifecycleDtoPrivacy(dto)
      ).not.toThrow()
    }
  )
})
