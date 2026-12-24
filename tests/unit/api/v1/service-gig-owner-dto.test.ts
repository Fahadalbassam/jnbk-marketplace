import { describe, expect, it } from "vitest"

import {
  mapServiceGigOwnerDraftDto,
  mapServiceGigOwnerDraftSummaryDto,
} from "@/lib/api/v1/service-gig-owner-dto"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import {
  OWNER_ID,
  PROVIDER_ID,
  createServiceGigHeadRecord,
} from "@/tests/unit/db/service-gig-test-fixtures"

const CHECKED_AT = new Date("2026-08-20T07:30:00.000Z")
const CONTENT_HASH = `sha256:${"b".repeat(64)}` as const
const DEPENDENCY_HASH = `sha256:${"c".repeat(64)}` as const
const RETENTION_SENTINEL = "private-retention-sentinel"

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

function recordWithInternalSentinels(): ServiceGigHeadRecord {
  return createServiceGigHeadRecord({
    readinessState: "INCOMPLETE",
    readiness: Object.freeze({
      sourceDraftVersion: 1,
      contentHash: CONTENT_HASH,
      dependencyHash: DEPENDENCY_HASH,
      issues: Object.freeze([
        Object.freeze({ path: "title", code: "title_required" }),
      ]),
      checkedAt: CHECKED_AT,
    }),
    retention: Object.freeze({
      ...createServiceGigHeadRecord().retention,
      retentionPolicyVersion: RETENTION_SENTINEL,
    }),
  })
}

describe("Service Gig owner DTOs", () => {
  it("maps an explicit detail projection with safe release and readiness fields", () => {
    const record = recordWithInternalSentinels()
    const dto = mapServiceGigOwnerDraftDto(record)

    expect(dto).toEqual({
      serviceId: record.serviceId,
      content: record.content,
      releaseRefs: {
        taxonomy: {
          kind: record.releaseRefs.taxonomy.kind,
          id: record.releaseRefs.taxonomy.id,
          version: record.releaseRefs.taxonomy.version,
        },
        gigSchema: {
          kind: record.releaseRefs.gigSchema.kind,
          id: record.releaseRefs.gigSchema.id,
          version: record.releaseRefs.gigSchema.version,
        },
        briefSchema: record.releaseRefs.briefSchema
          ? {
              kind: record.releaseRefs.briefSchema.kind,
              id: record.releaseRefs.briefSchema.id,
              version: record.releaseRefs.briefSchema.version,
            }
          : null,
      },
      states: {
        draftState: record.draftState,
        readinessState: record.readinessState,
        moderationState: record.moderationState,
        visibilityState: record.visibilityState,
        adminSuppressionState: record.adminSuppressionState,
      },
      readiness: {
        sourceDraftVersion: 1,
        issues: [{ path: "title", code: "title_required" }],
        checkedAt: CHECKED_AT.toISOString(),
      },
      version: record.version,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    })
    expect(Object.isFrozen(dto)).toBe(true)
    expect(Object.isFrozen(dto.content)).toBe(true)
    expect(Object.isFrozen(dto.releaseRefs)).toBe(true)
    expect(Object.isFrozen(dto.readiness?.issues)).toBe(true)
  })

  it("maps the bounded summary without content or release context", () => {
    const record = recordWithInternalSentinels()
    const dto = mapServiceGigOwnerDraftSummaryDto(record)

    expect(dto).toEqual({
      serviceId: record.serviceId,
      title: record.content.title,
      categoryKey: record.content.categoryKey,
      states: {
        draftState: record.draftState,
        readinessState: record.readinessState,
        moderationState: record.moderationState,
        visibilityState: record.visibilityState,
        adminSuppressionState: record.adminSuppressionState,
      },
      version: record.version,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    })
    expect(dto).not.toHaveProperty("content")
    expect(dto).not.toHaveProperty("releaseRefs")
    expect(dto).not.toHaveProperty("readiness")
  })

  it.each([
    [
      "detail",
      (record: ServiceGigHeadRecord) => mapServiceGigOwnerDraftDto(record),
    ],
    [
      "summary",
      (record: ServiceGigHeadRecord) =>
        mapServiceGigOwnerDraftSummaryDto(record),
    ],
  ] as const)(
    "recursively excludes every private %s sentinel and key",
    (_name, map) => {
      const record = recordWithInternalSentinels()
      const dto = map(record)
      const keys = new Set(collectKeys(dto))

      for (const forbidden of [
        "ownerUserId",
        "providerProfileId",
        "createIdempotencyKeyDigest",
        "retention",
        "retentionClass",
        "retentionPolicyVersion",
        "purgeAfter",
        "legalHold",
        "pendingModerationCaseId",
        "moderationSubmittedAt",
        "contentHash",
        "dependencyHash",
        "artifactSha256",
        "activeStartingPriceMinor",
      ]) {
        expect(keys.has(forbidden), forbidden).toBe(false)
      }

      const serialized = JSON.stringify(dto)
      expect(serialized).not.toContain(OWNER_ID)
      expect(serialized).not.toContain(PROVIDER_ID)
      expect(serialized).not.toContain(record.createIdempotencyKeyDigest)
      expect(serialized).not.toContain(RETENTION_SENTINEL)
      expect(serialized).not.toContain(CONTENT_HASH)
      expect(serialized).not.toContain(DEPENDENCY_HASH)
      expect(serialized).not.toContain(
        record.releaseRefs.taxonomy.artifactSha256
      )
    }
  )

  it("fails closed when editable content contains an unknown nested field", () => {
    const record = createServiceGigHeadRecord()
    const firstPackage = record.content.packages[0]
    if (!firstPackage) throw new Error("Expected a package fixture")
    const forged = {
      ...record,
      content: {
        ...record.content,
        packages: [
          {
            ...firstPackage,
            privatePersistenceSentinel: "must-not-be-serialized",
          },
        ],
      },
    } as unknown as ServiceGigHeadRecord

    expect(() => mapServiceGigOwnerDraftDto(forged)).toThrow(
      "Service Gig owner content is invalid"
    )
  })

  it("fails closed on invalid timestamps", () => {
    const record = createServiceGigHeadRecord({
      updatedAt: new Date(Number.NaN),
    })
    expect(() => mapServiceGigOwnerDraftDto(record)).toThrow(
      "Service Gig owner timestamp is invalid"
    )
    expect(() => mapServiceGigOwnerDraftSummaryDto(record)).toThrow(
      "Service Gig owner timestamp is invalid"
    )
  })
})
