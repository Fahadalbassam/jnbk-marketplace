"use client"

import Link from "next/link"
import { Check, ShoppingCart } from "lucide-react"

import { MARKETPLACE_PRESS_FEEDBACK_CLASS } from "@/components/jnbk/marketplace/press-feedback"
import { Button, buttonVariants } from "@/components/ui/button"
import { useDiscoveryCart } from "@/features/discovery-cart/cart-provider"
import type { ListingDetailData } from "@/features/discovery-preview/detail-fixtures"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

export function ListingDetailCartAction({
  listing,
  locale,
  dictionary,
}: {
  listing: ListingDetailData
  locale: Locale
  dictionary: Dictionary
}) {
  const { addItem, contains } = useDiscoveryCart()
  const isInCart = contains(listing.id)

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        size="icon"
        className={cn(
          "marketplace-primary-action size-12 rounded-full",
          MARKETPLACE_PRESS_FEEDBACK_CLASS
        )}
        disabled={isInCart}
        aria-label={isInCart ? dictionary.inCart : dictionary.addToCart}
        data-detail-cart-action=""
        onClick={() => {
          if (!isInCart) {
            addItem({
              id: listing.id,
              title: listing.title,
              priceReference: listing.priceReference,
              location: listing.location,
              category: listing.category,
            })
          }
        }}
      >
        {isInCart ? (
          <Check aria-hidden="true" />
        ) : (
          <ShoppingCart aria-hidden="true" />
        )}
      </Button>

      {isInCart ? (
        <Link
          href={`/${locale}/cart`}
          className={cn(
            buttonVariants({ variant: "outline", size: "lg" }),
            "marketplace-secondary-action min-h-11 rounded-full px-5 no-underline"
          )}
        >
          {dictionary.viewCart}
        </Link>
      ) : null}
    </div>
  )
}
