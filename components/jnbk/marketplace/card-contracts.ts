import type { DiscoveryCartItem } from "@/features/discovery-cart/types"

/** Reused from legacy `ShopListingCard` stack media. */
export const LEGACY_LISTING_MEDIA_RATIO = 7 / 6

/** Reused from legacy `ServiceDiscoveryTile` default media. */
export const LEGACY_SERVICE_MEDIA_RATIO = 6 / 5

export type ListingCardData = DiscoveryCartItem & {
  mediaLabel: string
}

export type ServiceCardData = {
  id: string
  providerId: string
  title: string
  category: string
  providerName: string
  priceReference: string
  mediaLabel: string
  imageUrl?: string
  imageAlt?: string | null
}
