"use client"

import Link from "next/link"
import { Check, PackageOpen, ShoppingCart } from "lucide-react"

import {
  LEGACY_LISTING_MEDIA_RATIO,
  type ListingCardData,
} from "@/components/jnbk/marketplace/card-contracts"
import { MARKETPLACE_PRESS_FEEDBACK_CLASS } from "@/components/jnbk/marketplace/press-feedback"
import { AspectRatio } from "@/components/ui/aspect-ratio"
import { Button } from "@/components/ui/button"
import { useDiscoveryCart } from "@/features/discovery-cart/cart-provider"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

/**
 * Presentation maps directly to the legacy stacked ShopListingCard.
 * Its managed-cart, auth, wishlist, offer, and availability dependencies are
 * intentionally replaced by the bounded in-memory discovery basket.
 */
export function ListingCard({
  listing,
  dictionary,
  locale,
}: {
  listing: ListingCardData
  dictionary: Pick<
    Dictionary,
    "addToCart" | "inCart" | "priceReferenceLabel"
  >
  locale: Locale
}) {
  const { addItem, contains } = useDiscoveryCart()
  const isInCart = contains(listing.id)

  return (
    <article
      className="group flex h-full flex-col gap-3 rounded-[28px] bg-transparent p-1 transition-transform duration-200 hover:-translate-y-0.5"
      data-legacy-listing-source="pivot/trust-discovery-platform:app/shop/components/ShopListingCard.tsx"
      data-legacy-media-ratio="7:6"
      data-listing-outer-card="transparent"
    >
      <Link
        href={`/${locale}/shop/posts/${listing.id}`}
        className="flex flex-col gap-3 rounded-[22px] text-foreground no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
      >
        <AspectRatio
          ratio={LEGACY_LISTING_MEDIA_RATIO}
          role="img"
          aria-label={listing.mediaLabel}
          className="marketplace-card-subtle flex items-center justify-center overflow-hidden rounded-[22px] text-[var(--marketplace-muted-foreground)] ring-1 ring-[var(--marketplace-border)] transition-shadow duration-200"
        >
          <PackageOpen className="size-10" aria-hidden="true" />
        </AspectRatio>

        <div className="space-y-1 px-1">
          <h3 className="line-clamp-2 text-[15px] leading-5 font-semibold text-foreground">
            {listing.title}
          </h3>
          {listing.location ? (
            <p className="line-clamp-1 text-[13px] leading-5 text-muted-foreground">
              {listing.location}
            </p>
          ) : null}
        </div>
      </Link>

      <div className="mt-auto flex items-end justify-between gap-3 border-t border-border/50 px-1 pt-3">
        <p className="min-w-0 truncate text-sm font-semibold text-foreground">
          <span className="sr-only">{dictionary.priceReferenceLabel}: </span>
          {listing.priceReference}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={`marketplace-secondary-action relative h-11 w-11 shrink-0 rounded-full text-[var(--marketplace-card-foreground)] ${MARKETPLACE_PRESS_FEEDBACK_CLASS}`}
          disabled={isInCart}
          aria-label={isInCart ? dictionary.inCart : dictionary.addToCart}
          onClick={() => {
            if (!isInCart) {
              addItem(listing)
            }
          }}
        >
          <ShoppingCart aria-hidden="true" />
          {isInCart ? (
            <span className="absolute -end-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-foreground text-background">
              <Check className="size-2.5" aria-hidden="true" />
            </span>
          ) : null}
        </Button>
      </div>
    </article>
  )
}
