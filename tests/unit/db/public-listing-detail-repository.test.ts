import { Long, type Db } from "mongodb"
import { describe, expect, it } from "vitest"

import {
  PUBLIC_LISTING_DETAIL_PROJECTION,
  PublicListingRepository,
  mapPublicListingDetailDocument,
} from "@/lib/db/repositories/public-listing.repository"

const LISTING_ID = "00000000-0000-4000-8000-000000000101"
const OWNER_ID = "00000000-0000-4000-8000-000000000201"
const PUBLISHED_AT = new Date("2026-08-11T10:00:00.000Z")
const UPDATED_AT = new Date("2026-08-11T11:00:00.000Z")

function listing(overrides: Record<string, unknown> = {}) {
  return {
    _id: LISTING_ID,
    schemaVersion: 1,
    ownerUserId: OWNER_ID,
    title: { en: "Vintage desk lamp", ar: "مصباح مكتب كلاسيكي" },
    description: {
      en: "A carefully maintained vintage desk lamp for a quiet study.",
      ar: "مصباح مكتب كلاسيكي محافظ عليه بعناية ومناسب لمساحة دراسة هادئة.",
    },
    price: { amountMinor: Long.fromNumber(42_000), currency: "SAR" },
    categoryKey: "desk-accessories",
    taxonomyRelease: {
      id: "shop-taxonomy-release-1",
      version: "1.0.0",
      status: "published",
    },
    condition: "used",
    lifecycleState: "PUBLISHED",
    moderationState: "APPROVED",
    deletionState: "active",
    deletedAt: null,
    publishedAt: PUBLISHED_AT,
    updatedAt: UPDATED_AT,
    version: 3,
    ...overrides,
  }
}

type Capture = Readonly<{
  collection: string
  operation: "findOne" | "find"
  filter: unknown
  options: unknown
}>

function structurallyEligible(value: ReturnType<typeof listing>): boolean {
  return (
    value.schemaVersion === 1 &&
    value.lifecycleState === "PUBLISHED" &&
    value.moderationState === "APPROVED" &&
    value.deletionState === "active" &&
    value.deletedAt === null &&
    value.publishedAt instanceof Date &&
    value.taxonomyRelease.status === "published"
  )
}

function fakeDatabase(input: {
  listing?: ReturnType<typeof listing> | null
  user?: unknown | null
  profiles?: unknown[]
  throwListing?: unknown
}) {
  const captures: Capture[] = []
  const db = {
    collection(name: string) {
      return {
        async findOne(filter: unknown, options: unknown) {
          captures.push({
            collection: name,
            operation: "findOne",
            filter,
            options,
          })
          if (name === "listings") {
            if (input.throwListing) throw input.throwListing
            const row = input.listing === undefined ? listing() : input.listing
            return row && structurallyEligible(row) ? row : null
          }
          return input.user === undefined ? { _id: OWNER_ID } : input.user
        },
        find(filter: unknown, options: unknown) {
          captures.push({
            collection: name,
            operation: "find",
            filter,
            options,
          })
          let limitValue = 0
          return {
            limit(value: number) {
              limitValue = value
              return this
            },
            async toArray() {
              expect(limitValue).toBe(2)
              return (
                input.profiles ?? [
                  { userId: OWNER_ID, displayName: "Seller One" },
                ]
              )
            },
          }
        },
      }
    },
  } as unknown as Db
  return { db, captures }
}

const context = Object.freeze({
  requestId: "request-detail-1",
  correlationId: "correlation-detail-1",
})

describe("PublicListingRepository detail lookup", () => {
  it("uses a strict id, explicit projection, and minimal live seller composition", async () => {
    const fake = fakeDatabase({})
    const result = await new PublicListingRepository({
      db: fake.db,
    }).findPublicDetailByListingId(context, LISTING_ID)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value).toEqual({
      listingId: LISTING_ID,
      title: { en: "Vintage desk lamp", ar: "مصباح مكتب كلاسيكي" },
      description: {
        en: "A carefully maintained vintage desk lamp for a quiet study.",
        ar: "مصباح مكتب كلاسيكي محافظ عليه بعناية ومناسب لمساحة دراسة هادئة.",
      },
      amountMinor: BigInt(42_000),
      currency: "SAR",
      categoryKey: "desk-accessories",
      taxonomyRelease: {
        id: "shop-taxonomy-release-1",
        version: "1.0.0",
        status: "published",
      },
      condition: "used",
      publishedAt: PUBLISHED_AT,
      updatedAt: UPDATED_AT,
      version: 3,
      seller: { displayName: "Seller One" },
    })

    expect(fake.captures[0]).toMatchObject({
      collection: "listings",
      operation: "findOne",
      filter: {
        _id: LISTING_ID,
        schemaVersion: 1,
        lifecycleState: "PUBLISHED",
        moderationState: "APPROVED",
        deletionState: "active",
        deletedAt: null,
        publishedAt: { $type: "date" },
        "taxonomyRelease.status": "published",
      },
      options: {
        projection: PUBLIC_LISTING_DETAIL_PROJECTION,
        promoteLongs: false,
      },
    })
    expect(fake.captures[1]).toMatchObject({
      collection: "users",
      filter: {
        _id: OWNER_ID,
        accountState: "enabled",
        deletedAt: { $exists: false },
      },
      options: { projection: { _id: 1 } },
    })
    expect(fake.captures[2]).toMatchObject({
      collection: "profiles",
      filter: { userId: OWNER_ID, state: "active" },
      options: { projection: { _id: 0, userId: 1, displayName: 1 } },
    })

    const wire = JSON.stringify(result.value, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value
    ).toLowerCase()
    for (const forbidden of [
      "owneruserid",
      "email",
      "phone",
      "address",
      "iban",
      "roles",
      "capabilities",
      "moderation",
      "deletion",
      "payment",
      "refund",
      "settlement",
      "shipping",
      "storage",
      "r2",
      "upload",
      "scan",
    ]) {
      expect(wire).not.toContain(forbidden)
    }
  })

  it.each([
    ["draft", { lifecycleState: "DRAFT", publishedAt: null }],
    ["paused", { lifecycleState: "PAUSED" }],
    ["closed", { lifecycleState: "CLOSED" }],
    ["archived", { lifecycleState: "ARCHIVED" }],
    ["restricted", { moderationState: "RESTRICTED" }],
    ["deleted", { deletionState: "deleted", deletedAt: UPDATED_AT }],
    [
      "candidate taxonomy",
      {
        taxonomyRelease: {
          id: "shop-taxonomy-release-1",
          version: "1.0.0",
          status: "candidate",
        },
      },
    ],
  ])("returns public absence for %s listings", async (_label, overrides) => {
    const fake = fakeDatabase({ listing: listing(overrides) })
    const result = await new PublicListingRepository({
      db: fake.db,
    }).findPublicDetailByListingId(context, LISTING_ID)
    expect(result).toEqual({ ok: true, value: null })
    expect(fake.captures).toHaveLength(1)
  })

  it.each([
    ["disabled or deleted seller", null, undefined],
    ["zero active profiles", { _id: OWNER_ID }, []],
    [
      "duplicate active profiles",
      { _id: OWNER_ID },
      [
        { userId: OWNER_ID, displayName: "Seller One" },
        { userId: OWNER_ID, displayName: "Seller Duplicate" },
      ],
    ],
  ])("returns public absence for %s", async (_label, user, profiles) => {
    const fake = fakeDatabase({ user, profiles })
    const result = await new PublicListingRepository({
      db: fake.db,
    }).findPublicDetailByListingId(context, LISTING_ID)
    expect(result).toEqual({ ok: true, value: null })
  })

  it("rejects non-lowercase UUIDs without a database read", async () => {
    const fake = fakeDatabase({})
    const result = await new PublicListingRepository({
      db: fake.db,
    }).findPublicDetailByListingId(
      context,
      "A0000000-0000-4000-8000-000000000101"
    )
    expect(result).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(fake.captures).toEqual([])
  })

  it("fails malformed persistence and database errors closed", async () => {
    expect(() =>
      mapPublicListingDetailDocument(
        listing({ version: Number.MAX_SAFE_INTEGER + 1 })
      )
    ).toThrow()

    const fake = fakeDatabase({ throwListing: new Error("mongo unavailable") })
    const result = await new PublicListingRepository({
      db: fake.db,
    }).findPublicDetailByListingId(context, LISTING_ID)
    expect(result).toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: "Public Listing detail read is unavailable",
    })
  })
})
