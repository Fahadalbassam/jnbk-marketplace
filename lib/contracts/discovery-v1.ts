import type { ListingCondition } from "@/lib/domain/shop/listing"

export const DISCOVERY_API_VERSION = "v1" as const
export const DISCOVERY_CURSOR_SCHEMA_VERSION = 1 as const
export const DISCOVERY_DEFAULT_LIMIT = 20 as const
export const DISCOVERY_MAX_LIMIT = 50 as const
export const DISCOVERY_SORT = "newest" as const
export const DISCOVERY_ALLOWED_QUERY_KEYS = Object.freeze([
  "kind",
  "locale",
  "sort",
  "cursor",
  "limit",
] as const)

export type DiscoveryLocaleV1 = "en" | "ar-SA"

export type PublicListingSellerV1 = Readonly<{
  displayName: string
  avatarUrl: null
}>

export type ListingCardV1 = Readonly<{
  listingId: string
  title: string
  amountMinor: number
  currency: "SAR"
  categoryKey: string
  condition: ListingCondition
  publishedAt: string
  seller: PublicListingSellerV1
  thumbnail: null
}>

export type DiscoveryQueryV1 = Readonly<{
  kind: "listing"
  locale: DiscoveryLocaleV1
  sort: typeof DISCOVERY_SORT
  cursor: string | null
  limit: number
}>

export type DiscoveryPageInfoV1 = Readonly<{
  nextCursor: string | null
  hasMore: boolean
}>

export type DiscoveryPageV1 = Readonly<{
  data: readonly ListingCardV1[]
  meta: Readonly<{
    apiVersion: typeof DISCOVERY_API_VERSION
    requestId: string
    serverTime: string
    page: DiscoveryPageInfoV1
  }>
}>
