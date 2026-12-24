import type { Locale } from "@/lib/i18n/locales"

export type LocalizedText = Readonly<Record<Locale, string>>
export type TaxonomyDomain = "shop" | "services"
export type TaxonomyReleaseStatus =
  | "candidate"
  | "candidate-translation-review-required"
  | "draft"
  | "published"
  | "deprecated"

/**
 * Candidate data is intentionally unavailable unless a caller opts into review
 * mode. Public routes and publish commands should use `published-only`.
 */
export type TaxonomyAccessMode = "published-only" | "candidate-review"

export type ResolvedReleaseRef = Readonly<{
  id: string
  version: string
  status: TaxonomyReleaseStatus
}>

export type TaxonomyRelease = Readonly<{
  id: string
  domain: string
  version: string
  status: TaxonomyReleaseStatus
  generatedAt: string
  activationRule?: string
  [key: string]: unknown
}>

export type TaxonomyNodeType = "root" | "group" | "leaf"

export type TaxonomyCategory = Readonly<{
  key: string
  parentKey: string | null
  depth: number
  nodeType: TaxonomyNodeType
  labels: LocalizedText
  isLeaf: boolean
  selectable: boolean
  status: string
  sort?: number
  order?: number
  aspectProfileKey?: string | null
  brandDomainKey?: string | null
  [key: string]: unknown
}>

export type LocalizedValue = Readonly<{
  value: string
  usedFallback: boolean
}>

export type CategoryDisplayNode = Readonly<{
  key: string
  parentKey: string | null
  depth: number
  nodeType: TaxonomyNodeType
  label: string
  isLeaf: boolean
  selectable: boolean
}>

export type ShopAttributeOption = Readonly<{
  value: string | number
  labels: LocalizedText
}>

export type ShopAttributeBinding = Readonly<{
  key: string
  requirement: "required" | "optional"
  labels: LocalizedText
  description?: LocalizedText | null
  control: string
  valueType: string
  options: readonly ShopAttributeOption[]
  constraints: Readonly<Record<string, unknown>>
  allowedValuesSource?: string | null
  visibility?: Readonly<Record<string, unknown>> | null
  legacyExtra?: Readonly<Record<string, unknown>> | null
}>

export type ShopFormField = Readonly<{
  key: string
  step: string
  required: boolean
  ui?: Readonly<Record<string, unknown>>
  rules?: readonly Readonly<Record<string, unknown>>[]
}>

export type ShopFormSection = Readonly<{
  key: string
  title: LocalizedText
  layout: string
  fields: readonly ShopFormField[]
}>

export type ShopAspectProfile = Readonly<{
  key: string
  labels: LocalizedText
  bindings: readonly ShopAttributeBinding[]
  formOnlyFields?: readonly ShopAttributeBinding[]
  form?: Readonly<{
    title: LocalizedText
    sections: readonly ShopFormSection[]
    extras?: Readonly<Record<string, unknown>>
  }> | null
  status: string
}>

export type ShopBrand = Readonly<{
  id: string
  name: string
  labels: LocalizedText
  status: string
}>

export type ShopModel = Readonly<{
  id: string
  brandId: string
  name: string
  labels: LocalizedText
  status: string
}>

export type ResolvedShopField = ShopAttributeBinding &
  Readonly<{
    label: string
    descriptionText?: string
    optionsLocalized: readonly Readonly<{
      value: string | number
      label: string
    }>[]
    form?: ShopFormField
  }>

export type ShopListingWizardDefinition = Readonly<{
  releaseId: string
  releaseStatus: TaxonomyReleaseStatus
  category: CategoryDisplayNode
  breadcrumb: readonly CategoryDisplayNode[]
  profileKey: string
  profileLabel: string
  sections: readonly Readonly<{
    key: string
    label: string
    layout: string
    fields: readonly ResolvedShopField[]
  }>[]
  unsectionedFields: readonly ResolvedShopField[]
  brands: readonly Readonly<{ id: string; label: string }>[]
  models: readonly Readonly<{ id: string; brandId: string; label: string }>[]
  extras: Readonly<Record<string, unknown>>
  reviewWarnings: readonly string[]
}>

export type ServiceSkill = Readonly<{
  id: string
  slug: string
  labels: LocalizedText
  aliases: Readonly<Record<Locale, readonly string[]>>
  type: string
  weight: number
  isActive: boolean
  categoryKeys: readonly string[]
  related: readonly string[]
  status: string
}>

export type ServiceCategorySpec = Readonly<{
  pricingModeDefault: string
  serviceType?: Readonly<Record<string, unknown>>
  metadata: Readonly<{
    required: readonly string[]
    optional: readonly string[]
  }>
  featureRows: readonly string[]
  allowedExtras: readonly string[]
}>

export type ResolvedServiceMetadataType =
  | "boolean"
  | "number"
  | "single-select"
  | "multi-select"
  | "string-list"
  | "text"
  | "textarea"
  | "files"

export type ResolvedServiceMetadataConstraints = Readonly<{
  min?: number
  max?: number
  step?: number
  integerOnly?: boolean
  maxSelections?: number
  allowOtherText?: boolean
  otherTextMaxLen?: number
  maxLength?: number
  minLength?: number
}>

export type ResolvedServiceMetadataOption = Readonly<{
  value: string
  labels: LocalizedText
  label: string
}>

export type ResolvedServiceMetadataField = Readonly<{
  key: string
  type: ResolvedServiceMetadataType
  labels: LocalizedText
  label: string
  required: boolean
  options: readonly ResolvedServiceMetadataOption[]
  constraints: ResolvedServiceMetadataConstraints
  translationReviewRequired: boolean
}>

export type ResolvedServiceTypeAllowedValue = Readonly<{
  value: string
  labels: LocalizedText
  label: string
}>

export type ResolvedServiceType = Readonly<{
  required: boolean
  groupKey?: string
  groupLabels?: LocalizedText
  groupLabel?: string
  allowedValues?: readonly string[]
  allowedValuesLocalized?: readonly ResolvedServiceTypeAllowedValue[]
}>

export type ServiceGigWizardDefinition = Readonly<{
  taxonomyRelease: ResolvedReleaseRef
  gigSchemaRelease: ResolvedReleaseRef
  category: CategoryDisplayNode
  breadcrumb: readonly CategoryDisplayNode[]
  pricingModeDefault: string
  metadataFields: readonly ResolvedServiceMetadataField[]
  featureRows: readonly Readonly<{
    key: string
    label: string
    type: string
    translationReviewRequired: boolean
  }>[]
  allowedExtras: readonly Readonly<{
    key: string
    label: string
    translationReviewRequired: boolean
  }>[]
  serviceType: ResolvedServiceType
  reviewWarnings: readonly string[]
}>

export type ServiceBriefFieldDefinition = Readonly<{
  sectionKey: string
  inputType: string
  required: boolean
  step: number
  label: string
  helpText: string
  translationReviewRequired: boolean
}>

export type ServiceBriefDefinition = Readonly<{
  taxonomyRelease: ResolvedReleaseRef
  briefSchemaRelease: ResolvedReleaseRef
  category: CategoryDisplayNode
  fields: readonly ServiceBriefFieldDefinition[]
  reviewWarnings: readonly string[]
}>

export type ServiceSkillSearchResult = Readonly<{
  id: string
  slug: string
  label: string
  type: string
  weight: number
  categoryKeys: readonly string[]
}>
