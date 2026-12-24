import { ListingCard } from "@/components/jnbk/marketplace/listing-card"
import { ServiceCard } from "@/components/jnbk/marketplace/service-card"
import { ProviderCard } from "@/components/jnbk/browse/provider-card"
import { getBrowseCopy } from "@/features/discovery-browse/copy"
import type { RecommendationSelection } from "@/features/recommendations/provider"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

export function RecommendedForYou({
  locale,
  dictionary,
  selection,
}: {
  locale: Locale
  dictionary: Dictionary
  selection: RecommendationSelection
}) {
  const copy = getBrowseCopy(locale)
  const listingDictionary = {
    addToCart: dictionary.addToCart,
    inCart: dictionary.inCart,
    priceReferenceLabel: dictionary.priceReferenceLabel,
  }

  return (
    <section
      aria-labelledby="recommended-for-you-heading"
      className="mx-auto w-full max-w-7xl px-4 pt-12 sm:px-6 lg:px-8"
      data-recommended-for-you=""
    >
      <div className="mb-5">
        <h2
          id="recommended-for-you-heading"
          className="text-2xl font-semibold tracking-tight"
        >
          {copy.recommendedForYou}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {copy.recommendedDescription}
        </p>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <ListingCard
          listing={selection.listing}
          dictionary={listingDictionary}
          locale={locale}
        />
        <ServiceCard
          service={selection.service}
          dictionary={dictionary}
          locale={locale}
        />
        <ProviderCard
          provider={selection.provider}
          locale={locale}
          copy={copy}
        />
      </div>
    </section>
  )
}
