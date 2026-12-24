import { Long } from "mongodb"
import { describe, expect, expectTypeOf, it } from "vitest"

import {
  canTransitionListingLifecycle,
  isListingPubliclyEligible,
  type ListingCondition,
  type ListingDeletionState,
  type ListingLifecycleState,
  type ListingModerationState,
} from "@/lib/domain/shop/listing"
import {
  mapListingDocumentToRecord,
  type ListingDocument,
} from "@/lib/db/repositories/listing-document"

const LISTING_ID = "00000000-0000-4000-8000-000000000101"
const OWNER_ID = "00000000-0000-4000-8000-000000000201"
const CREATED_AT = new Date("2026-08-11T09:00:00.000Z")
const PUBLISHED_AT = new Date("2026-08-11T10:00:00.000Z")
const UPDATED_AT = new Date("2026-08-11T11:00:00.000Z")

function validDocument() {
  return {
    _id: LISTING_ID,
    schemaVersion: 1,
    ownerUserId: OWNER_ID,
    title: {
      en: "Vintage desk lamp",
      ar: "مصباح مكتب كلاسيكي",
    },
    description: {
      en: "A carefully maintained desk lamp suitable for a quiet home office.",
      ar: "مصباح مكتب محافظ عليه بعناية ومناسب لمساحة عمل منزلية هادئة.",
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
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    version: 3,
  }
}

describe("ListingDocument", () => {
  it("types persisted state fields as the exact canonical enums", () => {
    expectTypeOf<
      ListingDocument["condition"]
    >().toEqualTypeOf<ListingCondition>()
    expectTypeOf<
      ListingDocument["lifecycleState"]
    >().toEqualTypeOf<ListingLifecycleState>()
    expectTypeOf<
      ListingDocument["moderationState"]
    >().toEqualTypeOf<ListingModerationState>()
    expectTypeOf<
      ListingDocument["deletionState"]
    >().toEqualTypeOf<ListingDeletionState>()
  })

  it("maps the exact canonical document without losing int64 precision", () => {
    const record = mapListingDocumentToRecord(validDocument())

    expect(record).toMatchObject({
      listingId: LISTING_ID,
      ownerUserId: OWNER_ID,
      schemaVersion: 1,
      condition: "used",
      lifecycleState: "PUBLISHED",
      moderationState: "APPROVED",
      deletionState: "active",
      version: 3,
    })
    expect(record.price).toEqual({
      amountMinor: BigInt(42_000),
      currency: "SAR",
    })
    expect(record.createdAt).not.toBe(CREATED_AT)
  })

  it.each([
    ["number", 42_000],
    ["float", 42_000.5],
    ["zero", Long.fromNumber(0)],
    ["negative", Long.fromNumber(-1)],
    [
      "unsafe JSON integer",
      Long.fromBigInt(BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1)),
    ],
  ])("rejects invalid %s money", (_label, amountMinor) => {
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        price: { amountMinor, currency: "SAR" },
      })
    ).toThrow()
  })

  it("rejects unsupported currency", () => {
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        price: { amountMinor: Long.fromNumber(1), currency: "USD" },
      })
    ).toThrow()
  })

  it.each([
    ["lifecycleState", "ACTIVE"],
    ["moderationState", "PENDING"],
    ["condition", "handmade"],
    ["condition", "pre-owned"],
    ["categoryKey", "bad category"],
    ["schemaVersion", 2],
    ["version", 0],
  ])("rejects invalid %s", (key, value) => {
    expect(() =>
      mapListingDocumentToRecord({ ...validDocument(), [key]: value })
    ).toThrow()
  })

  it("rejects non-canonical localized content and unsafe markup", () => {
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        title: { ...validDocument().title, en: "  Vintage desk lamp  " },
      })
    ).toThrow()
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        description: {
          ...validDocument().description,
          en: "javascript:alert(1) with enough unsafe text to exceed the minimum",
        },
      })
    ).toThrow()
  })

  it("rejects unsafe dynamic keys, prototypes, accessors, and symbols", () => {
    expect(() =>
      mapListingDocumentToRecord({ ...validDocument(), $where: "true" })
    ).toThrow()
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        title: { ...validDocument().title, "en.value": "unsafe" },
      })
    ).toThrow()

    const polluted = Object.create({ injected: true })
    Object.assign(polluted, validDocument())
    expect(() => mapListingDocumentToRecord(polluted)).toThrow()

    const accessor = validDocument()
    Object.defineProperty(accessor, "version", {
      enumerable: true,
      get: () => 3,
    })
    expect(() => mapListingDocumentToRecord(accessor)).toThrow()

    const withSymbol = validDocument() as Record<PropertyKey, unknown>
    withSymbol[Symbol("private")] = true
    expect(() => mapListingDocumentToRecord(withSymbol)).toThrow()
  })

  it("enforces lifecycle, deletion, and timestamp coherence", () => {
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        lifecycleState: "DRAFT",
      })
    ).toThrow()
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        lifecycleState: "PAUSED",
        publishedAt: null,
      })
    ).toThrow()
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        deletionState: "deleted",
        deletedAt: null,
      })
    ).toThrow()
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        publishedAt: new Date("2026-08-12T00:00:00.000Z"),
      })
    ).toThrow()
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        deletionState: "deleted",
        deletedAt: new Date("2026-08-11T09:30:00.000Z"),
      })
    ).toThrow()
    expect(() =>
      mapListingDocumentToRecord({
        ...validDocument(),
        deletionState: "deleted",
        deletedAt: PUBLISHED_AT,
      })
    ).not.toThrow()
  })
})

describe("Listing lifecycle and structural public eligibility", () => {
  it("locks the allowed lifecycle graph", () => {
    expect(canTransitionListingLifecycle("DRAFT", "PUBLISHED")).toBe(true)
    expect(canTransitionListingLifecycle("PUBLISHED", "PAUSED")).toBe(true)
    expect(canTransitionListingLifecycle("PAUSED", "PUBLISHED")).toBe(true)
    expect(canTransitionListingLifecycle("CLOSED", "PUBLISHED")).toBe(false)
    expect(canTransitionListingLifecycle("ARCHIVED", "PUBLISHED")).toBe(false)
  })

  it("admits only a published, approved, active, non-deleted, published-taxonomy row", () => {
    const eligible = {
      schemaVersion: 1,
      lifecycleState: "PUBLISHED",
      moderationState: "APPROVED",
      deletionState: "active",
      deletedAt: null,
      publishedAt: PUBLISHED_AT,
      taxonomyRelease: { status: "published" },
    }
    expect(isListingPubliclyEligible(eligible)).toBe(true)

    for (const patch of [
      { schemaVersion: 2 },
      { lifecycleState: "DRAFT" },
      { lifecycleState: "PAUSED" },
      { lifecycleState: "CLOSED" },
      { lifecycleState: "ARCHIVED" },
      { moderationState: "RESTRICTED" },
      { deletionState: "deleted" },
      { deletedAt: UPDATED_AT },
      { publishedAt: null },
      { taxonomyRelease: { status: "candidate" } },
    ]) {
      expect(isListingPubliclyEligible({ ...eligible, ...patch })).toBe(false)
    }
  })
})
