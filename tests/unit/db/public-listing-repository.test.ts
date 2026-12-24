import { Long, type Db } from "mongodb"
import { describe, expect, it } from "vitest"

import {
  PUBLIC_LISTING_INDEX_NAME,
  PublicListingRepository,
  buildPublicListingQueryPlan,
  mapPublicListingScanDocument,
} from "@/lib/db/repositories/public-listing.repository"

const TIME = new Date("2026-08-11T10:00:00.000Z")
const OLDER = new Date("2026-08-11T09:00:00.000Z")
const IDS = [
  "00000000-0000-4000-8000-000000000101",
  "00000000-0000-4000-8000-000000000102",
  "00000000-0000-4000-8000-000000000103",
] as const
const OWNERS = [
  "00000000-0000-4000-8000-000000000201",
  "00000000-0000-4000-8000-000000000202",
  "00000000-0000-4000-8000-000000000203",
] as const

function scanDocument(
  listingId: string,
  ownerUserId: string,
  publishedAt: Date = TIME
) {
  return {
    _id: listingId,
    schemaVersion: 1,
    ownerUserId,
    title: { en: "Vintage desk lamp", ar: "مصباح مكتب كلاسيكي" },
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
    publishedAt,
  }
}

type FindCapture = {
  collection: string
  filter: unknown
  options: unknown
  sort?: unknown
  limit?: number
}

function fakeDatabase(input: {
  listings: unknown[]
  users: unknown[]
  profiles: unknown[]
  failListings?: boolean
  listingError?: unknown
}) {
  const captures: FindCapture[] = []
  const db = {
    collection(name: string) {
      return {
        find(filter: unknown, options: unknown) {
          const capture: FindCapture = { collection: name, filter, options }
          captures.push(capture)
          const records =
            name === "listings"
              ? input.listings
              : name === "users"
                ? input.users
                : input.profiles
          const cursor = {
            sort(sort: unknown) {
              capture.sort = sort
              return cursor
            },
            limit(limit: number) {
              capture.limit = limit
              return cursor
            },
            async toArray() {
              if (name === "listings" && input.listingError) {
                throw input.listingError
              }
              if (name === "listings" && input.failListings) {
                throw new Error("mongo unavailable")
              }
              if (name === "listings") {
                const listingFilter = capture.filter as {
                  $or?: readonly [
                    { publishedAt: { $lt: Date } },
                    { publishedAt: Date; _id: { $gt: string } },
                  ]
                }
                const result = [...records]
                  .filter((value) => {
                    const row = value as ReturnType<typeof scanDocument>
                    if (
                      row.schemaVersion !== 1 ||
                      row.lifecycleState !== "PUBLISHED" ||
                      row.moderationState !== "APPROVED" ||
                      row.deletionState !== "active" ||
                      row.deletedAt !== null ||
                      row.taxonomyRelease.status !== "published" ||
                      !(row.publishedAt instanceof Date)
                    ) {
                      return false
                    }
                    const seek = listingFilter.$or
                    if (!seek) return true
                    const boundaryTime = seek[0].publishedAt.$lt
                    const boundaryId = seek[1]._id.$gt
                    return (
                      row.publishedAt < boundaryTime ||
                      (row.publishedAt.getTime() === boundaryTime.getTime() &&
                        row._id > boundaryId)
                    )
                  })
                  .sort((leftValue, rightValue) => {
                    const left = leftValue as ReturnType<typeof scanDocument>
                    const right = rightValue as ReturnType<typeof scanDocument>
                    return (
                      right.publishedAt.getTime() -
                        left.publishedAt.getTime() ||
                      left._id.localeCompare(right._id)
                    )
                  })
                return result.slice(0, capture.limit ?? result.length)
              }
              return records
            },
          }
          return cursor
        },
      }
    },
  } as unknown as Db
  return { db, captures }
}

const context = Object.freeze({
  requestId: "request-1",
  correlationId: "correlation-1",
})

describe("public Listing query plan", () => {
  it("is exact, newest-first, index-addressable, and bounded", () => {
    const plan = buildPublicListingQueryPlan({ mode: "newest" })
    expect(plan).toEqual({
      filter: {
        schemaVersion: 1,
        lifecycleState: "PUBLISHED",
        moderationState: "APPROVED",
        deletionState: "active",
        deletedAt: null,
        publishedAt: { $type: "date" },
        "taxonomyRelease.status": "published",
      },
      sort: { publishedAt: -1, _id: 1 },
      expectedIndexName: PUBLIC_LISTING_INDEX_NAME,
      limit: 20,
      fetchLimit: 21,
    })
    expect(
      buildPublicListingQueryPlan({ mode: "newest", limit: 50 })
    ).toMatchObject({ limit: 50, fetchLimit: 51 })
  })

  it("uses the stable publishedAt-desc/id-asc seek predicate", () => {
    const plan = buildPublicListingQueryPlan({
      mode: "newest",
      cursor: { publishedAt: TIME, listingId: IDS[1] },
      limit: 2,
    })
    expect(plan.filter.$or).toEqual([
      { publishedAt: { $lt: TIME } },
      { publishedAt: TIME, _id: { $gt: IDS[1] } },
    ])
  })

  it.each([0, 51, 1.5, Number.NaN])("rejects invalid limit %s", (limit) => {
    expect(() =>
      buildPublicListingQueryPlan({ mode: "newest", limit })
    ).toThrow()
  })

  it("rejects raw modes, filters, operators, and extra fields", () => {
    expect(() =>
      buildPublicListingQueryPlan({ mode: "$where" } as never)
    ).toThrow()
    expect(() =>
      buildPublicListingQueryPlan({
        mode: "newest",
        category: { $ne: null },
      } as never)
    ).toThrow()
  })
})

describe("PublicListingRepository", () => {
  it("performs one bounded scan plus live eligible-account/profile composition", async () => {
    const fake = fakeDatabase({
      listings: [
        scanDocument(IDS[0], OWNERS[0]),
        scanDocument(IDS[1], OWNERS[1]),
        scanDocument(IDS[2], OWNERS[2], OLDER),
      ],
      users: [{ _id: OWNERS[0] }],
      profiles: [{ userId: OWNERS[0], displayName: "Seller One" }],
    })
    const repository = new PublicListingRepository({ db: fake.db })
    const result = await repository.listPublicCandidates(context, {
      mode: "newest",
      limit: 2,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.items).toHaveLength(1)
    expect(result.value.items[0]).toMatchObject({
      listingId: IDS[0],
      amountMinor: BigInt(42_000),
      seller: { displayName: "Seller One" },
    })
    expect(result.value.nextSeek).toEqual({
      publishedAt: TIME,
      listingId: IDS[1],
    })
    expect(result.value.hasMore).toBe(true)

    const listingFind = fake.captures[0]!
    expect(listingFind.collection).toBe("listings")
    expect(listingFind.sort).toEqual({ publishedAt: -1, _id: 1 })
    expect(listingFind.limit).toBe(3)
    expect(listingFind.options).toMatchObject({ promoteLongs: false })
    expect(listingFind.options).not.toHaveProperty("hint")

    const userFind = fake.captures[1]!
    expect(userFind.filter).toMatchObject({
      accountState: "enabled",
      deletedAt: { $exists: false },
    })
    const profileFind = fake.captures[2]!
    expect(profileFind.filter).toMatchObject({ state: "active" })
    expect(profileFind.options).toMatchObject({
      projection: { _id: 0, userId: 1, displayName: 1 },
    })

    const serialized = JSON.stringify(result.value, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value
    )
    for (const forbidden of [
      "ownerUserId",
      "email",
      "phone",
      "address",
      "iban",
      "roles",
      "capabilities",
      "moderation",
      "payment",
      "refund",
      "settlement",
      "shipping",
      "upload",
      "bucket",
      "signedUrl",
    ]) {
      expect(serialized.toLowerCase()).not.toContain(forbidden.toLowerCase())
    }
  })

  it("advances past seller-ineligible rows without duplicates across pages", async () => {
    const fake = fakeDatabase({
      listings: [
        scanDocument(IDS[2], OWNERS[2], OLDER),
        scanDocument(IDS[0], OWNERS[0]),
        scanDocument(IDS[1], OWNERS[1]),
      ],
      users: [{ _id: OWNERS[0] }, { _id: OWNERS[2] }],
      profiles: [
        { userId: OWNERS[0], displayName: "Seller One" },
        { userId: OWNERS[2], displayName: "Seller Three" },
      ],
    })
    const repository = new PublicListingRepository({ db: fake.db })
    const first = await repository.listPublicCandidates(context, {
      mode: "newest",
      limit: 2,
    })
    expect(first.ok).toBe(true)
    if (!first.ok || !first.value.nextSeek) return

    const second = await repository.listPublicCandidates(context, {
      mode: "newest",
      cursor: first.value.nextSeek,
      limit: 2,
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return

    const ids = [
      ...first.value.items.map((item) => item.listingId),
      ...second.value.items.map((item) => item.listingId),
    ]
    expect(ids).toEqual([IDS[0], IDS[2]])
    expect(new Set(ids).size).toBe(ids.length)
    expect(second.value.nextSeek).toBeNull()
    expect(second.value.hasMore).toBe(false)
  })

  it("uses conservative scan continuation across empty public pages", async () => {
    const eligibleThenIneligible = fakeDatabase({
      listings: [
        scanDocument(IDS[0], OWNERS[0]),
        scanDocument(IDS[1], OWNERS[1], OLDER),
      ],
      users: [{ _id: OWNERS[0] }],
      profiles: [{ userId: OWNERS[0], displayName: "A" }],
    })
    const firstRepository = new PublicListingRepository({
      db: eligibleThenIneligible.db,
    })
    const first = await firstRepository.listPublicCandidates(context, {
      mode: "newest",
      limit: 1,
    })
    expect(first.ok).toBe(true)
    if (!first.ok || !first.value.nextSeek) return
    expect(first.value.items.map((item) => item.listingId)).toEqual([IDS[0]])
    expect(first.value.hasMore).toBe(true)

    const exhausted = await firstRepository.listPublicCandidates(context, {
      mode: "newest",
      cursor: first.value.nextSeek,
      limit: 1,
    })
    expect(exhausted.ok).toBe(true)
    if (!exhausted.ok) return
    expect(exhausted.value).toMatchObject({
      items: [],
      nextSeek: null,
      hasMore: false,
    })

    const ineligibleThenEligible = fakeDatabase({
      listings: [
        scanDocument(IDS[0], OWNERS[0]),
        scanDocument(IDS[1], OWNERS[1], OLDER),
      ],
      users: [{ _id: OWNERS[1] }],
      profiles: [{ userId: OWNERS[1], displayName: "س" }],
    })
    const secondRepository = new PublicListingRepository({
      db: ineligibleThenEligible.db,
    })
    const empty = await secondRepository.listPublicCandidates(context, {
      mode: "newest",
      limit: 1,
    })
    expect(empty.ok).toBe(true)
    if (!empty.ok || !empty.value.nextSeek) return
    expect(empty.value.items).toEqual([])
    expect(empty.value.hasMore).toBe(true)

    const resumed = await secondRepository.listPublicCandidates(context, {
      mode: "newest",
      cursor: empty.value.nextSeek,
      limit: 1,
    })
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) return
    expect(resumed.value.items.map((item) => item.listingId)).toEqual([IDS[1]])
    expect(resumed.value.hasMore).toBe(false)
  })

  it("fails malformed eligible documents and database errors closed", async () => {
    expect(() =>
      mapPublicListingScanDocument({
        ...scanDocument(IDS[0], OWNERS[0]),
        lifecycleState: "PAUSED",
      })
    ).toThrow()
    expect(() =>
      mapPublicListingScanDocument({
        ...scanDocument(IDS[0], OWNERS[0]),
        price: { amountMinor: 42_000, currency: "SAR" },
      })
    ).toThrow()

    const fake = fakeDatabase({
      listings: [],
      users: [],
      profiles: [],
      failListings: true,
    })
    const result = await new PublicListingRepository({
      db: fake.db,
    }).listPublicCandidates(context, { mode: "newest" })
    expect(result).toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: "Public Listing read is unavailable",
    })
  })

  it("denies missing or ambiguous active profiles", async () => {
    const fake = fakeDatabase({
      listings: [scanDocument(IDS[0], OWNERS[0])],
      users: [{ _id: OWNERS[0] }],
      profiles: [
        { userId: OWNERS[0], displayName: "Seller One" },
        { userId: OWNERS[0], displayName: "Duplicate Seller" },
      ],
    })
    const result = await new PublicListingRepository({
      db: fake.db,
    }).listPublicCandidates(context, { mode: "newest" })
    expect(result.ok && result.value.items).toEqual([])
  })

  it("rethrows Mongo transaction-control errors for an enclosing retry", async () => {
    const transactionError = {
      hasErrorLabel(label: string) {
        return label === "TransientTransactionError"
      },
    }
    const fake = fakeDatabase({
      listings: [],
      users: [],
      profiles: [],
      listingError: transactionError,
    })
    await expect(
      new PublicListingRepository({ db: fake.db }).listPublicCandidates(
        context,
        { mode: "newest" }
      )
    ).rejects.toBe(transactionError)
  })
})
