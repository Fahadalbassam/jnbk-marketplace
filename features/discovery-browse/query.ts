import type {
  BrowseCategory,
  BrowseSort,
  RawBrowseSearchParams,
  ServicesBrowseQuery,
  ServicesView,
  ShopBrowseQuery,
  ShopCondition,
} from "@/features/discovery-browse/types"

const SORT_VALUES = new Set<BrowseSort>([
  "best-match",
  "newest",
  "price-asc",
  "price-desc",
])
const CONDITION_VALUES = new Set<ShopCondition>([
  "new",
  "handmade",
  "pre-owned",
])
const VIEW_VALUES = new Set<ServicesView>(["services", "providers"])

function first(
  value: string | readonly string[] | undefined
): string | undefined {
  return typeof value === "string" ? value : value?.[0]
}

function cleanToken(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase()
  return normalized && /^[a-z0-9][a-z0-9._-]{0,127}$/.test(normalized)
    ? normalized
    : undefined
}

function cleanQuery(value: string | undefined): string {
  return value?.trim().replace(/\s+/g, " ").slice(0, 80) ?? ""
}

function boundedNumber(value: string | undefined): number | undefined {
  if (!value) {
    return undefined
  }

  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) {
    return undefined
  }

  return Math.round(parsed)
}

function positivePage(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? "", 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1
}

/**
 * Implicit browse sort contract (future backend must mirror):
 * - no query and no explicit sort → newest
 * - query present and no explicit sort → best-match
 * - explicit sort query param → always wins
 */
export function resolveEffectiveSort(query: {
  q: string
  sort?: BrowseSort
}): BrowseSort {
  if (query.sort) {
    return query.sort
  }
  if (query.q) {
    return "best-match"
  }
  return "newest"
}

export function parseExplicitSort(
  searchParams: RawBrowseSearchParams
): BrowseSort | undefined {
  const sortCandidate = cleanToken(first(searchParams.sort)) as
    BrowseSort | undefined
  return sortCandidate && SORT_VALUES.has(sortCandidate)
    ? sortCandidate
    : undefined
}

function normalizeTaxonomy(
  categories: readonly BrowseCategory[],
  categoryCandidate: string | undefined,
  subcategoryCandidate: string | undefined
): Pick<ShopBrowseQuery, "category" | "subcategory"> {
  const category = categories.find((item) => item.id === categoryCandidate)
  if (!category) {
    return {}
  }

  const subcategory = category.subcategories.find(
    (item) => item.id === subcategoryCandidate
  )

  return {
    category: category.id,
    subcategory: subcategory?.id,
  }
}

function normalizePriceRange(
  minPriceCandidate: number | undefined,
  maxPriceCandidate: number | undefined
): Pick<ShopBrowseQuery, "minPrice" | "maxPrice"> {
  if (
    minPriceCandidate !== undefined &&
    maxPriceCandidate !== undefined &&
    minPriceCandidate > maxPriceCandidate
  ) {
    return {
      minPrice: maxPriceCandidate,
      maxPrice: minPriceCandidate,
    }
  }

  return {
    minPrice: minPriceCandidate,
    maxPrice: maxPriceCandidate,
  }
}

export function parseBrowseFilterToken(
  value: string | undefined
): string | undefined {
  return cleanToken(value)
}

export function parseShopBrowseQuery(
  searchParams: RawBrowseSearchParams,
  categories: readonly BrowseCategory[]
): ShopBrowseQuery {
  const taxonomy = normalizeTaxonomy(
    categories,
    cleanToken(first(searchParams.category)),
    cleanToken(first(searchParams.subcategory))
  )
  const conditionCandidate = cleanToken(first(searchParams.condition)) as
    ShopCondition | undefined
  const priceRange = normalizePriceRange(
    boundedNumber(first(searchParams.minPrice)),
    boundedNumber(first(searchParams.maxPrice))
  )

  return {
    ...taxonomy,
    ...priceRange,
    q: cleanQuery(first(searchParams.q)),
    condition:
      conditionCandidate && CONDITION_VALUES.has(conditionCandidate)
        ? conditionCandidate
        : undefined,
    sort: parseExplicitSort(searchParams),
    page: positivePage(first(searchParams.page)),
  }
}

export function parseServicesBrowseQuery(
  searchParams: RawBrowseSearchParams,
  categories: readonly BrowseCategory[],
  allowedSkillIds: readonly string[]
): ServicesBrowseQuery {
  const taxonomy = normalizeTaxonomy(
    categories,
    cleanToken(first(searchParams.category)),
    cleanToken(first(searchParams.subcategory))
  )
  const viewCandidate = cleanToken(first(searchParams.view)) as
    ServicesView | undefined
  const allowedSkills = new Set(allowedSkillIds)
  const skills = (first(searchParams.skills) ?? "")
    .split(",")
    .map((value) => cleanToken(value))
    .filter(
      (value): value is string =>
        value !== undefined && allowedSkills.has(value)
    )
  const priceRange = normalizePriceRange(
    boundedNumber(first(searchParams.minPrice)),
    boundedNumber(first(searchParams.maxPrice))
  )

  const cursor = first(searchParams.cursor)?.trim()
  return {
    ...taxonomy,
    ...priceRange,
    q: cleanQuery(first(searchParams.q)),
    skills: [...new Set(skills)].sort(),
    view:
      viewCandidate && VIEW_VALUES.has(viewCandidate)
        ? viewCandidate
        : "services",
    sort: parseExplicitSort(searchParams),
    page: positivePage(first(searchParams.page)),
    cursor: cursor && cursor.length > 0 ? cursor : undefined,
  }
}

export function browseQueryToSearchParams(
  query: ShopBrowseQuery | ServicesBrowseQuery
): URLSearchParams {
  const params = new URLSearchParams()

  if ("view" in query) {
    params.set("view", query.view)
  }
  if (query.category) {
    params.set("category", query.category)
  }
  if (query.subcategory) {
    params.set("subcategory", query.subcategory)
  }
  if (query.q) {
    params.set("q", query.q)
  }
  if ("condition" in query && query.condition) {
    params.set("condition", query.condition)
  }
  if ("skills" in query && query.skills.length > 0) {
    params.set("skills", query.skills.join(","))
  }
  if (query.minPrice !== undefined) {
    params.set("minPrice", String(query.minPrice))
  }
  if (query.maxPrice !== undefined) {
    params.set("maxPrice", String(query.maxPrice))
  }
  if (query.sort) {
    params.set("sort", query.sort)
  }
  if (query.page > 1) {
    params.set("page", String(query.page))
  }
  if ("cursor" in query && query.cursor) {
    params.set("cursor", query.cursor)
  }

  return params
}

export function buildBrowseHref(
  pathname: string,
  query: ShopBrowseQuery | ServicesBrowseQuery,
  updates: Readonly<Record<string, string | number | undefined>>,
  resetPage = true
): string {
  const params = browseQueryToSearchParams(query)

  for (const [key, value] of Object.entries(updates)) {
    if (
      value === undefined ||
      value === "" ||
      (key === "page" && value === 1)
    ) {
      params.delete(key)
    } else {
      params.set(key, String(value))
    }
  }

  if (resetPage && !Object.prototype.hasOwnProperty.call(updates, "page")) {
    params.delete("page")
  }
  if (
    Object.prototype.hasOwnProperty.call(updates, "category") &&
    !Object.prototype.hasOwnProperty.call(updates, "subcategory")
  ) {
    params.delete("subcategory")
  }

  const search = params.toString()
  return search ? `${pathname}?${search}` : pathname
}
