import Link from "next/link"
import { MapPin, PackageOpen, UserRound } from "lucide-react"

import {
  MarketplaceDetailCard,
  MarketplaceDetailShell,
  MarketplaceSidebarCard,
} from "@/components/jnbk/marketplace/detail-shell"
import { ListingDetailCartAction } from "@/components/jnbk/marketplace/listing-detail-cart-action"
import { LEGACY_LISTING_MEDIA_RATIO } from "@/components/jnbk/marketplace/card-contracts"
import { AspectRatio } from "@/components/ui/aspect-ratio"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { buttonVariants } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import type { ListingDetailData } from "@/features/discovery-preview/detail-fixtures"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

export function ListingDetail({
  listing,
  locale,
  dictionary,
}: {
  listing: ListingDetailData
  locale: Locale
  dictionary: Dictionary
}) {
  const sellerInitial = listing.sellerName.trim().slice(0, 1).toUpperCase()

  return (
    <MarketplaceDetailShell
      locale={locale}
      dictionary={dictionary}
      parent="shop"
      currentTitle={listing.title}
      main={
        <>
          <MarketplaceDetailCard className="overflow-hidden">
            <AspectRatio
              ratio={LEGACY_LISTING_MEDIA_RATIO}
              role="img"
              aria-label={listing.mediaLabel}
              className="marketplace-inset flex items-center justify-center overflow-hidden rounded-xl"
              data-detail-media=""
            >
              <PackageOpen className="size-14" aria-hidden="true" />
            </AspectRatio>
          </MarketplaceDetailCard>

          <MarketplaceDetailCard className="space-y-4">
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">
                {listing.category}
              </p>
              <h1 className="text-2xl leading-tight font-semibold tracking-tight text-[var(--marketplace-card-foreground)] sm:text-3xl">
                {listing.title}
              </h1>
              {listing.location ? (
                <p className="flex items-center gap-2 text-sm text-[var(--marketplace-muted-foreground)]">
                  <MapPin className="size-4 shrink-0" aria-hidden="true" />
                  {listing.location}
                </p>
              ) : null}
            </div>
            <Separator className="bg-[var(--marketplace-border)]" />
            <div className="space-y-2">
              <h2 className="text-base font-semibold">
                {dictionary.shopDetailOverviewTitle}
              </h2>
              <p className="text-sm leading-6 text-[var(--marketplace-muted-foreground)]">
                {listing.description}
              </p>
            </div>
          </MarketplaceDetailCard>

          <MarketplaceDetailCard className="space-y-4">
            <h2 className="text-base font-semibold">
              {dictionary.shopDetailItemDetailsTitle}
            </h2>
            <dl className="divide-y divide-[var(--marketplace-border)]">
              {listing.itemDetails.map((detail) => (
                <div
                  key={detail.label}
                  className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(8rem,0.38fr)_1fr] sm:gap-5"
                >
                  <dt className="text-sm text-[var(--marketplace-muted-foreground)]">
                    {detail.label}
                  </dt>
                  <dd className="text-sm font-medium">{detail.value}</dd>
                </div>
              ))}
            </dl>
          </MarketplaceDetailCard>

          <MarketplaceDetailCard className="space-y-4">
            <h2 className="text-base font-semibold">
              {dictionary.shopDetailSellerTitle}
            </h2>
            <div className="flex items-center gap-3">
              <Avatar size="lg">
                <AvatarFallback>{sellerInitial}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {listing.sellerName}
                </p>
                <p className="text-sm text-[var(--marketplace-muted-foreground)]">
                  {listing.location}
                </p>
              </div>
            </div>
          </MarketplaceDetailCard>
        </>
      }
      sidebar={
        <>
          <MarketplaceSidebarCard className="space-y-5">
            <div className="space-y-2">
              <p className="text-sm text-[var(--marketplace-muted-foreground)]">
                {dictionary.priceReferenceLabel}
              </p>
              <p className="text-2xl font-semibold tracking-tight">
                {listing.priceReference}
              </p>
            </div>
            <Separator className="bg-[var(--marketplace-border)]" />
            <ListingDetailCartAction
              listing={listing}
              locale={locale}
              dictionary={dictionary}
            />
            <Link
              href={`/${locale}/shop`}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "marketplace-secondary-action min-h-11 w-full rounded-full px-5 no-underline"
              )}
            >
              {dictionary.backToShop}
            </Link>
          </MarketplaceSidebarCard>

          <MarketplaceSidebarCard className="space-y-3">
            <div className="flex items-center gap-2">
              <UserRound className="size-4" aria-hidden="true" />
              <h2 className="text-sm font-semibold">
                {dictionary.directArrangementTitle}
              </h2>
            </div>
            <p className="text-sm leading-6 text-[var(--marketplace-muted-foreground)]">
              {dictionary.shopDirectArrangementGuidance}
            </p>
          </MarketplaceSidebarCard>
        </>
      }
    />
  )
}
