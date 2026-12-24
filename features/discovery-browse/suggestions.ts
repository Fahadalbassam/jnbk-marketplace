import "server-only"

import type { BrowseCategory } from "@/features/discovery-browse/types"
import type { Locale } from "@/lib/i18n/locales"

export type BrowseSearchSuggestion = Readonly<{
  id: string
  title: string
  href: string
  category?: string
  meta?: string
  initials?: string
}>

const SUGGESTION_LIMIT = 6

function normalizeForSearch(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function matchesNeedle(needle: string, values: readonly string[]): boolean {
  return values.some((value) =>
    normalizeForSearch(value).includes(needle)
  )
}

export function buildCategorySuggestions(
  locale: Locale,
  pathname: string,
  categories: readonly BrowseCategory[]
): readonly BrowseSearchSuggestion[] {
  return categories.map((category) => ({
    id: `category-${category.id}`,
    title: category.label,
    href: `${pathname}?category=${category.id}`,
    category: category.label,
  }))
}

export function buildShopSearchSuggestions(
  locale: Locale,
  query: string,
  categories: readonly BrowseCategory[],
  listings: readonly {
    id: string
    title: string
    category: string
    priceReference: string
    mediaLabel?: string
  }[]
): readonly BrowseSearchSuggestion[] {
  const pathname = `/${locale}/shop`

  if (!query.trim()) {
    const categoryItems = buildCategorySuggestions(locale, pathname, categories)
    const recent = listings.slice(0, SUGGESTION_LIMIT).map((listing) => ({
      id: listing.id,
      title: listing.title,
      href: `/${locale}/shop/posts/${listing.id}`,
      category: listing.category,
      meta: listing.priceReference,
      initials: listing.mediaLabel?.slice(0, 2),
    }))
    return [...categoryItems, ...recent].slice(0, SUGGESTION_LIMIT)
  }

  const needle = normalizeForSearch(query)
  return listings
    .filter((listing) =>
      matchesNeedle(needle, [listing.title, listing.category])
    )
    .slice(0, SUGGESTION_LIMIT)
    .map((listing) => ({
      id: listing.id,
      title: listing.title,
      href: `/${locale}/shop/posts/${listing.id}`,
      category: listing.category,
      meta: listing.priceReference,
      initials: listing.mediaLabel?.slice(0, 2),
    }))
}

export function buildServiceSearchSuggestions(
  locale: Locale,
  query: string,
  categories: readonly BrowseCategory[],
  services: readonly {
    id: string
    title: string
    category: string
    priceReference: string
    providerName: string
    mediaLabel?: string
  }[]
): readonly BrowseSearchSuggestion[] {
  const pathname = `/${locale}/services`

  if (!query.trim()) {
    const categoryItems = buildCategorySuggestions(locale, pathname, categories)
    const recent = services.slice(0, SUGGESTION_LIMIT).map((service) => ({
      id: service.id,
      title: service.title,
      href: `/${locale}/services/posts/${service.id}`,
      category: service.category,
      meta: service.priceReference,
      initials: service.mediaLabel?.slice(0, 2),
    }))
    return [...categoryItems, ...recent].slice(0, SUGGESTION_LIMIT)
  }

  const needle = normalizeForSearch(query)
  return services
    .filter((service) =>
      matchesNeedle(needle, [
        service.title,
        service.category,
        service.providerName,
      ])
    )
    .slice(0, SUGGESTION_LIMIT)
    .map((service) => ({
      id: service.id,
      title: service.title,
      href: `/${locale}/services/posts/${service.id}`,
      category: service.category,
      meta: service.priceReference,
      initials: service.mediaLabel?.slice(0, 2),
    }))
}

export function buildProviderSearchSuggestions(
  locale: Locale,
  query: string,
  categories: readonly BrowseCategory[],
  providers: readonly {
    providerId: string
    displayName: string
    headline: string
    startingPriceReference: string
    initials: string
    skillLabels: readonly string[]
  }[]
): readonly BrowseSearchSuggestion[] {
  const pathname = `/${locale}/services`

  if (!query.trim()) {
    const categoryItems = buildCategorySuggestions(
      locale,
      `${pathname}?view=providers`,
      categories
    )
    const recent = providers.slice(0, SUGGESTION_LIMIT).map((provider) => ({
      id: provider.providerId,
      title: provider.displayName,
      href: `/${locale}/providers/${provider.providerId}`,
      category: provider.headline,
      meta: provider.startingPriceReference,
      initials: provider.initials,
    }))
    return [...categoryItems, ...recent].slice(0, SUGGESTION_LIMIT)
  }

  const needle = normalizeForSearch(query)
  return providers
    .filter((provider) =>
      matchesNeedle(needle, [
        provider.displayName,
        provider.headline,
        ...provider.skillLabels,
      ])
    )
    .slice(0, SUGGESTION_LIMIT)
    .map((provider) => ({
      id: provider.providerId,
      title: provider.displayName,
      href: `/${locale}/providers/${provider.providerId}`,
      category: provider.headline,
      meta: provider.startingPriceReference,
      initials: provider.initials,
    }))
}

export const BROWSE_SEARCH_SUGGESTION_LIMIT = SUGGESTION_LIMIT
