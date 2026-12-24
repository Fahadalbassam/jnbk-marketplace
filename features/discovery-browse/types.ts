import type {
  ListingCardData,
  ServiceCardData,
} from "@/components/jnbk/marketplace/card-contracts"
import type { Locale } from "@/lib/i18n/locales"

export type BrowseEnvironment = string | undefined
export type BrowseSort = "best-match" | "newest" | "price-asc" | "price-desc"
export type ServicesView = "services" | "providers"
export type ShopCondition = "new" | "handmade" | "pre-owned"

export type RawBrowseSearchParams = Record<
  string,
  string | readonly string[] | undefined
>

export type BrowseDomain = "shop" | "services"

export type BrowseSubcategory = Readonly<{
  id: string
  label: string
  selectable?: boolean
}>

/**
 * Projected browse taxonomy node. Labels are display-only; keys are stable identities.
 */
export type HierarchicalBrowseCategory = Readonly<{
  key: string
  parentKey: string | null
  depth: number
  nodeType: "root" | "group" | "leaf"
  label: string
  isLeaf: boolean
  selectable: boolean
  visible?: boolean
  childCount: number
  breadcrumbKeys?: readonly string[]
  domain: BrowseDomain
}>

export type BrowseCategory = Readonly<{
  id: string
  label: string
  subcategories: readonly BrowseSubcategory[]
}>

export type BrowseOption = Readonly<{
  id: string
  label: string
}>

export type ShopBrowseQuery = Readonly<{
  category?: string
  subcategory?: string
  q: string
  condition?: ShopCondition
  minPrice?: number
  maxPrice?: number
  /** Present only when `sort` is explicitly set in the URL. */
  sort?: BrowseSort
  page: number
}>

export type ServicesBrowseQuery = Readonly<{
  view: ServicesView
  category?: string
  subcategory?: string
  q: string
  skills: readonly string[]
  minPrice?: number
  maxPrice?: number
  /** Present only when `sort` is explicitly set in the URL. */
  sort?: BrowseSort
  page: number
  /** Cursor for public API-backed pagination. */
  cursor?: string
}>

export type ShopListingBrowseRecord = ListingCardData &
  Readonly<{
    categoryId: string
    subcategoryId: string
    condition: ShopCondition
    numericPrice: number
    newestRank: number
  }>

export type ServiceBrowseRecord = ServiceCardData &
  Readonly<{
    categoryId: string
    subcategoryId: string
    skillIds: readonly string[]
    numericStartingPrice?: number
    newestRank: number
  }>

export type PublicProviderRecord = Readonly<{
  providerId: string
  displayName: string
  headline: string
  bio: string
  initials: string
  skillIds: readonly string[]
  skillLabels: readonly string[]
  categoryIds: readonly string[]
  categoryLabels: readonly string[]
  showcasedServiceIds: readonly string[]
  startingPriceReference: string
  numericStartingPrice?: number
  location?: string
  languages: readonly string[]
  newestRank: number
}>

export type PaginatedBrowseResult<T, TQuery> = Readonly<{
  records: readonly T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  query: TQuery
}>

export type ShopBrowseResult = PaginatedBrowseResult<
  ShopListingBrowseRecord,
  ShopBrowseQuery
> &
  Readonly<{
    categories: readonly BrowseCategory[]
    conditionOptions: readonly BrowseOption[]
    priceBounds: readonly [number, number]
  }>

export type ServicesBrowseResult = PaginatedBrowseResult<
  ServiceBrowseRecord,
  ServicesBrowseQuery
> &
  Readonly<{
    categories: readonly BrowseCategory[]
    skillOptions: readonly BrowseOption[]
    priceBounds: readonly [number, number]
    nextCursor?: string | null
    hasMore?: boolean
  }>

export type ProvidersBrowseResult = PaginatedBrowseResult<
  PublicProviderRecord,
  ServicesBrowseQuery
> &
  Readonly<{
    categories: readonly BrowseCategory[]
    skillOptions: readonly BrowseOption[]
    priceBounds: readonly [number, number]
  }>

export type PublicProviderProfile = PublicProviderRecord &
  Readonly<{
    showcasedServices: readonly ServiceCardData[]
  }>

export interface PublicBrowseAdapter {
  browseShop(
    locale: Locale,
    searchParams: RawBrowseSearchParams
  ): ShopBrowseResult
  browseServices(
    locale: Locale,
    searchParams: RawBrowseSearchParams
  ): ServicesBrowseResult
  browseProviders(
    locale: Locale,
    searchParams: RawBrowseSearchParams
  ): ProvidersBrowseResult
  getProvider(
    locale: Locale,
    providerId: string
  ): PublicProviderProfile | undefined
  getProviderStaticParams(): readonly {
    locale: Locale
    providerId: string
  }[]
}
