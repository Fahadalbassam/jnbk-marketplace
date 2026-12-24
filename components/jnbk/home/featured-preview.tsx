import { AlertCircle } from "lucide-react"

import { ListingCard } from "@/components/jnbk/marketplace/listing-card"
import { ServiceCard } from "@/components/jnbk/marketplace/service-card"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import type { FeaturedPreviewState } from "@/features/discovery-preview/types"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

const FEATURED_GRID_CLASS =
  "grid grid-flow-col auto-cols-[calc(100%-2.75rem)] gap-4 overflow-x-auto overflow-y-visible overscroll-x-contain pb-3 [contain:inline-size] [scroll-snap-type:x_mandatory] min-[768px]:grid-flow-row min-[768px]:grid-cols-3 min-[768px]:overflow-visible min-[768px]:pb-0 min-[1024px]:grid-cols-4 min-[1360px]:grid-cols-5"

function PreviewSkeletons({
  label,
  kind,
}: {
  label: string
  kind: "listing" | "service"
}) {
  return (
    <div
      className={FEATURED_GRID_CLASS}
      aria-label={label}
      aria-busy="true"
      data-featured-grid={`loading-${kind}s`}
    >
      {Array.from({ length: 5 }, (_, index) => (
        <div
          key={index}
          className="min-w-0 snap-start space-y-3 bg-transparent p-1"
        >
          <Skeleton
            className={
              kind === "listing"
                ? "aspect-[7/6] w-full rounded-[22px]"
                : "aspect-[6/5] w-full rounded-[22px]"
            }
          />
          {kind === "listing" ? (
            <>
              <Skeleton className="h-5 w-4/5" />
              <Skeleton className="h-4 w-2/5" />
              <div className="flex items-center justify-between gap-3 border-t border-border/50 pt-3">
                <Skeleton className="h-5 w-24" />
                <Skeleton className="size-11 rounded-full" />
              </div>
            </>
          ) : (
            <>
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-5 w-4/5" />
              <Skeleton className="h-5 w-2/3" />
              <div className="border-t border-border/50 pt-3">
                <Skeleton className="h-5 w-24" />
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  )
}

function SectionHeading({ title }: { title: string }) {
  return <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
}

export function FeaturedPreviewSections({
  state,
  dictionary,
  locale,
}: {
  state: FeaturedPreviewState
  dictionary: Dictionary
  locale: Locale
}) {
  if (state.status === "empty") {
    return null
  }

  if (state.status === "error") {
    return (
      <section className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <Alert variant="destructive" className="px-4 py-4">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>{dictionary.previewErrorTitle}</AlertTitle>
          <AlertDescription>
            {dictionary.previewErrorDescription}
          </AlertDescription>
        </Alert>
      </section>
    )
  }

  if (state.status === "loading") {
    return (
      <div className="mx-auto w-full max-w-7xl space-y-14 px-4 py-10 sm:px-6 lg:px-8">
        <section className="space-y-5">
          <SectionHeading title={dictionary.featuredListingsTitle} />
          <PreviewSkeletons
            label={dictionary.previewListingsLoadingLabel}
            kind="listing"
          />
        </section>
        <section className="space-y-5">
          <SectionHeading title={dictionary.featuredServicesTitle} />
          <PreviewSkeletons
            label={dictionary.previewServicesLoadingLabel}
            kind="service"
          />
        </section>
      </div>
    )
  }

  if (state.listings.length === 0 && state.services.length === 0) {
    return null
  }

  const listingDictionary = {
    addToCart: dictionary.addToCart,
    inCart: dictionary.inCart,
    priceReferenceLabel: dictionary.priceReferenceLabel,
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-14 px-4 py-12 sm:px-6 lg:px-8">
      {state.listings.length > 0 ? (
        <section
          aria-labelledby="featured-listings-heading"
          className="space-y-5"
        >
          <h2
            id="featured-listings-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            {dictionary.featuredListingsTitle}
          </h2>
          <div className={FEATURED_GRID_CLASS} data-featured-grid="listings">
            {state.listings.map((listing) => (
              <div
                key={listing.id}
                className="min-w-0 snap-start"
                data-featured-card="listing"
              >
                <ListingCard
                  listing={listing}
                  dictionary={listingDictionary}
                  locale={locale}
                />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {state.services.length > 0 ? (
        <section
          aria-labelledby="featured-services-heading"
          className="space-y-5"
        >
          <h2
            id="featured-services-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            {dictionary.featuredServicesTitle}
          </h2>
          <div className={FEATURED_GRID_CLASS} data-featured-grid="services">
            {state.services.map((service) => (
              <div
                key={service.id}
                className="min-w-0 snap-start"
                data-featured-card="service"
              >
                <ServiceCard
                  service={service}
                  dictionary={dictionary}
                  locale={locale}
                />
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
