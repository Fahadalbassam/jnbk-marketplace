import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"

import { ServicesBrowse } from "@/components/jnbk/browse/services-browse"
import { ServicesBrowseError } from "@/components/jnbk/browse/services-browse-error"
import {
  createServicesBrowseAdapter,
  getDevelopmentServicesBrowseRecords,
} from "@/features/discovery-browse/services-adapter"
import { browsePublicServicesFromApi } from "@/features/discovery-browse/public-services-browse"
import {
  buildProviderSearchSuggestions,
  buildServiceSearchSuggestions,
} from "@/features/discovery-browse/suggestions"
import type { RawBrowseSearchParams } from "@/features/discovery-browse/types"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"
import { getPublicRouteMetadata } from "@/lib/i18n/public-route-metadata"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getPublicRouteMetadata(params, "services")
}

export default async function ServicesPage({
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
  const adapter = createServicesBrowseAdapter()
  const view =
    typeof resolvedSearchParams.view === "string"
      ? resolvedSearchParams.view
      : Array.isArray(resolvedSearchParams.view)
        ? resolvedSearchParams.view[0]
        : undefined

  let browseError: "unavailable" | "invalid" | null = null
  let servicesResult
  if (view === "providers") {
    servicesResult = adapter.browseServices(locale, resolvedSearchParams)
  } else {
    const apiOutcome = await browsePublicServicesFromApi(
      locale,
      resolvedSearchParams,
      process.env.NODE_ENV,
      await headers()
    )
    servicesResult = apiOutcome.result
    if (!apiOutcome.ok) {
      browseError = apiOutcome.kind
    }
  }

  const result =
    servicesResult.query.view === "providers"
      ? adapter.browseProviders(locale, resolvedSearchParams)
      : servicesResult
  const developmentRecords = getDevelopmentServicesBrowseRecords(locale)
  const searchSuggestions =
    result.query.view === "providers"
      ? buildProviderSearchSuggestions(
          locale,
          result.query.q,
          result.categories,
          developmentRecords.providers
        )
      : buildServiceSearchSuggestions(
          locale,
          result.query.q,
          result.categories,
          developmentRecords.services
        )

  if (browseError !== null && result.records.length === 0) {
    return (
      <ServicesBrowseError
        locale={locale}
        dictionary={dictionary}
        kind={browseError}
      />
    )
  }

  return (
    <ServicesBrowse
      locale={locale}
      dictionary={dictionary}
      result={result}
      searchSuggestions={searchSuggestions}
    />
  )
}
