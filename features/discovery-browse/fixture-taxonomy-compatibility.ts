import "server-only"

import {
  PROVIDER_RECORDS,
  SERVICE_RECORDS,
  SHOP_LISTING_RECORDS,
} from "@/features/discovery-browse/fixtures"
import { usesDevTestBrowseTaxonomy } from "@/features/discovery-browse/taxonomy-access"
import type { BrowseTaxonomySelection } from "@/features/discovery-browse/taxonomy-projection-types"
import type {
  BrowseDomain,
  BrowseEnvironment,
} from "@/features/discovery-browse/types"

/**
 * Explicit development/test-only aliases between canonical taxonomy keys and
 * legacy fixture identifiers. Fixture IDs are never rewritten in source data.
 */
export type FixtureTaxonomyAlias = Readonly<{
  canonicalKey: string
  slot: "root" | "group" | "leaf"
  fixtureCategoryIds: readonly string[]
  fixtureSubcategoryIds: readonly string[]
  reason: string
}>

export type FixtureSkillAlias = Readonly<{
  canonicalSkillId: string
  fixtureSkillIds: readonly string[]
  reason: string
}>

export type FixtureTaxonomyCanonicalIdentityInput = Readonly<{
  shopCategoryIds: readonly string[]
  shopSubcategoryIds: readonly string[]
  serviceCategoryIds: readonly string[]
  serviceSubcategoryIds: readonly string[]
  serviceSkillIds: readonly string[]
}>

export type FixtureTaxonomyDiagnosticRecords = Readonly<{
  shopListings: readonly Readonly<{
    categoryId: string | null | undefined
    subcategoryId: string | null | undefined
  }>[]
  services: readonly Readonly<{
    categoryId: string | null | undefined
    subcategoryId: string | null | undefined
    skillIds: readonly (string | null | undefined)[]
  }>[]
  providers: readonly Readonly<{
    categoryIds: readonly (string | null | undefined)[]
    skillIds: readonly (string | null | undefined)[]
  }>[]
}>

export type NormalizedFixtureTaxonomyCategoryFilter = Readonly<{
  state: "absent" | "valid" | "invalid"
  category?: string
  subcategory?: string
  fixtureCategoryIds: readonly string[]
  fixtureSubcategoryIds: readonly string[]
}>

export type NormalizedFixtureTaxonomySkillFilter = Readonly<{
  state: "absent" | "valid" | "invalid"
  canonicalSkillIds: readonly string[]
  fixtureSkillIdsByCanonical: ReadonlyMap<string, readonly string[]>
}>

type CanonicalSelectionResolver = (
  categoryCandidate: string | undefined,
  subcategoryCandidate: string | undefined
) => BrowseTaxonomySelection

const SHOP_CATEGORY_ALIASES: readonly FixtureTaxonomyAlias[] = [
  {
    canonicalKey: "home-living",
    slot: "root",
    fixtureCategoryIds: ["home"],
    fixtureSubcategoryIds: [],
    reason:
      "Fixture browse uses shortened root id `home` for home-living listings.",
  },
  {
    canonicalKey: "home-decor",
    slot: "group",
    fixtureCategoryIds: [],
    fixtureSubcategoryIds: ["home-decor"],
    reason:
      "Fixture subcategory id matches the shop taxonomy home-decor group key.",
  },
  {
    canonicalKey: "sports-outdoors",
    slot: "root",
    fixtureCategoryIds: ["outdoors"],
    fixtureSubcategoryIds: [],
    reason:
      "Fixture browse uses `outdoors` for sports and outdoor listing examples.",
  },
  {
    canonicalKey: "books-stationery",
    slot: "root",
    fixtureCategoryIds: ["workspace"],
    fixtureSubcategoryIds: [],
    reason:
      "Fixture workspace listings map to books-stationery office/workspace items.",
  },
  {
    canonicalKey: "office-supplies",
    slot: "group",
    fixtureCategoryIds: [],
    fixtureSubcategoryIds: ["desk-accessories"],
    reason:
      "Desk accessory fixtures align with the office-supplies taxonomy group.",
  },
]

const SERVICES_CATEGORY_ALIASES: readonly FixtureTaxonomyAlias[] = [
  {
    canonicalKey: "graphics-design",
    slot: "root",
    fixtureCategoryIds: ["creative"],
    fixtureSubcategoryIds: [],
    reason:
      "Creative fixture services map to the graphics-design taxonomy root.",
  },
  {
    canonicalKey: "graphics-design.brand-style-guides",
    slot: "leaf",
    fixtureCategoryIds: [],
    fixtureSubcategoryIds: ["brand-design"],
    reason:
      "Brand starter fixture uses brand-design subcategory for brand-style work.",
  },
  {
    canonicalKey: "writing-translation",
    slot: "root",
    fixtureCategoryIds: ["content-career"],
    fixtureSubcategoryIds: [],
    reason:
      "Content & career fixture root maps to writing-translation taxonomy root.",
  },
  {
    canonicalKey: "writing-translation.copywriting",
    slot: "leaf",
    fixtureCategoryIds: [],
    fixtureSubcategoryIds: ["arabic-writing"],
    reason:
      "Arabic copy fixture subcategory matches copywriting leaf semantics.",
  },
  {
    canonicalKey: "writing-translation.cv-resume-cover",
    slot: "leaf",
    fixtureCategoryIds: [],
    fixtureSubcategoryIds: ["career-support"],
    reason:
      "CV review fixture uses career-support subcategory for resume services.",
  },
]

const SERVICE_SKILL_ALIASES: readonly FixtureSkillAlias[] = [
  {
    canonicalSkillId: "skill_brand-identity",
    fixtureSkillIds: ["brand-identity"],
    reason: "Fixture provider/service skills use shortened brand-identity id.",
  },
  {
    canonicalSkillId: "skill_cv-writing",
    fixtureSkillIds: ["cv-writing"],
    reason:
      "Fixture CV service skill id matches taxonomy skill_cv-writing slug.",
  },
  {
    canonicalSkillId: "skill_copywriting",
    fixtureSkillIds: ["arabic-copywriting"],
    reason:
      "Arabic copy fixture skill maps to copywriting taxonomy skill for filtering.",
  },
]

const EMPTY_CATEGORY_FILTER: NormalizedFixtureTaxonomyCategoryFilter = {
  state: "absent",
  fixtureCategoryIds: [],
  fixtureSubcategoryIds: [],
}

const INVALID_CATEGORY_FILTER: NormalizedFixtureTaxonomyCategoryFilter = {
  state: "invalid",
  fixtureCategoryIds: [],
  fixtureSubcategoryIds: [],
}

function categoryAliases(
  domain: BrowseDomain
): readonly FixtureTaxonomyAlias[] {
  return domain === "shop" ? SHOP_CATEGORY_ALIASES : SERVICES_CATEGORY_ALIASES
}

function normalizedFilterToken(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase()
  return normalized && /^[a-z0-9][a-z0-9._-]{0,127}$/.test(normalized)
    ? normalized
    : undefined
}

function directSlotIsCanonical(
  resolver: CanonicalSelectionResolver,
  slot: "category" | "subcategory",
  candidate: string
): boolean {
  const selection =
    slot === "category"
      ? resolver(candidate, undefined)
      : resolver(undefined, candidate)
  return slot === "category"
    ? selection.category === candidate && selection.subcategory === undefined
    : selection.subcategory === candidate
}

function canonicalizeCategorySlot(
  environment: BrowseEnvironment,
  domain: BrowseDomain,
  slot: "category" | "subcategory",
  candidate: string,
  resolver: CanonicalSelectionResolver
): string {
  if (directSlotIsCanonical(resolver, slot, candidate)) {
    return candidate
  }
  if (!usesDevTestBrowseTaxonomy(environment)) {
    return candidate
  }

  const alias = categoryAliases(domain).find((item) =>
    slot === "category"
      ? item.slot === "root" && item.fixtureCategoryIds.includes(candidate)
      : item.slot !== "root" && item.fixtureSubcategoryIds.includes(candidate)
  )
  return alias?.canonicalKey ?? candidate
}

function expandCanonicalCategorySlot(
  environment: BrowseEnvironment,
  domain: BrowseDomain,
  canonicalKey: string,
  slot: "category" | "subcategory"
): readonly string[] {
  const keys = new Set([canonicalKey])
  if (!usesDevTestBrowseTaxonomy(environment)) {
    return [...keys]
  }

  const alias = categoryAliases(domain).find(
    (item) => item.canonicalKey === canonicalKey
  )
  const fixtureIds =
    slot === "category" && alias?.slot === "root"
      ? alias.fixtureCategoryIds
      : slot === "subcategory" && alias?.slot !== "root"
        ? alias?.fixtureSubcategoryIds
        : undefined
  for (const fixtureId of fixtureIds ?? []) {
    keys.add(fixtureId)
  }
  return [...keys]
}

/**
 * Converts a URL filter into a single validated canonical/fixture matching
 * object. A supplied malformed, unknown, wrong-slot, or cross-branch token is
 * explicitly invalid and can never degrade into an unfiltered browse query.
 */
export function normalizeFixtureTaxonomyCategoryFilter(
  environment: BrowseEnvironment,
  domain: BrowseDomain,
  rawCategory: string | undefined,
  rawSubcategory: string | undefined,
  resolveCanonicalSelection: CanonicalSelectionResolver
): NormalizedFixtureTaxonomyCategoryFilter {
  const categorySupplied = rawCategory !== undefined
  const subcategorySupplied = rawSubcategory !== undefined
  if (!categorySupplied && !subcategorySupplied) {
    return EMPTY_CATEGORY_FILTER
  }

  const categoryCandidate = normalizedFilterToken(rawCategory)
  const subcategoryCandidate = normalizedFilterToken(rawSubcategory)
  if (
    (categorySupplied && !categoryCandidate) ||
    (subcategorySupplied && !subcategoryCandidate)
  ) {
    return INVALID_CATEGORY_FILTER
  }

  const canonicalCategory = categoryCandidate
    ? canonicalizeCategorySlot(
        environment,
        domain,
        "category",
        categoryCandidate,
        resolveCanonicalSelection
      )
    : undefined
  const canonicalSubcategory = subcategoryCandidate
    ? canonicalizeCategorySlot(
        environment,
        domain,
        "subcategory",
        subcategoryCandidate,
        resolveCanonicalSelection
      )
    : undefined
  const selection = resolveCanonicalSelection(
    canonicalCategory,
    canonicalSubcategory
  )

  if (
    (categorySupplied && selection.category !== canonicalCategory) ||
    (subcategorySupplied && selection.subcategory !== canonicalSubcategory)
  ) {
    return INVALID_CATEGORY_FILTER
  }

  return {
    state: "valid",
    category: selection.category,
    subcategory: selection.subcategory,
    fixtureCategoryIds: selection.category
      ? expandCanonicalCategorySlot(
          environment,
          domain,
          selection.category,
          "category"
        )
      : [],
    fixtureSubcategoryIds: selection.subcategory
      ? expandCanonicalCategorySlot(
          environment,
          domain,
          selection.subcategory,
          "subcategory"
        )
      : [],
  }
}

export function fixtureMatchesTaxonomyCategoryFilter(
  record: Readonly<{ categoryId: string; subcategoryId: string }>,
  filter: NormalizedFixtureTaxonomyCategoryFilter
): boolean {
  if (filter.state === "absent") {
    return true
  }
  if (filter.state === "invalid") {
    return false
  }
  return (
    (filter.category === undefined ||
      filter.fixtureCategoryIds.includes(record.categoryId)) &&
    (filter.subcategory === undefined ||
      filter.fixtureSubcategoryIds.includes(record.subcategoryId))
  )
}

export function normalizeFixtureTaxonomySkillFilter(
  environment: BrowseEnvironment,
  rawSkills: string | undefined,
  allowedCanonicalSkillIds: readonly string[]
): NormalizedFixtureTaxonomySkillFilter {
  if (rawSkills === undefined) {
    return {
      state: "absent",
      canonicalSkillIds: [],
      fixtureSkillIdsByCanonical: new Map(),
    }
  }

  const allowed = new Set(allowedCanonicalSkillIds)
  const canonicalSkillIds = new Set<string>()
  for (const rawSkill of rawSkills.split(",")) {
    const candidate = normalizedFilterToken(rawSkill)
    if (!candidate) {
      return {
        state: "invalid",
        canonicalSkillIds: [],
        fixtureSkillIdsByCanonical: new Map(),
      }
    }

    const legacyAlias = usesDevTestBrowseTaxonomy(environment)
      ? SERVICE_SKILL_ALIASES.find((alias) =>
          alias.fixtureSkillIds.includes(candidate)
        )
      : undefined
    const canonicalSkillId = allowed.has(candidate)
      ? candidate
      : legacyAlias?.canonicalSkillId
    if (!canonicalSkillId || !allowed.has(canonicalSkillId)) {
      return {
        state: "invalid",
        canonicalSkillIds: [],
        fixtureSkillIdsByCanonical: new Map(),
      }
    }
    canonicalSkillIds.add(canonicalSkillId)
  }

  const sortedCanonicalIds = [...canonicalSkillIds].sort()
  return {
    state: "valid",
    canonicalSkillIds: sortedCanonicalIds,
    fixtureSkillIdsByCanonical: new Map(
      sortedCanonicalIds.map((canonicalSkillId) => {
        const ids = new Set([canonicalSkillId])
        if (usesDevTestBrowseTaxonomy(environment)) {
          const alias = SERVICE_SKILL_ALIASES.find(
            (item) => item.canonicalSkillId === canonicalSkillId
          )
          for (const fixtureId of alias?.fixtureSkillIds ?? []) {
            ids.add(fixtureId)
          }
        }
        return [canonicalSkillId, [...ids]] as const
      })
    ),
  }
}

export function fixtureMatchesTaxonomySkillFilter(
  recordSkillIds: readonly string[],
  filter: NormalizedFixtureTaxonomySkillFilter
): boolean {
  if (filter.state === "absent") {
    return true
  }
  if (filter.state === "invalid") {
    return false
  }

  const recordKeys = new Set(recordSkillIds)
  return filter.canonicalSkillIds.every((canonicalSkillId) =>
    (filter.fixtureSkillIdsByCanonical.get(canonicalSkillId) ?? []).some(
      (skillId) => recordKeys.has(skillId)
    )
  )
}

function flattenRecords<T>(
  records: Record<string, readonly T[]>
): readonly T[] {
  return Object.values(records).flat()
}

function sortedDifference(
  actual: Iterable<string | null | undefined>,
  supported: ReadonlySet<string>
): readonly string[] {
  return [
    ...new Set(
      [...actual].filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    ),
  ]
    .filter((id) => !supported.has(id))
    .sort((left, right) => left.localeCompare(right))
}

function aliasTargetsForSlot(
  aliases: readonly FixtureTaxonomyAlias[],
  slot: "category" | "subcategory",
  canonicalIdentities: ReadonlySet<string>
): readonly string[] {
  return aliases.flatMap((alias) =>
    !canonicalIdentities.has(alias.canonicalKey)
      ? []
      : slot === "category" && alias.slot === "root"
        ? alias.fixtureCategoryIds
        : slot === "subcategory" && alias.slot !== "root"
          ? alias.fixtureSubcategoryIds
          : []
  )
}

/** Pure, slot-preserving diagnostic derivation for copied fixture records. */
export function deriveFixtureTaxonomyGaps(
  canonicalIdentities: FixtureTaxonomyCanonicalIdentityInput,
  records: FixtureTaxonomyDiagnosticRecords
): Readonly<{
  unmappedShopCategoryIds: readonly string[]
  unmappedShopSubcategoryIds: readonly string[]
  unmappedServiceCategoryIds: readonly string[]
  unmappedServiceSubcategoryIds: readonly string[]
  unmappedProviderCategoryIds: readonly string[]
  unmappedProviderSubcategoryIds: readonly string[]
  unmappedFixtureCategoryIds: readonly string[]
  unmappedFixtureSkillIds: readonly string[]
}> {
  const canonicalShopCategories = new Set(canonicalIdentities.shopCategoryIds)
  const canonicalShopSubcategories = new Set(
    canonicalIdentities.shopSubcategoryIds
  )
  const canonicalServiceCategories = new Set(
    canonicalIdentities.serviceCategoryIds
  )
  const canonicalServiceSubcategories = new Set(
    canonicalIdentities.serviceSubcategoryIds
  )
  const canonicalSkills = new Set(canonicalIdentities.serviceSkillIds)
  const supportedShopCategories = new Set([
    ...canonicalShopCategories,
    ...aliasTargetsForSlot(
      SHOP_CATEGORY_ALIASES,
      "category",
      canonicalShopCategories
    ),
  ])
  const supportedShopSubcategories = new Set([
    ...canonicalShopSubcategories,
    ...aliasTargetsForSlot(
      SHOP_CATEGORY_ALIASES,
      "subcategory",
      canonicalShopSubcategories
    ),
  ])
  const supportedServiceCategories = new Set([
    ...canonicalServiceCategories,
    ...aliasTargetsForSlot(
      SERVICES_CATEGORY_ALIASES,
      "category",
      canonicalServiceCategories
    ),
  ])
  const supportedServiceSubcategories = new Set([
    ...canonicalServiceSubcategories,
    ...aliasTargetsForSlot(
      SERVICES_CATEGORY_ALIASES,
      "subcategory",
      canonicalServiceSubcategories
    ),
  ])
  const supportedSkills = new Set([
    ...canonicalSkills,
    ...SERVICE_SKILL_ALIASES.flatMap((alias) =>
      canonicalSkills.has(alias.canonicalSkillId) ? alias.fixtureSkillIds : []
    ),
  ])

  const unmappedShopCategoryIds = sortedDifference(
    records.shopListings.map((record) => record.categoryId),
    supportedShopCategories
  )
  const unmappedShopSubcategoryIds = sortedDifference(
    records.shopListings.map((record) => record.subcategoryId),
    supportedShopSubcategories
  )
  const unmappedServiceCategoryIds = sortedDifference(
    records.services.map((record) => record.categoryId),
    supportedServiceCategories
  )
  const unmappedServiceSubcategoryIds = sortedDifference(
    records.services.map((record) => record.subcategoryId),
    supportedServiceSubcategories
  )
  const unmappedProviderCategoryIds = sortedDifference(
    records.providers.flatMap((record) => record.categoryIds),
    supportedServiceCategories
  )
  const unmappedProviderSubcategoryIds: readonly string[] = []

  return {
    unmappedShopCategoryIds,
    unmappedShopSubcategoryIds,
    unmappedServiceCategoryIds,
    unmappedServiceSubcategoryIds,
    unmappedProviderCategoryIds,
    unmappedProviderSubcategoryIds,
    unmappedFixtureCategoryIds: [
      ...new Set([
        ...unmappedShopCategoryIds,
        ...unmappedShopSubcategoryIds,
        ...unmappedServiceCategoryIds,
        ...unmappedServiceSubcategoryIds,
        ...unmappedProviderCategoryIds,
      ]),
    ].sort((left, right) => left.localeCompare(right)),
    unmappedFixtureSkillIds: sortedDifference(
      [
        ...records.services.flatMap((record) => record.skillIds),
        ...records.providers.flatMap((record) => record.skillIds),
      ],
      supportedSkills
    ),
  }
}

export function listFixtureTaxonomyAliases(
  canonicalIdentities: FixtureTaxonomyCanonicalIdentityInput = {
    shopCategoryIds: [],
    shopSubcategoryIds: [],
    serviceCategoryIds: [],
    serviceSubcategoryIds: [],
    serviceSkillIds: [],
  }
): Readonly<{
  shopCategories: readonly FixtureTaxonomyAlias[]
  serviceCategories: readonly FixtureTaxonomyAlias[]
  serviceSkills: readonly FixtureSkillAlias[]
  unmappedShopCategoryIds: readonly string[]
  unmappedShopSubcategoryIds: readonly string[]
  unmappedServiceCategoryIds: readonly string[]
  unmappedServiceSubcategoryIds: readonly string[]
  unmappedProviderCategoryIds: readonly string[]
  unmappedProviderSubcategoryIds: readonly string[]
  unmappedFixtureCategoryIds: readonly string[]
  unmappedFixtureSkillIds: readonly string[]
}> {
  const gaps = deriveFixtureTaxonomyGaps(canonicalIdentities, {
    shopListings: flattenRecords(SHOP_LISTING_RECORDS),
    services: flattenRecords(SERVICE_RECORDS),
    providers: flattenRecords(PROVIDER_RECORDS),
  })
  return {
    shopCategories: SHOP_CATEGORY_ALIASES,
    serviceCategories: SERVICES_CATEGORY_ALIASES,
    serviceSkills: SERVICE_SKILL_ALIASES,
    ...gaps,
  }
}
