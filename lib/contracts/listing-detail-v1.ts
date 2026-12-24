import type { ListingCondition } from "@/lib/domain/shop/listing"

export const LISTING_DETAIL_ALLOWED_QUERY_KEYS = Object.freeze([
  "locale",
] as const)

export type ListingDetailLocaleV1 = "en" | "ar-SA"

export type ListingDetailV1 = Readonly<{
  listingId: string
  title: string
  description: string
  amountMinor: number
  currency: "SAR"
  categoryKey: string
  condition: ListingCondition
  publishedAt: string
  updatedAt: string
  version: number
  seller: Readonly<{
    displayName: string
    avatarUrl: null
  }>
  /** Empty until governed public Listing media delivery is established. */
  media: readonly never[]
}>
