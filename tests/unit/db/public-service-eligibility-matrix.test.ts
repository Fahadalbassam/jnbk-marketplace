// @vitest-environment node

import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  PUBLIC_SERVICE_AUTHORITY_CONCURRENCY,
  PUBLIC_SERVICE_MAX_SCAN,
  PUBLIC_SERVICE_SCAN_BATCH,
} from "@/lib/db/repositories/public-service.repository"
import {
  buildServiceGigPublicQueryPlan,
} from "@/lib/db/repositories/service-gig.repository"
import {
  mapServicePublicationV2ToDocument,
} from "@/lib/db/repositories/service-publication-document"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import {
  OWNER_ID,
  PUBLICATION_ID,
  createServicePublicationRecordV2,
} from "@/tests/unit/db/service-gig-test-fixtures"

function matchesPublicHeadFilter(
  filter: Readonly<Record<string, unknown>>,
  value: Readonly<Record<string, unknown>>
): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    if (
      typeof expected === "object" &&
      expected !== null &&
      "$type" in expected
    ) {
      return (expected as { $type: string }).$type === typeof value[key]
    }
    return value[key] === expected
  })
}

describe("public Service head and publication suppression matrix", () => {
  const filter = buildServiceGigPublicQueryPlan({ mode: "newest" })
    .filter as Readonly<Record<string, unknown>>
  const eligibleHead = Object.freeze({
    visibilityState: "ACTIVE",
    adminSuppressionState: "NONE",
    activePublicationId: PUBLICATION_ID,
    deletionState: "active",
    deletedAt: null,
  })

  it("bounds candidate scanning and live-authority concurrency", () => {
    expect(PUBLIC_SERVICE_MAX_SCAN).toBe(50)
    expect(PUBLIC_SERVICE_SCAN_BATCH).toBe(25)
    expect(PUBLIC_SERVICE_AUTHORITY_CONCURRENCY).toBe(4)
    expect(PUBLIC_SERVICE_MAX_SCAN / PUBLIC_SERVICE_SCAN_BATCH).toBe(2)
  })

  it("admits only the exact ACTIVE unsuppressed nondeleted pointer shape", () => {
    expect(matchesPublicHeadFilter(filter, eligibleHead)).toBe(true)
  })

  it.each([
    ["head not ACTIVE", { visibilityState: "UNPUBLISHED" }],
    ["PAUSED", { visibilityState: "PAUSED" }],
    ["ARCHIVED", { visibilityState: "ARCHIVED" }],
    ["deleted", { deletionState: "deleted" }],
    ["deletedAt present", { deletedAt: new Date("2026-09-09T00:00:00.000Z") }],
    ["admin suppression", { adminSuppressionState: "SUPPRESSED" }],
    ["missing activePublicationId", { activePublicationId: null }],
  ])("suppresses %s", (_reason, override) => {
    expect(
      matchesPublicHeadFilter(filter, { ...eligibleHead, ...override })
    ).toBe(false)
  })

  it("skips an individually corrupt immutable publication instead of failing the whole public batch", async () => {
    const record = createServicePublicationRecordV2()
    const document = mapServicePublicationV2ToDocument(record)
    const corrupt = {
      ...document,
      snapshot: {
        ...document.snapshot,
        publicationSnapshotHash: `sha256:${"0".repeat(64)}`,
      },
    }
    const toArray = vi.fn(async () => [corrupt])
    const find = vi.fn(() => ({ toArray }))
    const repository = new ServicePublicationRepository({
      db: { collection: () => ({ find }) } as unknown as Db,
    })

    const result = await repository.findByPublicationIds(
      {
        requestId: "public-corrupt-test",
        correlationId: "public-corrupt-test",
        actorUserId: OWNER_ID,
        securityVersion: 0,
      },
      [PUBLICATION_ID]
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.size).toBe(0)
  })
})
