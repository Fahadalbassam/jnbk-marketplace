import "server-only"

import { BROWSE_PAGE_SIZE } from "@/features/discovery-browse/constants"
import {
  PROVIDER_RECORDS,
  SERVICE_RECORDS,
} from "@/features/discovery-browse/fixtures"
import {
  fixtureMatchesTaxonomyCategoryFilter,
  fixtureMatchesTaxonomySkillFilter,
  normalizeFixtureTaxonomyCategoryFilter,
  normalizeFixtureTaxonomySkillFilter,
} from "@/features/discovery-browse/fixture-taxonomy-compatibility"
import {
  first,
  matchesQuery,
  paginate,
  priceInRange,
  sortRecords,
} from "@/features/discovery-browse/browse-adapter-utils"
import {
  parseServicesBrowseQuery,
  resolveEffectiveSort,
} from "@/features/discovery-browse/query"
import {
  resolveBrowseTaxonomyAccessMode,
  usesDevTestBrowseTaxonomy,
} from "@/features/discovery-browse/taxonomy-access"
import {
  getActiveServiceBrowseSkillIds,
  projectBrowseSkillOptions,
  projectServicesBrowseCategoriesForUi,
  resolveServicesBrowseTaxonomySelection,
} from "@/features/discovery-browse/services-taxonomy-projection"
import type {
  BrowseEnvironment,
  ProvidersBrowseResult,
  PublicBrowseAdapter,
  PublicProviderRecord,
  RawBrowseSearchParams,
  ServiceBrowseRecord,
  ServicesBrowseResult,
} from "@/features/discovery-browse/types"
import type { Locale } from "@/lib/i18n/locales"

const SERVICES_PAGE_SIZE = BROWSE_PAGE_SIZE
const PROVIDERS_PAGE_SIZE = BROWSE_PAGE_SIZE

type ServicesBrowseAdapter = Pick<
  PublicBrowseAdapter,
  | "browseServices"
  | "browseProviders"
  | "getProvider"
  | "getProviderStaticParams"
>

class ServiceBrowseAdapter implements ServicesBrowseAdapter {
  private readonly taxonomyAccessMode

  constructor(private readonly environment: BrowseEnvironment) {
    this.taxonomyAccessMode = resolveBrowseTaxonomyAccessMode(environment)
  }

  private serviceCategories(locale: Locale) {
    return projectServicesBrowseCategoriesForUi(locale, this.taxonomyAccessMode)
  }

  private serviceSkillOptions(locale: Locale, categoryKey?: string) {
    return projectBrowseSkillOptions(locale, this.taxonomyAccessMode, {
      categoryKey,
    })
  }

  private activeServiceSkillIds(): readonly string[] {
    return getActiveServiceBrowseSkillIds(this.taxonomyAccessMode)
  }

  browseServices(
    locale: Locale,
    searchParams: RawBrowseSearchParams
  ): ServicesBrowseResult {
    const categories = this.serviceCategories(locale)
    const taxonomyFilter = normalizeFixtureTaxonomyCategoryFilter(
      this.environment,
      "services",
      first(searchParams.category),
      first(searchParams.subcategory),
      (category, subcategory) =>
        resolveServicesBrowseTaxonomySelection(
          this.taxonomyAccessMode,
          category,
          subcategory
        )
    )
    const activeSkillIds = this.activeServiceSkillIds()
    const skillFilter = normalizeFixtureTaxonomySkillFilter(
      this.environment,
      first(searchParams.skills),
      activeSkillIds
    )
    const skillOptions = this.serviceSkillOptions(
      locale,
      taxonomyFilter.state === "valid"
        ? (taxonomyFilter.subcategory ?? taxonomyFilter.category)
        : undefined
    )
    const query = parseServicesBrowseQuery(
      searchParams,
      categories,
      activeSkillIds
    )
    const effectiveQuery = {
      ...query,
      category:
        taxonomyFilter.state === "valid" ? taxonomyFilter.category : undefined,
      subcategory:
        taxonomyFilter.state === "valid"
          ? taxonomyFilter.subcategory
          : undefined,
      skills:
        skillFilter.state === "valid" ? skillFilter.canonicalSkillIds : [],
    }
    // Fixture records are development/test suggestion aids only; browse truth
    // is loaded from the public Services API in the route layer.
    const source = Object.freeze([] as readonly ServiceBrowseRecord[])
    const filtered = source.filter(
      (service) =>
        fixtureMatchesTaxonomyCategoryFilter(service, taxonomyFilter) &&
        fixtureMatchesTaxonomySkillFilter(service.skillIds, skillFilter) &&
        priceInRange(
          service.numericStartingPrice,
          effectiveQuery.minPrice,
          effectiveQuery.maxPrice
        ) &&
        matchesQuery(effectiveQuery.q, [
          service.title,
          service.category,
          service.providerName,
        ])
    )
    const sorted = sortRecords(filtered, resolveEffectiveSort(effectiveQuery))
    const page = paginate(sorted, effectiveQuery.page, SERVICES_PAGE_SIZE)

    return {
      ...page,
      pageSize: SERVICES_PAGE_SIZE,
      query: { ...effectiveQuery, page: page.page },
      categories,
      skillOptions,
      priceBounds: [0, 700],
    }
  }

  browseProviders(
    locale: Locale,
    searchParams: RawBrowseSearchParams
  ): ProvidersBrowseResult {
    const categories = this.serviceCategories(locale)
    const taxonomyFilter = normalizeFixtureTaxonomyCategoryFilter(
      this.environment,
      "services",
      first(searchParams.category),
      first(searchParams.subcategory),
      (category, subcategory) =>
        resolveServicesBrowseTaxonomySelection(
          this.taxonomyAccessMode,
          category,
          subcategory
        )
    )
    const activeSkillIds = this.activeServiceSkillIds()
    const skillFilter = normalizeFixtureTaxonomySkillFilter(
      this.environment,
      first(searchParams.skills),
      activeSkillIds
    )
    const skillOptions = this.serviceSkillOptions(
      locale,
      taxonomyFilter.state === "valid"
        ? (taxonomyFilter.subcategory ?? taxonomyFilter.category)
        : undefined
    )
    const query = parseServicesBrowseQuery(
      searchParams,
      categories,
      activeSkillIds
    )
    const effectiveQuery = {
      ...query,
      category:
        taxonomyFilter.state === "valid" ? taxonomyFilter.category : undefined,
      subcategory:
        taxonomyFilter.state === "valid"
          ? taxonomyFilter.subcategory
          : undefined,
      skills:
        skillFilter.state === "valid" ? skillFilter.canonicalSkillIds : [],
    }
    const source = usesDevTestBrowseTaxonomy(this.environment)
      ? PROVIDER_RECORDS[locale]
      : []
    const filtered = source.filter(
      (provider) =>
        taxonomyFilter.state !== "invalid" &&
        skillFilter.state !== "invalid" &&
        (taxonomyFilter.state === "absent" ||
          !taxonomyFilter.category ||
          provider.categoryIds.some((categoryId) =>
            fixtureMatchesTaxonomyCategoryFilter(
              { categoryId, subcategoryId: categoryId },
              {
                ...taxonomyFilter,
                subcategory: undefined,
                fixtureSubcategoryIds: [],
              }
            )
          )) &&
        (taxonomyFilter.state === "absent" ||
          !taxonomyFilter.subcategory ||
          provider.showcasedServiceIds.some((serviceId) =>
            SERVICE_RECORDS[locale].some(
              (service) =>
                service.id === serviceId &&
                fixtureMatchesTaxonomyCategoryFilter(service, taxonomyFilter)
            )
          )) &&
        fixtureMatchesTaxonomySkillFilter(provider.skillIds, skillFilter) &&
        priceInRange(
          provider.numericStartingPrice,
          effectiveQuery.minPrice,
          effectiveQuery.maxPrice
        ) &&
        matchesQuery(effectiveQuery.q, [
          provider.displayName,
          provider.headline,
          ...provider.skillLabels,
        ])
    )
    const sorted = sortRecords(filtered, resolveEffectiveSort(effectiveQuery))
    const page = paginate(sorted, effectiveQuery.page, PROVIDERS_PAGE_SIZE)

    return {
      ...page,
      pageSize: PROVIDERS_PAGE_SIZE,
      query: { ...effectiveQuery, page: page.page, view: "providers" },
      categories,
      skillOptions,
      priceBounds: [0, 700],
    }
  }

  getProvider(locale: Locale, providerId: string) {
    // Assert first so an unavailable release never degrades into Provider 404.
    this.serviceCategories(locale)
    // Fixture profiles remain development/test-only even after publication.
    if (!usesDevTestBrowseTaxonomy(this.environment)) {
      return undefined
    }

    const provider = PROVIDER_RECORDS[locale].find(
      (record) => record.providerId === providerId
    )
    if (!provider) {
      return undefined
    }

    return {
      ...provider,
      showcasedServices: SERVICE_RECORDS[locale]
        .filter((service) => provider.showcasedServiceIds.includes(service.id))
        .map((service) => ({
          id: service.id,
          providerId: service.providerId,
          title: service.title,
          category: service.category,
          providerName: service.providerName,
          priceReference: service.priceReference,
          mediaLabel: service.mediaLabel,
        })),
    }
  }

  getProviderStaticParams() {
    if (!usesDevTestBrowseTaxonomy(this.environment)) {
      return []
    }

    return (["en", "ar"] as const).flatMap((locale) =>
      PROVIDER_RECORDS[locale].map((provider) => ({
        locale,
        providerId: provider.providerId,
      }))
    )
  }
}

export function createServicesBrowseAdapter(
  environment: BrowseEnvironment = process.env.NODE_ENV
): ServicesBrowseAdapter {
  return new ServiceBrowseAdapter(environment)
}

export const createProviderBrowseAdapter = createServicesBrowseAdapter

export function getDevelopmentServicesBrowseRecords(
  locale: Locale,
  environment: BrowseEnvironment = process.env.NODE_ENV
): Readonly<{
  services: readonly ServiceBrowseRecord[]
  providers: readonly PublicProviderRecord[]
}> {
  if (environment !== "development") {
    return { services: [], providers: [] }
  }

  return {
    services: SERVICE_RECORDS[locale],
    providers: PROVIDER_RECORDS[locale],
  }
}
