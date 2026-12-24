import "server-only"

import { BROWSE_PAGE_SIZE } from "@/features/discovery-browse/constants"
import {
  parseServicesBrowseQuery,
  resolveEffectiveSort,
} from "@/features/discovery-browse/query"
import { projectPublicReadRequestHeaders } from "@/features/discovery-browse/public-read-request-headers"
import { formatPublicServiceMoney } from "@/features/discovery-browse/public-service-money"
import {
  getActiveServiceBrowseSkillIds,
  projectBrowseSkillOptions,
  projectServicesBrowseCategoriesForUi,
} from "@/features/discovery-browse/services-taxonomy-projection"
import { resolveBrowseTaxonomyAccessMode } from "@/features/discovery-browse/taxonomy-access"
import type {
  RawBrowseSearchParams,
  ServiceBrowseRecord,
  ServicesBrowseResult,
} from "@/features/discovery-browse/types"
import { handlePublicServicesList } from "@/lib/api/v1/public-services"
import type { ServicePublicCardV1 } from "@/lib/contracts/services/public-service-v1"
import { loadConfig } from "@/lib/config"
import type { Locale } from "@/lib/i18n/locales"

type PublicServicesBrowseOutcome =
  | Readonly<{ ok: true; result: ServicesBrowseResult }>
  | Readonly<{
      ok: false
      kind: "unavailable" | "invalid"
      result: ServicesBrowseResult
    }>

function first(
  value: string | readonly string[] | undefined
): string | undefined {
  return typeof value === "string" ? value : value?.[0]
}

function queryLocale(locale: Locale): "en" | "ar-SA" {
  return locale === "ar" ? "ar-SA" : "en"
}

function formatPriceReference(
  card: ServicePublicCardV1,
  locale: Locale
): string {
  return formatPublicServiceMoney(
    card.startingPrice.amount,
    card.startingPrice.currency,
    locale
  )
}

function categoryLabelFor(
  categoryKey: string,
  categories: ServicesBrowseResult["categories"]
): string {
  for (const category of categories) {
    if (category.id === categoryKey) return category.label
    const sub = category.subcategories.find((item) => item.id === categoryKey)
    if (sub) return sub.label
  }
  return categoryKey
}

function mapPublicCardToBrowseRecord(
  card: ServicePublicCardV1,
  locale: Locale,
  categories: ServicesBrowseResult["categories"]
): ServiceBrowseRecord {
  const numericStartingPrice = Number(card.startingPrice.amount)
  const primaryMedia = card.media[0]
  return Object.freeze({
    id: card.serviceId,
    providerId: card.provider.publicHandle,
    title: card.title,
    category: categoryLabelFor(card.categoryKey, categories),
    providerName: card.provider.displayName,
    priceReference: formatPriceReference(card, locale),
    mediaLabel: primaryMedia?.altText ?? card.title,
    imageUrl: primaryMedia?.deliveryUrl,
    imageAlt: primaryMedia?.altText ?? null,
    categoryId: card.categoryKey,
    subcategoryId: card.categoryKey,
    skillIds: Object.freeze([]),
    numericStartingPrice: Number.isFinite(numericStartingPrice)
      ? numericStartingPrice
      : undefined,
    newestRank: 0,
  })
}

function buildListRequestUrl(
  appOrigin: string,
  locale: Locale,
  query: ServicesBrowseResult["query"],
  cursor: string | undefined
): URL {
  const url = new URL("/api/v1/services", appOrigin)
  url.searchParams.set("locale", queryLocale(locale))
  url.searchParams.set("limit", String(BROWSE_PAGE_SIZE))

  const effectiveSort = resolveEffectiveSort(query)
  const categoryKey = query.subcategory ?? query.category
  const hasPriceFilter =
    query.minPrice !== undefined ||
    query.maxPrice !== undefined ||
    effectiveSort === "price-asc" ||
    effectiveSort === "price-desc"

  if (hasPriceFilter) {
    url.searchParams.set("mode", "price")
    url.searchParams.set("currency", "SAR")
    url.searchParams.set(
      "direction",
      effectiveSort === "price-desc" ? "desc" : "asc"
    )
    if (query.minPrice !== undefined) {
      url.searchParams.set("minPrice", String(Math.round(query.minPrice * 100)))
    }
    if (query.maxPrice !== undefined) {
      url.searchParams.set("maxPrice", String(Math.round(query.maxPrice * 100)))
    }
  } else if (query.skills.length === 1) {
    url.searchParams.set("mode", "skill")
    url.searchParams.set("skillId", query.skills[0]!)
  } else if (categoryKey) {
    url.searchParams.set("mode", "category")
    url.searchParams.set("categoryKey", categoryKey)
  } else {
    url.searchParams.set("mode", "newest")
  }

  if (cursor) {
    url.searchParams.set("cursor", cursor)
  }

  return url
}

function emptyShell(
  locale: Locale,
  searchParams: RawBrowseSearchParams,
  environment: string | undefined
): ServicesBrowseResult {
  const taxonomyAccessMode = resolveBrowseTaxonomyAccessMode(environment)
  const categories = projectServicesBrowseCategoriesForUi(
    locale,
    taxonomyAccessMode
  )
  const activeSkillIds = getActiveServiceBrowseSkillIds(taxonomyAccessMode)
  const query = parseServicesBrowseQuery(
    searchParams,
    categories,
    activeSkillIds
  )
  const skillOptions = projectBrowseSkillOptions(locale, taxonomyAccessMode, {
    categoryKey: query.subcategory ?? query.category,
  })
  return Object.freeze({
    records: Object.freeze([]),
    total: 0,
    page: query.page,
    pageSize: BROWSE_PAGE_SIZE,
    totalPages: 1,
    query,
    categories,
    skillOptions,
    priceBounds: Object.freeze([0, 700] as const),
    nextCursor: null,
    hasMore: false,
  })
}

export async function browsePublicServicesFromApi(
  locale: Locale,
  searchParams: RawBrowseSearchParams,
  environment: string | undefined = process.env.NODE_ENV,
  requestHeaders?: Headers
): Promise<PublicServicesBrowseOutcome> {
  const shell = emptyShell(locale, searchParams, environment)
  const cursor = first(searchParams.cursor)?.trim()
  const activeFilterModes = [
    shell.query.category !== undefined || shell.query.subcategory !== undefined,
    shell.query.skills.length > 0,
    shell.query.minPrice !== undefined || shell.query.maxPrice !== undefined,
  ].filter(Boolean).length

  if (shell.query.q.trim() !== "" || activeFilterModes > 1) {
    return Object.freeze({
      ok: false,
      kind: "invalid",
      result: Object.freeze({ ...shell, records: Object.freeze([]) }),
    })
  }

  if (shell.query.skills.length > 1) {
    return Object.freeze({
      ok: false,
      kind: "invalid",
      result: Object.freeze({ ...shell, records: Object.freeze([]) }),
    })
  }

  let appOrigin: string
  try {
    appOrigin = loadConfig().runtime.appOrigin
  } catch {
    return Object.freeze({
      ok: false,
      kind: "unavailable",
      result: shell,
    })
  }

  const requestUrl = buildListRequestUrl(appOrigin, locale, shell.query, cursor)
  let response: Response
  try {
    response = await handlePublicServicesList(
      new Request(requestUrl.toString(), {
        headers: requestHeaders
          ? projectPublicReadRequestHeaders(requestHeaders)
          : undefined,
      })
    )
  } catch {
    return Object.freeze({
      ok: false,
      kind: "unavailable",
      result: shell,
    })
  }

  if (!response.ok) {
    return Object.freeze({
      ok: false,
      kind:
        response.status === 422 || response.status === 400
          ? "invalid"
          : "unavailable",
      result: shell,
    })
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return Object.freeze({ ok: false, kind: "unavailable", result: shell })
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("data" in payload) ||
    !Array.isArray((payload as { data: unknown }).data)
  ) {
    return Object.freeze({ ok: false, kind: "unavailable", result: shell })
  }

  const cards = (payload as { data: ServicePublicCardV1[] }).data
  const pageMeta =
    typeof payload === "object" &&
    payload !== null &&
    "meta" in payload &&
    typeof (payload as { meta: unknown }).meta === "object" &&
    (payload as { meta: { page?: unknown } }).meta !== null &&
    typeof (
      payload as {
        meta: { page?: { nextCursor?: unknown; hasMore?: unknown } }
      }
    ).meta.page === "object"
      ? (
          payload as {
            meta: { page: { nextCursor: string | null; hasMore: boolean } }
          }
        ).meta.page
      : { nextCursor: null, hasMore: false }

  const records = Object.freeze(
    cards.map((card) =>
      mapPublicCardToBrowseRecord(card, locale, shell.categories)
    )
  )

  const hasMore = pageMeta.hasMore === true
  const nextCursor =
    typeof pageMeta.nextCursor === "string" ? pageMeta.nextCursor : null
  const total = records.length + (shell.query.page - 1) * BROWSE_PAGE_SIZE
  const totalPages = hasMore ? shell.query.page + 1 : shell.query.page

  return Object.freeze({
    ok: true,
    result: Object.freeze({
      ...shell,
      records,
      total: Math.max(total, records.length),
      totalPages: Math.max(totalPages, 1),
      nextCursor,
      hasMore,
    }),
  })
}
