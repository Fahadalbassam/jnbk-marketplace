import type {
  MetadataValue,
  PackageFeatureValue,
  ServiceGigContentLocale,
  ServiceGigPackageMode,
} from "@/lib/domain/services/gigs/types"

/**
 * Client-safe projection of the published Service authoring catalog.
 *
 * These types deliberately live apart from the `server-only` resolver so that
 * client wizard components can import them with `import type` without pulling
 * the release registries into the browser bundle. Every field here is derived
 * from a published release artifact; no governance provenance, label-review
 * status, launch gate or authority identifier is ever projected.
 */

export type ServiceAuthoringOption = Readonly<{
  value: string
  label: string
}>

/** One selectable leaf category, with its localized group heading. */
export type ServiceAuthoringCategoryOption = Readonly<{
  key: string
  label: string
  groupLabel: string
}>

export type ServiceAuthoringMetadataValueKind = MetadataValue["kind"]

export type ServiceAuthoringMetadataConstraints = Readonly<{
  min?: number
  max?: number
  step?: number
  integerOnly?: boolean
  maxSelections?: number
  allowOtherText?: boolean
  otherTextMaxLen?: number
  minLength?: number
  maxLength?: number
}>

export type ServiceAuthoringMetadataDefinition = Readonly<{
  key: string
  label: string
  valueKind: ServiceAuthoringMetadataValueKind
  required: boolean
  options: readonly ServiceAuthoringOption[]
  constraints: ServiceAuthoringMetadataConstraints
}>

export type ServiceAuthoringFeatureValueKind = PackageFeatureValue["kind"]

export type ServiceAuthoringFeatureDefinition = Readonly<{
  key: string
  label: string
  valueKind: ServiceAuthoringFeatureValueKind
  options: readonly ServiceAuthoringOption[]
}>

export type ServiceAuthoringExtraDefinition = Readonly<{
  key: string
  label: string
  isFastDelivery: boolean
}>

export type ServiceAuthoringServiceType = Readonly<{
  required: boolean
  groupKey: string | null
  groupLabel: string | null
  values: readonly ServiceAuthoringOption[]
}>

/** Everything the wizard may offer for exactly one selectable leaf category. */
export type ServiceAuthoringCategorySpec = Readonly<{
  categoryKey: string
  categoryLabel: string
  groupLabel: string
  pricingModeDefault: ServiceGigPackageMode
  serviceType: ServiceAuthoringServiceType
  metadata: readonly ServiceAuthoringMetadataDefinition[]
  featureRows: readonly ServiceAuthoringFeatureDefinition[]
  extras: readonly ServiceAuthoringExtraDefinition[]
  skills: readonly ServiceAuthoringOption[]
}>

/** Initial payload handed to the wizard by the server component. */
export type ServiceAuthoringCatalog = Readonly<{
  locale: ServiceGigContentLocale
  categories: readonly ServiceAuthoringCategoryOption[]
  category: ServiceAuthoringCategorySpec | null
}>
