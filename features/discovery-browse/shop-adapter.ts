import "server-only"

import { BROWSE_PAGE_SIZE } from "@/features/discovery-browse/constants"
import {
  SHOP_CONDITION_OPTIONS,
  SHOP_LISTING_RECORDS,
} from "@/features/discovery-browse/fixtures"
import {
  fixtureMatchesTaxonomyCategoryFilter,
  normalizeFixtureTaxonomyCategoryFilter,
} from "@/features/discovery-browse/fixture-taxonomy-compatibility"
import {
  first,
  matchesQuery,
  paginate,
  priceInRange,
  sortRecords,
} from "@/features/discovery-browse/browse-adapter-utils"
import {
  parseShopBrowseQuery,
  resolveEffectiveSort,
} from "@/features/discovery-browse/query"
import {
  resolveBrowseTaxonomyAccessMode,
  usesDevTestBrowseTaxonomy,
} from "@/features/discovery-browse/taxonomy-access"
import {
  projectShopBrowseCategoriesForUi,
  resolveShopBrowseTaxonomySelection,
} from "@/features/discovery-browse/shop-taxonomy-projection"
import type {
  BrowseEnvironment,
  RawBrowseSearchParams,
  ShopBrowseResult,
  ShopListingBrowseRecord,
} from "@/features/discovery-browse/types"
import type { Locale } from "@/lib/i18n/locales"

const SHOP_PAGE_SIZE = BROWSE_PAGE_SIZE

class ShopBrowseAdapter {
  private readonly taxonomyAccessMode

  constructor(private readonly environment: BrowseEnvironment) {
    this.taxonomyAccessMode = resolveBrowseTaxonomyAccessMode(environment)
  }

  private shopCategories(locale: Locale) {
    return projectShopBrowseCategoriesForUi(locale, this.taxonomyAccessMode)
  }

  browseShop(
    locale: Locale,
    searchParams: RawBrowseSearchParams
  ): ShopBrowseResult {
    const categories = this.shopCategories(locale)
    const taxonomyFilter = normalizeFixtureTaxonomyCategoryFilter(
      this.environment,
      "shop",
      first(searchParams.category),
      first(searchParams.subcategory),
      (category, subcategory) =>
        resolveShopBrowseTaxonomySelection(
          this.taxonomyAccessMode,
          category,
          subcategory
        )
    )
    const query = parseShopBrowseQuery(searchParams, categories)
    const effectiveQuery = {
      ...query,
      category:
        taxonomyFilter.state === "valid" ? taxonomyFilter.category : undefined,
      subcategory:
        taxonomyFilter.state === "valid"
          ? taxonomyFilter.subcategory
          : undefined,
    }
    const source = usesDevTestBrowseTaxonomy(this.environment)
      ? SHOP_LISTING_RECORDS[locale]
      : []
    const filtered = source.filter(
      (listing) =>
        fixtureMatchesTaxonomyCategoryFilter(listing, taxonomyFilter) &&
        (!effectiveQuery.condition ||
          listing.condition === effectiveQuery.condition) &&
        priceInRange(
          listing.numericPrice,
          effectiveQuery.minPrice,
          effectiveQuery.maxPrice
        ) &&
        matchesQuery(effectiveQuery.q, [
          listing.title,
          listing.category,
          listing.location ?? "",
        ])
    )
    const sorted = sortRecords(filtered, resolveEffectiveSort(effectiveQuery))
    const page = paginate(sorted, effectiveQuery.page, SHOP_PAGE_SIZE)

    return {
      ...page,
      pageSize: SHOP_PAGE_SIZE,
      query: { ...effectiveQuery, page: page.page },
      categories,
      conditionOptions: usesDevTestBrowseTaxonomy(this.environment)
        ? SHOP_CONDITION_OPTIONS[locale]
        : [],
      priceBounds: [0, 700],
    }
  }
}

export function createShopBrowseAdapter(
  environment: BrowseEnvironment = process.env.NODE_ENV
): Pick<ShopBrowseAdapter, "browseShop"> {
  return new ShopBrowseAdapter(environment)
}

export function getDevelopmentShopBrowseRecords(
  locale: Locale,
  environment: BrowseEnvironment = process.env.NODE_ENV
): Readonly<{ listings: readonly ShopListingBrowseRecord[] }> {
  if (environment !== "development") {
    return { listings: [] }
  }

  return { listings: SHOP_LISTING_RECORDS[locale] }
}
