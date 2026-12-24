import "server-only"

import shopTaxonomyJson from "@/data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import type { TaxonomyCategory, TaxonomyRelease } from "@/lib/taxonomy/types"

export type ShopTaxonomyData = Readonly<{
  release: TaxonomyRelease
  currency: string
  roots: readonly string[]
  categories: readonly TaxonomyCategory[]
}>

export const shopTaxonomyData = deepFreeze(
  shopTaxonomyJson as unknown as ShopTaxonomyData
)
