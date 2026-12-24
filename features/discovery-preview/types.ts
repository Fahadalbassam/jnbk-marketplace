import type {
  ListingCardData,
  ServiceCardData,
} from "@/components/jnbk/marketplace/card-contracts"

export type FeaturedPreviewState =
  | { status: "loading" }
  | {
      status: "ready"
      listings: readonly ListingCardData[]
      services: readonly ServiceCardData[]
    }
  | { status: "empty" }
  | { status: "error" }
