import type {
  BrowseCategory,
  BrowseOption,
  HierarchicalBrowseCategory,
} from "@/features/discovery-browse/types"

export type BrowseTaxonomySelection = Readonly<{
  category?: string
  subcategory?: string
}>

export type BrowseTaxonomyProjection = Readonly<{
  categories: readonly BrowseCategory[]
  hierarchicalCategories: readonly HierarchicalBrowseCategory[]
  skillOptions?: readonly BrowseOption[]
}>

export const BROWSE_SKILL_QUERY_MAX_LENGTH = 64
export const BROWSE_SKILL_RESULT_LIMIT_DEFAULT = 50
export const BROWSE_SKILL_RESULT_LIMIT_MAX = 100
