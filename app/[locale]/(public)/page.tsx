import { notFound } from "next/navigation"
import type { Metadata } from "next"

import { HomeCarousel } from "@/components/jnbk/home/home-carousel"
import { FeaturedPreviewSections } from "@/components/jnbk/home/featured-preview"
import { RecommendedForYou } from "@/components/jnbk/home/recommended-for-you"
import { getDevelopmentFeaturedPreview } from "@/features/discovery-preview/fixtures"
import { developmentRecommendationProvider } from "@/features/recommendations/provider"
import { getCurrentViewerPrincipal } from "@/features/viewer/server"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params

  if (!isLocale(locale)) {
    return {}
  }

  const dictionary = await getDictionary(locale)

  return {
    title: dictionary.metadataTitle,
    description: dictionary.metadataDescription,
    alternates: {
      canonical: `/${locale}`,
      languages: {
        en: "/en",
        ar: "/ar",
      },
    },
  }
}

export default async function LocaleHomePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  if (!isLocale(locale)) {
    notFound()
  }

  const [dictionary, principal] = await Promise.all([
    getDictionary(locale),
    getCurrentViewerPrincipal(),
  ])

  const featuredState = getDevelopmentFeaturedPreview(locale)
  const recommendations = principal
    ? developmentRecommendationProvider.getRecommendations(
        locale,
        principal.userId
      )
    : undefined
  const homeCarouselCopy = {
    homeCarouselLabel: dictionary.homeCarouselLabel,
    homeCarouselPrevious: dictionary.homeCarouselPrevious,
    homeCarouselNext: dictionary.homeCarouselNext,
    homeCarouselSlideStatus: dictionary.homeCarouselSlideStatus,
    homeCarouselShopEyebrow: dictionary.homeCarouselShopEyebrow,
    homeCarouselShopTitle: dictionary.homeCarouselShopTitle,
    homeCarouselShopDescription: dictionary.homeCarouselShopDescription,
    homeCarouselShopAction: dictionary.homeCarouselShopAction,
    homeCarouselServicesEyebrow: dictionary.homeCarouselServicesEyebrow,
    homeCarouselServicesTitle: dictionary.homeCarouselServicesTitle,
    homeCarouselServicesDescription:
      dictionary.homeCarouselServicesDescription,
    homeCarouselServicesAction: dictionary.homeCarouselServicesAction,
    homeCarouselAboutEyebrow: dictionary.homeCarouselAboutEyebrow,
    homeCarouselAboutTitle: dictionary.homeCarouselAboutTitle,
    homeCarouselAboutDescription: dictionary.homeCarouselAboutDescription,
    homeCarouselAboutAction: dictionary.homeCarouselAboutAction,
  }

  return (
    <main id="main-content" className="overflow-x-hidden">
      <HomeCarousel copy={homeCarouselCopy} locale={locale} />
      {recommendations ? (
        <RecommendedForYou
          locale={locale}
          dictionary={dictionary}
          selection={recommendations}
        />
      ) : null}
      <FeaturedPreviewSections
        state={featuredState}
        dictionary={dictionary}
        locale={locale}
      />
    </main>
  )
}
