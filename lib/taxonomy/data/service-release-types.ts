import type {
  ServiceCategorySpec,
  ServiceSkill,
  TaxonomyCategory,
  TaxonomyRelease,
} from "@/lib/taxonomy/types"

export type ServiceTaxonomyMigrationAction =
  | "KEEP"
  | "MOVE"
  | "RENAME"
  | "MERGE"
  | "SPLIT"

export type ServiceTaxonomyCategoryMigrationMapping = Readonly<{
  fromKey: string
  action: ServiceTaxonomyMigrationAction
  toKeys: readonly string[]
  legacyAliases: readonly string[]
  reviewRequired: boolean
  sourceParentKey: string | null
  rationale: string
  aliasPolicy: string
}>

export type ServiceTaxonomyMigrationSummary = Readonly<{
  sourceNodeCount: number
  mappedNodeCount: number
  leafSourceCount: number
  leafMappedCount: number
  unmappedCount: number
  actionCounts: Readonly<Record<ServiceTaxonomyMigrationAction, number>>
}>

export type ServiceTaxonomyCategoryMigration = Readonly<{
  sourceReleaseId: string
  targetReleaseId: string
  mappings: readonly ServiceTaxonomyCategoryMigrationMapping[]
  summary: ServiceTaxonomyMigrationSummary
}>

export type ServiceTaxonomySplitBridgeReview = Readonly<{
  skillId: string
  splitCategoryKeys: readonly Readonly<{
    fromKey: string
    toKeys: readonly string[]
  }>[]
  reviewRequired: true
  note: string
}>

export type ServiceTaxonomyArabicLabelCollision = Readonly<{
  arLabel: string
  skillIds: readonly string[]
}>

export type ServiceTaxonomySemanticCurationStatus = "incomplete"

export type ServiceTaxonomySkillBridgeReview = Readonly<{
  bridgeCount: number
  sourceSkillCount: number
  splitBridgeReviews: readonly ServiceTaxonomySplitBridgeReview[]
  arabicLabelCollisions: readonly ServiceTaxonomyArabicLabelCollision[]
  semanticCurationStatus: ServiceTaxonomySemanticCurationStatus
  note: string
}>

export type ServiceTaxonomyData = Readonly<{
  release: TaxonomyRelease
  categories: readonly TaxonomyCategory[]
  skills: readonly ServiceSkill[]
  categoryMigration?: ServiceTaxonomyCategoryMigration
  semanticSkillCurationStatus?: string
  skillBridgeReview?: ServiceTaxonomySkillBridgeReview
}>

export type ServiceGigData = Readonly<{
  release: TaxonomyRelease
  metadataFields: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  optionSets: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>
  presetFieldDefinitions: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  featureRows: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  extras: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  serviceTypeGroups: readonly Readonly<Record<string, unknown>>[]
  categoryDefaultKeys: Readonly<Record<string, readonly string[]>>
  subcategoryAugmentKeys: Readonly<Record<string, readonly string[]>>
  categorySpecs: Readonly<Record<string, ServiceCategorySpec>>
}>

export type ServiceBriefData = Readonly<{
  release: TaxonomyRelease
  categoryBriefSpecs: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>
  publishFields: readonly string[]
  conditionalFields: Readonly<Record<string, unknown>>
  visibilityRules: Readonly<Record<string, unknown>>
}>
