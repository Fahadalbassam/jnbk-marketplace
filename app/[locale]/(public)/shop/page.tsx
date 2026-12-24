import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ShopBrowse } from "@/components/jnbk/browse/shop-browse"
import {
  createShopBrowseAdapter,
  getDevelopmentShopBrowseRecords,
} from "@/features/discovery-browse/shop-adapter"
import { buildShopSearchSuggestions } from "@/features/discovery-browse/suggestions"
import type { RawBrowseSearchParams } from "@/features/discovery-browse/types"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"
import { getPublicRouteMetadata } from "@/lib/i18n/public-route-metadata"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getPublicRouteMetadata(params, "shop")
}

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<RawBrowseSearchParams>
}) {
  const [{ locale }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ])

  if (!isLocale(locale)) {
    notFound()
  }

  const dictionary = await getDictionary(locale)
  const adapter = createShopBrowseAdapter()
  const result = adapter.browseShop(locale, resolvedSearchParams)
  const developmentRecords = getDevelopmentShopBrowseRecords(locale)
  const searchSuggestions = buildShopSearchSuggestions(
    locale,
    result.query.q,
    result.categories,
    developmentRecords.listings
  )

  return (
    <ShopBrowse
      locale={locale}
      dictionary={dictionary}
      result={result}
      searchSuggestions={searchSuggestions}
    />
  )
}
