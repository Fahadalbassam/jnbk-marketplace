import type { TaxonomyReleaseStatus } from "@/lib/taxonomy/types"

export const LISTING_DOCUMENT_SCHEMA_VERSION = 1 as const

export const LISTING_LIFECYCLE_STATES = Object.freeze([
  "DRAFT",
  "PUBLISHED",
  "PAUSED",
  "CLOSED",
  "ARCHIVED",
] as const)

export const LISTING_MODERATION_STATES = Object.freeze([
  "APPROVED",
  "RESTRICTED",
] as const)

export const LISTING_CONDITIONS = Object.freeze([
  "new",
  "like_new",
  "used",
  "refurbished",
] as const)

export type ListingLifecycleState = (typeof LISTING_LIFECYCLE_STATES)[number]
export type ListingModerationState = (typeof LISTING_MODERATION_STATES)[number]
export type ListingCondition = (typeof LISTING_CONDITIONS)[number]
export type ListingDeletionState = "active" | "deleted"

export type ListingLocalizedText = Readonly<{
  en: string
  ar: string
}>

export type ListingPrice = Readonly<{
  amountMinor: bigint
  currency: "SAR"
}>

export type ListingTaxonomyRelease = Readonly<{
  id: string
  version: string
  status: TaxonomyReleaseStatus
}>

export type ListingRecord = Readonly<{
  listingId: string
  schemaVersion: typeof LISTING_DOCUMENT_SCHEMA_VERSION
  ownerUserId: string
  title: ListingLocalizedText
  description: ListingLocalizedText
  price: ListingPrice
  categoryKey: string
  taxonomyRelease: ListingTaxonomyRelease
  condition: ListingCondition
  lifecycleState: ListingLifecycleState
  moderationState: ListingModerationState
  deletionState: ListingDeletionState
  deletedAt: Date | null
  publishedAt: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ListingPublicEligibilityInput = Readonly<{
  schemaVersion: number
  lifecycleState: string
  moderationState: string
  deletionState: string
  deletedAt: Date | null
  publishedAt: Date | null
  taxonomyRelease: Readonly<{ status: string }>
}>

const ALLOWED_LISTING_TRANSITIONS: Readonly<
  Record<ListingLifecycleState, readonly ListingLifecycleState[]>
> = Object.freeze({
  DRAFT: Object.freeze(["PUBLISHED", "ARCHIVED"] as const),
  PUBLISHED: Object.freeze(["PAUSED", "CLOSED", "ARCHIVED"] as const),
  PAUSED: Object.freeze(["PUBLISHED", "CLOSED", "ARCHIVED"] as const),
  CLOSED: Object.freeze(["ARCHIVED"] as const),
  ARCHIVED: Object.freeze([] as const),
})

export function isListingLifecycleState(
  value: unknown
): value is ListingLifecycleState {
  return (
    typeof value === "string" &&
    (LISTING_LIFECYCLE_STATES as readonly string[]).includes(value)
  )
}

export function isListingModerationState(
  value: unknown
): value is ListingModerationState {
  return (
    typeof value === "string" &&
    (LISTING_MODERATION_STATES as readonly string[]).includes(value)
  )
}

export function isListingCondition(value: unknown): value is ListingCondition {
  return (
    typeof value === "string" &&
    (LISTING_CONDITIONS as readonly string[]).includes(value)
  )
}

export function canTransitionListingLifecycle(
  from: ListingLifecycleState,
  to: ListingLifecycleState
): boolean {
  return ALLOWED_LISTING_TRANSITIONS[from].includes(to)
}

/**
 * Structural listing eligibility only. Seller/account/profile authority is
 * intentionally resolved live by the public repository.
 */
export function isListingPubliclyEligible(
  listing: ListingPublicEligibilityInput
): boolean {
  return (
    listing.schemaVersion === LISTING_DOCUMENT_SCHEMA_VERSION &&
    listing.lifecycleState === "PUBLISHED" &&
    listing.moderationState === "APPROVED" &&
    listing.deletionState === "active" &&
    listing.deletedAt === null &&
    listing.publishedAt instanceof Date &&
    Number.isFinite(listing.publishedAt.getTime()) &&
    listing.taxonomyRelease.status === "published"
  )
}
