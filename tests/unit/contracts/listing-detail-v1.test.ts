import { describe, expect, it } from "vitest"

import {
  LISTING_DETAIL_ALLOWED_QUERY_KEYS,
  type ListingDetailV1,
} from "@/lib/contracts/listing-detail-v1"

describe("ListingDetailV1 contract", () => {
  it("locks the exact mobile-consumable public projection", () => {
    const detail: ListingDetailV1 = {
      listingId: "00000000-0000-4000-8000-000000000101",
      title: "Vintage desk lamp",
      description:
        "A carefully maintained vintage desk lamp for a quiet study.",
      amountMinor: 42_000,
      currency: "SAR",
      categoryKey: "desk-accessories",
      condition: "used",
      publishedAt: "2026-08-11T10:00:00.000Z",
      updatedAt: "2026-08-11T11:00:00.000Z",
      version: 3,
      seller: { displayName: "Seller One", avatarUrl: null },
      media: [],
    }

    expect(Object.keys(detail)).toEqual([
      "listingId",
      "title",
      "description",
      "amountMinor",
      "currency",
      "categoryKey",
      "condition",
      "publishedAt",
      "updatedAt",
      "version",
      "seller",
      "media",
    ])
    expect(LISTING_DETAIL_ALLOWED_QUERY_KEYS).toEqual(["locale"])
    expect(Number.isSafeInteger(detail.amountMinor)).toBe(true)
    expect(Number.isSafeInteger(detail.version)).toBe(true)
    expect(new Date(detail.publishedAt).toISOString()).toBe(detail.publishedAt)
    expect(new Date(detail.updatedAt).toISOString()).toBe(detail.updatedAt)
    expect(detail.seller).toEqual({
      displayName: "Seller One",
      avatarUrl: null,
    })
    expect(detail.media).toEqual([])
  })
})
