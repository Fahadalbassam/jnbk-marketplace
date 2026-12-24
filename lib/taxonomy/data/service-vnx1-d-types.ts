export const SERVICE_VNX1_D_TAXONOMY_SCHEMA =
  "service-taxonomy-vnext-composition-authority/v1"
export const SERVICE_VNX1_D_TAXONOMY_ID =
  "service-taxonomy-vnext-composition-candidate-2026-08-10"
export const SERVICE_VNX1_D_TAXONOMY_VERSION = "0.2.0-candidate.1"

export const SERVICE_VNX1_D_AVAILABILITY_SCHEMA =
  "service-launch-availability-vnext-authority/v1"
export const SERVICE_VNX1_D_AVAILABILITY_ID =
  "service-launch-availability-vnext-candidate-2026-08-10"
export const SERVICE_VNX1_D_AVAILABILITY_VERSION = "0.2.0-candidate.1"

export const SERVICE_VNX1_D_FACET_SCHEMA =
  "service-public-facets-vnext-authority/v1"
export const SERVICE_VNX1_D_FACET_ID =
  "service-public-facets-vnext-candidate-2026-08-10"
export const SERVICE_VNX1_D_FACET_VERSION = "0.1.0-candidate.1"

export const SERVICE_VNX1_D_MOBILE_SCHEMA =
  "jnbk.services-vnext-mobile-development-candidate/v1"
export const SERVICE_VNX1_D_MOBILE_ID =
  "service-taxonomy-vnext-mobile-development-candidate-2026-08-10"
export const SERVICE_VNX1_D_MOBILE_VERSION = "0.1.0-candidate.1"

export const SERVICE_VNX1_D_BUNDLE_ID =
  "service-release-bundle-vnext-review-candidate-2026-08-10"
export const SERVICE_VNX1_D_BUNDLE_VERSION = "0.2.0-candidate.1"

export const SERVICE_VNX1_D_MANIFEST_SCHEMA =
  "service-vnx1-d-availability-facets-mobile-bundle-authority-manifest/v1"
export const SERVICE_VNX1_D_MANIFEST_ID =
  "service-vnx1-d-availability-facets-mobile-bundle-authority-manifest-2026-08-10"
export const SERVICE_VNX1_D_MANIFEST_VERSION = "0.1.0-candidate.1"

export const SERVICE_VNX1_D_AVAILABILITY_STATES = [
  "ENABLED",
  "ENABLED_SELF_DECLARED",
  "COMING_SOON",
  "DISABLED",
  "PROHIBITED",
] as const

export const SERVICE_VNX1_D_EXPANSION_MODES = [
  "DIRECT_REUSE",
  "REKEY",
  "MERGE",
  "SPLIT_CHILD",
  "NET_NEW",
] as const

export const SERVICE_VNX1_D_DELIVERY_MODES = [
  "REMOTE",
  "ON_SITE",
  "HYBRID",
] as const

export type ServiceVnx1DAvailabilityState =
  (typeof SERVICE_VNX1_D_AVAILABILITY_STATES)[number]
export type ServiceVnx1DExpansionMode =
  (typeof SERVICE_VNX1_D_EXPANSION_MODES)[number]
export type ServiceVnx1DDeliveryMode =
  (typeof SERVICE_VNX1_D_DELIVERY_MODES)[number]

export type ServiceVnx1DLocalizedCandidate = Readonly<{
  en: string
  ar: string
  nativeReviewRequired: boolean
}>

export type ServiceVnx1DAuthorityPin = Readonly<{
  id: string
  version: string
  artifactPath: string
  sha256: string
}>

export type ServiceVnx1DReleasePosture = Readonly<{
  id: string
  domain: "services"
  version: string
  status: "candidate"
  generatedAt: "2026-08-10"
  timezone: "Asia/Riyadh"
  ownerApproved: false
  runtimeActive: false
  publishReady: false
}>

export type ServiceVnx1DTaxonomyComposition = Readonly<{
  schema: typeof SERVICE_VNX1_D_TAXONOMY_SCHEMA
  release: ServiceVnx1DReleasePosture
  components: Readonly<{
    structureCandidate: ServiceVnx1DAuthorityPin
    b2bVocabularyCandidate: ServiceVnx1DAuthorityPin
    b2bMigrationCandidate: ServiceVnx1DAuthorityPin
    b2bAuthorityManifest: ServiceVnx1DAuthorityPin
  }>
  compositionContract: Readonly<{
    bindingMode: "EXACT_SHA_REFERENCE_COMPOSITION"
    structureOnlyInput: true
    materializedLegacySkills: false
    flattenedSemanticRegistries: false
    categoryApplicabilityPreserved: true
    replacementDeprecationPreserved: true
    semanticRelationshipsPreserved: true
    runtimeManifestRegistration: false
    runtimeResolvableById: false
  }>
  summary: Readonly<Record<string, unknown>>
}>

export type ServiceVnx1DLegacyAvailabilityTrace = Readonly<{
  categoryKey: string
  state: ServiceVnx1DAvailabilityState
  carriedForward: boolean
  disposition:
    "CARRIED" | "NARROWED" | "SPLIT" | "SUPERSEDED" | "NOT_APPLICABLE"
  rationale: string
}>

export type ServiceVnx1DAvailabilityEntry = Readonly<{
  leafKey: string
  taxonomyNodeId: string
  rootKey: string
  groupKey: string
  labels: ServiceVnx1DLocalizedCandidate
  sourceLegacyLeafKeys: readonly string[]
  expansionMode: ServiceVnx1DExpansionMode
  legacyAvailabilityTrace: readonly ServiceVnx1DLegacyAvailabilityTrace[]
  candidateRecommendedState: ServiceVnx1DAvailabilityState
  candidateSelectable: boolean
  effectiveRuntimeActive: false
  effectiveRuntimeSelectable: false
  supportedDeliveryModes: readonly ServiceVnx1DDeliveryMode[]
  onSiteLocationRequirement: "NONE" | "OWNER_REVIEW_REQUIRED"
  publicLocationGranularity: "NONE" | "BROAD_AREA_ONLY_IF_APPROVED"
  privateLocationDetails: readonly string[]
  reasonCode: string
  rationale: string
  policyClassification: string
  regulatedOrHighRisk: boolean
  safetyReviewRequired: boolean
  credentialEvidenceReviewRequired: boolean
  credentialPosture: string
  prohibitedUnsupportedPosture:
    "NO_PROHIBITED_OR_DISABLED_AUTHORITY" | "FAIL_CLOSED_COMING_SOON"
  taxonomyLabelNativeReviewRequired: boolean
  arabicEditorialReviewRequired: true
  publicEvidenceSummary: Readonly<{
    ordinaryProfileCredentialSelfDeclarationPermitted: true
    selfDeclaredEvidenceSatisfiesCategoryGate: false
    enabledSelfDeclaredStateAuthorized: false
    jnbkReviewRequired: boolean
    publicationBlocked: boolean
    disclosure: ServiceVnx1DLocalizedCandidate
  }>
  privateEvidencePolicy: Readonly<{
    evidenceClasses: readonly string[]
    adminReviewRequired: boolean
    expiryRenewalPosture: string
    releaseGate: string
    publicDocumentContentAllowed: false
  }>
  dependencies: Readonly<{
    b2bDeferredSourceIds: readonly string[]
    gigCandidateId: string
    briefCandidateId: string
    taxonomyComponentId: string
    policyEvidenceSources: readonly string[]
  }>
  ownerApproved: false
  runtimeActive: false
  publishReady: false
  ownerReviewRequired: true
}>

export type ServiceVnx1DAvailabilityCandidate = Readonly<{
  schema: typeof SERVICE_VNX1_D_AVAILABILITY_SCHEMA
  release: ServiceVnx1DReleasePosture
  pinnedAuthorities: Readonly<Record<string, ServiceVnx1DAuthorityPin>>
  entries: readonly ServiceVnx1DAvailabilityEntry[]
  summary: Readonly<Record<string, unknown>>
}>

export type ServiceVnx1DFacetValue = Readonly<{
  id: string
  labels?: ServiceVnx1DLocalizedCandidate
}>

export type ServiceVnx1DFacetDefinition = Readonly<{
  id: string
  publicKey: string
  labels: ServiceVnx1DLocalizedCandidate
  dataType: "ENUM" | "MULTI_ENUM" | "BOOLEAN" | "BOUNDED_INTEGER"
  allowedValues: readonly ServiceVnx1DFacetValue[]
  numericRule: Readonly<{
    min: number
    max: number
    integerOnly: true
  }> | null
  applicableLeafKeys: readonly string[]
  sourceAuthority: Readonly<{
    kind: "TAXONOMY" | "GIG_FIELD" | "B2B_CONTEXT" | "AVAILABILITY"
    id: string
    fieldOrRegistry: string
  }>
  candidateFilterEligible: true
  filterable: false
  sortable: false
  runtimeFilterable: false
  runtimeSortable: false
  cardinality: "SINGLE" | "MULTI"
  maxSelections: number
  publicDtoProjection:
    "STABLE_ID_ONLY" | "BOOLEAN_ONLY" | "BOUNDED_INTEGER_ONLY"
  nativeReviewRequired: boolean
  ownerApproved: false
  provenance: readonly string[]
}>

export type ServiceVnx1DFacetAuthority = Readonly<{
  schema: typeof SERVICE_VNX1_D_FACET_SCHEMA
  release: ServiceVnx1DReleasePosture
  pinnedAuthorities: Readonly<Record<string, ServiceVnx1DAuthorityPin>>
  queryContract: Readonly<{
    authorityOnly: true
    routeImplemented: false
    indexesDefined: false
    indexesApplied: false
    maxFilters: number
    maxValuesPerFilter: number
    maxLimit: number
    exactKeysOnly: true
    arbitraryTextSearch: false
    arbitrarySort: false
    arbitraryProjection: false
    rawAggregation: false
  }>
  definitions: readonly ServiceVnx1DFacetDefinition[]
  leafFacetBindings: Readonly<Record<string, readonly string[]>>
  leafValueBindings: Readonly<
    Record<string, Readonly<Record<string, readonly string[]>>>
  >
  privateFacetCandidates: readonly Readonly<{
    key: string
    reasonCode: string
  }>[]
  rejectedFacetCandidates: readonly Readonly<{
    key: string
    reasonCode: string
  }>[]
  summary: Readonly<Record<string, unknown>>
}>

export type ServiceVnx1DMobileNode = Readonly<{
  key: string
  slug: string
  parentKey: string | null
  ancestryKeys: readonly string[]
  depth: number
  nodeKind: "root" | "group" | "leaf"
  candidateStatus: "candidate"
  labels: ServiceVnx1DLocalizedCandidate
  candidateSelectable: boolean
  runtimeActive: false
  effectiveSelectable: false
  recommendedAvailabilityState: ServiceVnx1DAvailabilityState | null
  unresolvedPublicGateSummary: Readonly<Record<string, boolean>> | null
  pricingMode: "packages" | "fixed" | "fixed-unit" | null
  packageContractSummary: Readonly<Record<string, unknown>> | null
  serviceType: Readonly<Record<string, unknown>> | null
  supportedDeliveryModes: readonly ServiceVnx1DDeliveryMode[]
  publicFacetIds: readonly string[]
  publicFacetValues: Readonly<Record<string, readonly string[]>>
}>

export type ServiceVnx1DMobileExport = Readonly<{
  schema: typeof SERVICE_VNX1_D_MOBILE_SCHEMA
  release: ServiceVnx1DReleasePosture &
    Readonly<{
      contractStatus: "development-candidate"
      effectiveSelectable: false
    }>
  authorities: Readonly<Record<string, ServiceVnx1DAuthorityPin>>
  localization: Readonly<{
    supportedLocales: readonly ["en", "ar"]
    arabicDirection: "rtl"
    englishDirection: "ltr"
    stableIdsDirectionNeutral: true
  }>
  nodes: readonly ServiceVnx1DMobileNode[]
  facetDefinitions: readonly ServiceVnx1DFacetDefinition[]
  summary: Readonly<Record<string, unknown>>
}>

export type ServiceVnx1DFacetQuery = Readonly<{
  leafKey: string
  filters: readonly Readonly<{
    facetKey: string
    values: readonly (string | number | boolean)[]
  }>[]
  limit: number
}>
