import "server-only"

import shopCatalogJson from "@/data/catalog/shop-catalog.candidate.v0.1.json"
import shopWizardJson from "@/data/taxonomy/shop/shop-wizard-schema.candidate.v0.1.json"
import {
  shopTaxonomyData,
  type ShopTaxonomyData,
} from "@/lib/taxonomy/data/shop-taxonomy-data"
import type {
  ShopAspectProfile,
  ShopBrand,
  ShopModel,
  TaxonomyRelease,
} from "@/lib/taxonomy/types"

import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"

export type ShopWizardData = Readonly<{
  release: TaxonomyRelease
  globalSteps: readonly Readonly<Record<string, unknown>>[]
  fieldUiDefaults: Readonly<Record<string, unknown>>
  baseFields: Readonly<Record<string, unknown>>
  listingContract: Readonly<Record<string, unknown>>
  attributeDefinitions: readonly Readonly<Record<string, unknown>>[]
  profiles: readonly ShopAspectProfile[]
  extrasCatalog: readonly Readonly<Record<string, unknown>>[]
  pricingRules: Readonly<Record<string, unknown>>
  rules: Readonly<Record<string, unknown>>
  uiRules: Readonly<Record<string, unknown>>
}>

export type ShopCatalogData = Readonly<{
  release: TaxonomyRelease
  brands: readonly ShopBrand[]
  models: readonly ShopModel[]
  brandDomains: readonly Readonly<{
    key: string
    brandIds?: readonly string[]
    modelIds?: readonly string[]
  }>[]
  allowedByCategoryKey: readonly Readonly<{
    categoryKey: string
    brandIds?: readonly string[]
    modelIds?: readonly string[]
  }>[]
  categoryOverrides: readonly Readonly<{
    categoryKey: string
    profileKey: string
    fieldOverrides?: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  }>[]
}>

export const shopWizardData = deepFreeze(
  shopWizardJson as unknown as ShopWizardData
)
export const shopCatalogData = deepFreeze(
  shopCatalogJson as unknown as ShopCatalogData
)

export { shopTaxonomyData }
export type { ShopTaxonomyData }
