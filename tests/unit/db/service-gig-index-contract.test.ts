import { readFileSync } from "node:fs"
import path from "node:path"

import { Long } from "mongodb"
import { describe, expect, it } from "vitest"

import { ACTIVE_INDEX_MANIFEST, INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { buildServiceGigPublicQueryPlan } from "@/lib/db/repositories/service-gig.repository"
import {
  FIXED_TIME,
  PROVIDER_ID,
  SERVICE_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"

const expectedServiceIndexNames = [
  "uq_services_owner_create_key",
  "ix_services_owner_draft_updated",
  "ix_services_provider_visibility_updated",
  "uq_services_active_publication",
  "uq_services_pending_publication",
  "ix_services_public_published",
  "ix_services_public_category_published",
  "ix_services_public_skill_published",
  "ix_services_public_provider_published",
  "ix_services_public_currency_price",
  "ix_services_moderation_pending",
  "ix_services_purge_review",
]

const expectedNewRootIndexNames = [
  "uq_service_publications_service_revision",
  "uq_service_publications_source_version",
  "ix_service_publications_service_created",
  "ix_service_publications_owner_created",
  "ix_service_publications_provider_created",
  "ix_service_publications_disposition_submitted",
  "ix_client_briefs_buyer_state_updated",
  "uq_client_briefs_managed_checkout_v2",
  "ix_client_briefs_service_updated",
  "uq_client_briefs_buyer_create_key",
  "uq_client_briefs_workspace",
  "uq_client_brief_submissions_revision",
  "uq_client_brief_submissions_source_version",
  "ix_client_brief_submissions_publication_created",
]

const expectedExactIndexKeys = {
  uq_services_owner_create_key: {
    ownerUserId: 1,
    createIdempotencyKeyDigest: 1,
  },
  ix_services_owner_draft_updated: {
    ownerUserId: 1,
    draftState: 1,
    updatedAt: -1,
    _id: 1,
  },
  ix_services_provider_visibility_updated: {
    providerProfileId: 1,
    visibilityState: 1,
    updatedAt: -1,
    _id: 1,
  },
  uq_services_active_publication: { activePublicationId: 1 },
  uq_services_pending_publication: { pendingPublicationId: 1 },
  ix_services_public_published: {
    visibilityState: 1,
    adminSuppressionState: 1,
    activePublishedAt: -1,
    _id: 1,
  },
  ix_services_public_category_published: {
    visibilityState: 1,
    adminSuppressionState: 1,
    activeCategoryKey: 1,
    activePublishedAt: -1,
    _id: 1,
  },
  ix_services_public_skill_published: {
    visibilityState: 1,
    adminSuppressionState: 1,
    activeSkillIds: 1,
    activePublishedAt: -1,
    _id: 1,
  },
  ix_services_public_provider_published: {
    visibilityState: 1,
    adminSuppressionState: 1,
    providerProfileId: 1,
    activePublishedAt: -1,
    _id: 1,
  },
  ix_services_public_currency_price: {
    visibilityState: 1,
    adminSuppressionState: 1,
    activeCurrencyCode: 1,
    activeStartingPriceMinor: 1,
    _id: 1,
  },
  ix_services_moderation_pending: {
    moderationState: 1,
    moderationSubmittedAt: 1,
    _id: 1,
  },
  ix_services_purge_review: { deletionState: 1, purgeAfter: 1, _id: 1 },
  uq_service_publications_service_revision: { serviceId: 1, revision: 1 },
  uq_service_publications_source_version: {
    serviceId: 1,
    sourceDraftVersion: 1,
  },
  ix_service_publications_service_created: {
    serviceId: 1,
    revision: -1,
    createdAt: -1,
    _id: 1,
  },
  ix_service_publications_owner_created: {
    ownerUserId: 1,
    createdAt: -1,
    _id: 1,
  },
  ix_service_publications_provider_created: {
    providerProfileId: 1,
    createdAt: -1,
    _id: 1,
  },
  ix_service_publications_disposition_submitted: {
    dispositionState: 1,
    submittedAt: 1,
    _id: 1,
  },
  ix_client_briefs_buyer_state_updated: {
    buyerUserId: 1,
    state: 1,
    updatedAt: -1,
    _id: 1,
  },
  uq_client_briefs_managed_checkout_v2: { "binding.checkoutSessionId": 1 },
  ix_client_briefs_service_updated: {
    serviceId: 1,
    buyerUserId: 1,
    updatedAt: -1,
    _id: 1,
  },
  uq_client_briefs_buyer_create_key: {
    buyerUserId: 1,
    createIdempotencyKeyDigest: 1,
  },
  uq_client_briefs_workspace: { externalWorkspaceId: 1 },
  uq_client_brief_submissions_revision: { briefId: 1, revision: 1 },
  uq_client_brief_submissions_source_version: {
    briefId: 1,
    sourceHeadVersion: 1,
  },
  ix_client_brief_submissions_publication_created: {
    publicationId: 1,
    createdAt: -1,
    _id: 1,
  },
  uq_cases_open_service_publication: {
    targetType: 1,
    targetId: 1,
    openTargetSlot: 1,
  },
  ix_unsafe_command_idempotency_reconcile: {
    state: 1,
    reconcileAfter: 1,
    _id: 1,
  },
} as const

const expectedUniqueIndexes = new Set([
  "uq_services_owner_create_key",
  "uq_services_active_publication",
  "uq_services_pending_publication",
  "uq_service_publications_service_revision",
  "uq_service_publications_source_version",
  "uq_client_briefs_buyer_create_key",
  "uq_client_briefs_managed_checkout_v2",
  "uq_client_briefs_workspace",
  "uq_client_brief_submissions_revision",
  "uq_client_brief_submissions_source_version",
  "uq_cases_open_service_publication",
])

const publicPartialFilter = {
  visibilityState: "ACTIVE",
  adminSuppressionState: "NONE",
  activePublicationId: { $type: "string" },
} as const

const expectedPartialFilters: Readonly<Record<string, unknown>> = {
  uq_client_briefs_managed_checkout_v2: { schemaVersion: 2 },
  uq_services_active_publication: {
    activePublicationId: { $type: "string" },
  },
  uq_services_pending_publication: {
    pendingPublicationId: { $type: "string" },
  },
  ix_services_public_published: publicPartialFilter,
  ix_services_public_category_published: publicPartialFilter,
  ix_services_public_skill_published: publicPartialFilter,
  ix_services_public_provider_published: publicPartialFilter,
  ix_services_public_currency_price: {
    ...publicPartialFilter,
    activeCurrencyCode: { $type: "string" },
    activeStartingPriceMinor: { $type: "long" },
  },
  ix_services_moderation_pending: {
    moderationState: "PENDING",
    pendingPublicationId: { $type: "string" },
  },
  uq_client_briefs_workspace: {
    externalWorkspaceId: { $type: "string" },
  },
  uq_cases_open_service_publication: {
    targetType: "service_publication",
    openTargetSlot: "active",
  },
  ix_unsafe_command_idempotency_reconcile: {
    state: "UNCERTAIN_RECONCILIATION_REQUIRED",
  },
}

function manifestIndex(name: string) {
  const match = INDEX_MANIFEST.find((entry) => entry.name === name)
  if (!match) throw new Error(`Missing test index ${name}`)
  return match
}

describe("T2B2 exact index and query contract", () => {
  it("keeps persistence modules server-only and outside forbidden runtime layers", () => {
    const moduleNames = [
      "service-persistence.ts",
      "service-gig-document.ts",
      "service-gig-governance.repository.ts",
      "service-gig-transaction.ts",
      "service-gig.repository.ts",
      "service-publication-document.ts",
      "service-publication.repository.ts",
      "service-publication-fence-document.ts",
      "service-publication-fence.repository.ts",
      "client-brief-document.ts",
      "client-brief.repository.ts",
      "client-brief-submission-document.ts",
      "client-brief-submission.repository.ts",
    ]
    const forbiddenImports = [
      "@/app/",
      "@/components/",
      "@/features/",
      "@/lib/api/",
      "@/lib/uploads/",
      'from "next/',
      'from "react',
    ]

    for (const moduleName of moduleNames) {
      const source = readFileSync(
        path.join(process.cwd(), "lib", "db", "repositories", moduleName),
        "utf8"
      )
      expect(source.startsWith('import "server-only"')).toBe(true)
      for (const forbiddenImport of forbiddenImports) {
        expect(source).not.toContain(forbiddenImport)
      }
    }
  })

  it("pins the exact Service and new-root index sets", () => {
    expect(
      INDEX_MANIFEST.filter((entry) => entry.collection === "services").map(
        (entry) => entry.name
      )
    ).toEqual(expectedServiceIndexNames)
    expect(
      INDEX_MANIFEST.filter((entry) =>
        [
          "service_publications",
          "client_briefs",
          "client_brief_submissions",
        ].includes(entry.collection)
      ).map((entry) => entry.name)
    ).toEqual(expectedNewRootIndexNames)
    expect(
      INDEX_MANIFEST.some(
        (entry) => entry.name === "ix_services_owner_state_updated"
      )
    ).toBe(false)
    expect(
      INDEX_MANIFEST.some(
        (entry) => entry.name === "ix_services_public_category_sort"
      )
    ).toBe(false)
    expect(
      INDEX_MANIFEST.some(
        (entry) => entry.name === "ix_services_public_delivery_sort"
      )
    ).toBe(false)
    expect(
      INDEX_MANIFEST.filter(
        (entry) => entry.collection === "service_publication_fences"
      )
    ).toEqual([])
  })

  it("pins key order, uniqueness and partial predicates", () => {
    for (const [name, keys] of Object.entries(expectedExactIndexKeys)) {
      const actual = manifestIndex(name)
      expect(Object.keys(actual.keys), `${name} key order`).toEqual(
        Object.keys(keys)
      )
      expect(actual.keys, `${name} key values`).toEqual(keys)
      expect(actual.unique, `${name} uniqueness`).toBe(
        expectedUniqueIndexes.has(name) ? true : undefined
      )
      expect(
        actual.partialFilterExpression,
        `${name} partial predicate`
      ).toEqual(expectedPartialFilters[name])
    }
  })

  it("reserves managed requirements uniqueness without activating it", () => {
    expect(
      manifestIndex("uq_client_briefs_managed_checkout_v2").reservedInactive
    ).toBe(true)
    expect(
      ACTIVE_INDEX_MANIFEST.some(
        (entry) => entry.name === "uq_client_briefs_managed_checkout_v2"
      )
    ).toBe(false)
  })

  it("adds no Service TTL or sparse index and keeps names globally unique", () => {
    const scoped = INDEX_MANIFEST.filter((entry) =>
      [
        "services",
        "service_publications",
        "client_briefs",
        "client_brief_submissions",
        "moderation_cases",
        "unsafe_command_idempotency",
      ].includes(entry.collection)
    ).filter(
      (entry) =>
        ![
          "ttl_unsafe_command_idempotency_purge",
          "ttl_managed_unsafe_command_idempotency_retention",
        ].includes(entry.name)
    )
    expect(
      scoped.every((entry) => entry.expireAfterSeconds === undefined)
    ).toBe(true)
    expect(scoped.every((entry) => entry.sparse === undefined)).toBe(true)
    expect(new Set(INDEX_MANIFEST.map((entry) => entry.name)).size).toBe(
      INDEX_MANIFEST.length
    )
  })

  it("builds exact filters for only the five closed public query modes", () => {
    const newest = buildServiceGigPublicQueryPlan({ mode: "newest" })
    const category = buildServiceGigPublicQueryPlan({
      mode: "category-newest",
      categoryKey: "programming-tech.website-development",
      cursor: { activePublishedAt: FIXED_TIME, serviceId: SERVICE_ID },
    })
    const skill = buildServiceGigPublicQueryPlan({
      mode: "skill-newest",
      skillId: "web-development",
    })
    const provider = buildServiceGigPublicQueryPlan({
      mode: "provider-newest",
      providerProfileId: PROVIDER_ID,
    })
    const price = buildServiceGigPublicQueryPlan({
      mode: "price",
      currencyCode: "SAR",
      direction: "asc",
      minimumMinor: BigInt(1),
      maximumMinor: BigInt(500_000),
    })
    const priceUnbounded = buildServiceGigPublicQueryPlan({
      mode: "price",
      currencyCode: "SAR",
      direction: "desc",
    })
    const priceMinimum = buildServiceGigPublicQueryPlan({
      mode: "price",
      currencyCode: "SAR",
      direction: "asc",
      minimumMinor: BigInt(100),
    })
    const priceMaximum = buildServiceGigPublicQueryPlan({
      mode: "price",
      currencyCode: "SAR",
      direction: "asc",
      maximumMinor: BigInt(500),
    })

    expect([
      newest.hint,
      category.hint,
      skill.hint,
      provider.hint,
      price.hint,
    ]).toEqual([
      "ix_services_public_published",
      "ix_services_public_category_published",
      "ix_services_public_skill_published",
      "ix_services_public_provider_published",
      "ix_services_public_currency_price",
    ])
    const baseFilter = {
      visibilityState: "ACTIVE",
      adminSuppressionState: "NONE",
      activePublicationId: { $type: "string" },
      deletionState: "active",
      deletedAt: null,
    }
    expect(newest.filter).toEqual(baseFilter)
    expect(category.filter).toEqual({
      ...baseFilter,
      activeCategoryKey: "programming-tech.website-development",
      $or: [
        { activePublishedAt: { $lt: FIXED_TIME } },
        { activePublishedAt: FIXED_TIME, _id: { $gt: SERVICE_ID } },
      ],
    })
    expect(skill.filter).toEqual({
      ...baseFilter,
      activeSkillIds: "web-development",
    })
    expect(provider.filter).toEqual({
      ...baseFilter,
      providerProfileId: PROVIDER_ID,
    })
    expect(price.filter).toEqual({
      ...baseFilter,
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: {
        $gte: Long.fromInt(1),
        $lte: Long.fromInt(500_000),
      },
    })
    expect(priceUnbounded.filter).toEqual({
      ...baseFilter,
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: {
        $gte: Long.MIN_VALUE,
        $lte: Long.MAX_VALUE,
      },
    })
    expect(priceMinimum.filter).toEqual({
      ...baseFilter,
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: {
        $gte: Long.fromInt(100),
        $lte: Long.MAX_VALUE,
      },
    })
    expect(priceMaximum.filter).toEqual({
      ...baseFilter,
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: {
        $gte: Long.MIN_VALUE,
        $lte: Long.fromInt(500),
      },
    })
    expect(newest.sort).toEqual({ activePublishedAt: -1, _id: 1 })
    expect(price.sort).toEqual({ activeStartingPriceMinor: 1, _id: 1 })
    expect(priceUnbounded.sort).toEqual({
      activeStartingPriceMinor: -1,
      _id: -1,
    })
    expect(newest.limit).toBe(20)
    expect(
      buildServiceGigPublicQueryPlan({ mode: "newest", limit: 50 }).limit
    ).toBe(50)
    expect(() =>
      buildServiceGigPublicQueryPlan({ mode: "newest", limit: 51 })
    ).toThrow()
    expect(() =>
      buildServiceGigPublicQueryPlan({
        mode: "price",
        currencyCode: "sar",
        direction: "asc",
      })
    ).toThrow()
    expect(() =>
      buildServiceGigPublicQueryPlan({ mode: "forged" } as never)
    ).toThrow()
  })
})
