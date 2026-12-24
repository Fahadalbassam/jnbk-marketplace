export const SERVICE_VNX1_C_EXPANSION_SCHEMA =
  "service-gig-brief-vnext-leaf-expansion-authority/v1"

export const SERVICE_VNX1_C_EXPANSION_ID =
  "service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10"

export const SERVICE_VNX1_C_EXPANSION_VERSION = "0.1.0-candidate.1"

export const SERVICE_VNX1_C_GIG_SCHEMA =
  "service-gig-schema-vnext-candidate/v1"

export const SERVICE_VNX1_C_GIG_ID =
  "service-gig-schema-vnext-candidate-2026-08-10"

export const SERVICE_VNX1_C_GIG_VERSION = "0.2.0-candidate.1"

export const SERVICE_VNX1_C_BRIEF_SCHEMA =
  "service-client-brief-schema-vnext-candidate/v1"

export const SERVICE_VNX1_C_BRIEF_ID =
  "service-brief-schema-vnext-candidate-2026-08-10"

export const SERVICE_VNX1_C_BRIEF_VERSION = "0.2.0-candidate.1"

export const SERVICE_VNX1_C_MANIFEST_SCHEMA =
  "service-vnx1-c-gig-brief-authority-manifest/v1"

export const SERVICE_VNX1_C_MANIFEST_ID =
  "service-vnx1-c-gig-brief-authority-manifest-2026-08-10"

export const SERVICE_VNX1_C_MANIFEST_VERSION = "0.1.0-candidate.1"

export const SERVICE_VNX1_C_EXPANSION_MODES = [
  "DIRECT_REUSE",
  "REKEY",
  "MERGE",
  "SPLIT_CHILD",
  "NET_NEW",
] as const

export const SERVICE_VNX1_C_PRICING_MODES = [
  "packages",
  "fixed",
  "fixed-unit",
] as const

export const SERVICE_VNX1_C_BRIEF_INPUT_TYPES = [
  "text",
  "textarea",
  "single-select",
  "multi-select",
  "file",
  "bullets",
  "links",
] as const

export type ServiceVnx1CExpansionMode =
  (typeof SERVICE_VNX1_C_EXPANSION_MODES)[number]

export type ServiceVnx1CPricingMode =
  (typeof SERVICE_VNX1_C_PRICING_MODES)[number]

export type ServiceVnx1CBriefInputType =
  (typeof SERVICE_VNX1_C_BRIEF_INPUT_TYPES)[number]

export type ServiceVnx1CLocalizedLabels = Readonly<{
  en: string
  ar: string
}>

export type ServiceVnx1CAuthorityPin = Readonly<{
  id: string
  version: string
  artifactPath: string
  sha256: string
}>

export type ServiceVnx1CDefinitionProvenance = Readonly<{
  kind: string
  sourceAuthorityIds: readonly string[]
  contributingLeafKeys: readonly string[]
}>

export type ServiceVnx1CPlannedMetadataField = Readonly<{
  key: string
  type: "text" | "number" | "boolean" | "single-select" | "multi-select"
  labels: ServiceVnx1CLocalizedLabels
  constraints: Readonly<Record<string, string | number | boolean>>
  localizedOptions?: readonly Readonly<{
    value: string
    labels: ServiceVnx1CLocalizedLabels
    translationReviewRequired: true
  }>[]
  translationReviewRequired: true
  provenance: ServiceVnx1CDefinitionProvenance
}>

export type ServiceVnx1CPlannedFeatureRow = Readonly<{
  key: string
  type: "number" | "boolean" | "single-select" | "multi-select"
  labels: ServiceVnx1CLocalizedLabels
  constraints: Readonly<Record<string, string | number | boolean>>
  translationReviewRequired: true
  provenance: ServiceVnx1CDefinitionProvenance
}>

export type ServiceVnx1CPlannedExtra = Readonly<{
  key: string
  labels: ServiceVnx1CLocalizedLabels
  scopeEffect: Readonly<{
    kind: "ADD_BOUNDED_QUANTITY"
    unitKey: string
    minQuantity: number
    maxQuantity: number
  }>
  translationReviewRequired: true
  provenance: ServiceVnx1CDefinitionProvenance
}>

export type ServiceVnx1CPlannedBriefField = Readonly<{
  key: string
  inputType: ServiceVnx1CBriefInputType
  labels: ServiceVnx1CLocalizedLabels
  helpTextLocalized: ServiceVnx1CLocalizedLabels
  constraints: Readonly<Record<string, string | number | boolean>>
  uploadPurpose?: "client_brief_attachment"
  translationReviewRequired: true
  sourceKind: "COMMON_REVIEWED_PATTERN" | "ROOT_PROFILE" | "GROUP_PROFILE"
  groupKey?: string
  provenance: ServiceVnx1CDefinitionProvenance
}>

export type ServiceVnx1CPackageContract =
  | Readonly<{
      kind: "TIERED"
      minTiers: 1
      maxTiers: 3
      requiredTierKeys: readonly ["basic"]
      optionalTierKeys: readonly ["standard", "premium"]
      allowTierGaps: false
    }>
  | Readonly<{ kind: "FIXED"; tierCount: 1 }>
  | Readonly<{
      kind: "FIXED_UNIT"
      tierCount: 1
      unitKey: string
      minQuantity: number
      maxQuantity: number
    }>

export type ServiceVnx1CExpansionLeaf = Readonly<{
  leafKey: string
  rootKey: string
  groupKey: string
  labels: ServiceVnx1CLocalizedLabels
  structureLaunchGate: string
  nativeReviewRequired: boolean
  sourceLegacyLeafKeys: readonly string[]
  expansionMode: ServiceVnx1CExpansionMode
  gigSchema: Readonly<{
    pricingModeDefault: ServiceVnx1CPricingMode
    packageContract: ServiceVnx1CPackageContract
    metadataRequiredKeys: readonly string[]
    metadataOptionalKeys: readonly string[]
    augmentKeys: readonly string[]
    featureRowKeys: readonly string[]
    allowedExtraKeys: readonly string[]
    serviceTypeRequirement: "REQUIRED" | "NONE"
    serviceTypeGroupKey: string | null
    allowedServiceTypeValues: readonly string[]
    rationale: string
  }>
  clientBrief: Readonly<{
    inheritedSourceKeys: readonly string[]
    fieldKeys: readonly string[]
    categorySpecificFieldKeys: readonly string[]
    requiredFieldKeys: readonly string[]
    fileFieldKeys: readonly string[]
    rationale: string
  }>
  vocabularyDependencies: Readonly<{
    requiredResolvedTargetIds: readonly string[]
    optionalResolvedTargetIds: readonly string[]
    deferredSourceIds: readonly string[]
  }>
  policy: Readonly<{
    translationReviewRequired: boolean
    safetyReviewRequired: boolean
    credentialPolicyRequired: boolean
    launchAvailabilityDeferred: true
    notes: readonly string[]
  }>
}>

export type ServiceVnx1CExpansionAuthority = Readonly<{
  schema: typeof SERVICE_VNX1_C_EXPANSION_SCHEMA
  release: Readonly<{
    id: typeof SERVICE_VNX1_C_EXPANSION_ID
    domain: "services"
    version: typeof SERVICE_VNX1_C_EXPANSION_VERSION
    status: "candidate"
    generatedAt: "2026-08-10"
    timezone: "Asia/Riyadh"
    ownerApproved: false
    runtimeActive: false
    publishReady: false
  }>
  pinnedAuthorities: Readonly<{
    structureCandidate: ServiceVnx1CAuthorityPin
    b2bVocabularyCandidate: ServiceVnx1CAuthorityPin
    b2bMigrationCandidate: ServiceVnx1CAuthorityPin
    b2bAuthorityManifest: ServiceVnx1CAuthorityPin
    legacyGigSchema: ServiceVnx1CAuthorityPin
    legacyBriefSchema: ServiceVnx1CAuthorityPin
  }>
  definitionPlan: Readonly<{
    metadataFields: readonly ServiceVnx1CPlannedMetadataField[]
    featureRows: readonly ServiceVnx1CPlannedFeatureRow[]
    extras: readonly ServiceVnx1CPlannedExtra[]
    briefFields: readonly ServiceVnx1CPlannedBriefField[]
  }>
  leaves: readonly ServiceVnx1CExpansionLeaf[]
  summary: Readonly<Record<string, unknown>>
}>

export type ServiceVnx1CGigCategorySpec = Readonly<{
  pricingModeDefault: ServiceVnx1CPricingMode
  serviceType:
    | Readonly<{ required: false }>
    | Readonly<{
        required: true
        groupKey: string
        allowedValues: readonly string[]
      }>
  metadata: Readonly<{
    required: readonly string[]
    optional: readonly string[]
  }>
  featureRows: readonly string[]
  allowedExtras: readonly string[]
}>

export type ServiceVnx1CGigCandidate = Readonly<{
  schema: typeof SERVICE_VNX1_C_GIG_SCHEMA
  release: Readonly<{
    id: typeof SERVICE_VNX1_C_GIG_ID
    domain: "services"
    version: typeof SERVICE_VNX1_C_GIG_VERSION
    status: "candidate"
    generatedAt: "2026-08-10"
    timezone: "Asia/Riyadh"
    source: string
    activationRule: string
    ownerApproved: false
    runtimeActive: false
    publishReady: false
  }>
  pinnedAuthorities: Readonly<{
    structureCandidate: ServiceVnx1CAuthorityPin
    b2bVocabularyCandidate: ServiceVnx1CAuthorityPin
    b2bMigrationCandidate: ServiceVnx1CAuthorityPin
    leafExpansionAuthority: ServiceVnx1CAuthorityPin
    legacyGigSchema: ServiceVnx1CAuthorityPin
  }>
  metadataFields: Readonly<
    Record<string, Readonly<Record<string, unknown>>>
  >
  optionSets: Readonly<
    Record<string, readonly Readonly<Record<string, unknown>>[]>
  >
  presetFieldDefinitions: Readonly<
    Record<string, Readonly<Record<string, unknown>>>
  >
  featureRows: Readonly<
    Record<string, Readonly<Record<string, unknown>>>
  >
  extras: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  serviceTypeGroups: readonly Readonly<Record<string, unknown>>[]
  categoryDefaultKeys: Readonly<Record<string, readonly string[]>>
  subcategoryAugmentKeys: Readonly<Record<string, readonly string[]>>
  categorySpecs: Readonly<Record<string, ServiceVnx1CGigCategorySpec>>
  packageContracts: Readonly<Record<string, ServiceVnx1CPackageContract>>
  expansionBinding: Readonly<{
    authorityId: typeof SERVICE_VNX1_C_EXPANSION_ID
    authorityVersion: typeof SERVICE_VNX1_C_EXPANSION_VERSION
    categoryProjection: "EXACT_136_LEAF_KEY_PROJECTION"
    packageProjection: "EXACT_EXPANSION_CONTRACT_PROJECTION"
    vocabularyProjection: "REFERENCE_ONLY_NO_DUPLICATED_APPLICABILITY"
  }>
  vocabularyDependencyPolicy: Readonly<{
    authorityId: typeof SERVICE_VNX1_C_EXPANSION_ID
    requiredResolvedTargetIdsMaterialized: false
    optionalResolvedTargetIdsMaterialized: false
    deferredSourceIdsMaterialized: false
    requiredResolvedTargetCount: 0
    deferredSourceCount: 65
    optionalContextOnly: true
  }>
  securityContract: Readonly<{
    allowUnknownKeys: false
    allowArbitraryObjectSchemas: false
    allowClientOwnedReleaseFields: false
    allowContactOrPaymentFields: false
    allowRawStorageKeys: false
    labelContent: "PLAIN_TEXT_ONLY"
    dynamicKeyPolicy: "REJECT_PROTOTYPE_DOLLAR_AND_UNEXPECTED_DOTTED_KEYS"
    maxArtifactBytes: 10_000_000
    maxStringLength: 10_000
    maxArrayLength: 20_000
    maxOptionsPerDefinition: 100
  }>
  summary: Readonly<Record<string, unknown>>
}>

export type ServiceVnx1CBriefFieldSpec = Readonly<{
  sectionKey: string
  definitionKey: string
  inputType: ServiceVnx1CBriefInputType
  required: boolean
  step: number
  labels: ServiceVnx1CLocalizedLabels
  helpTextLocalized: ServiceVnx1CLocalizedLabels
  constraints: Readonly<Record<string, string | number | boolean>>
  localizedOptions?: readonly Readonly<{
    value: string
    labels: ServiceVnx1CLocalizedLabels
    translationReviewRequired: true
  }>[]
  uploadPurpose?: "client_brief_attachment"
  translationReviewRequired: true
}>

export type ServiceVnx1CBuyerRequirementTemplate = Readonly<{
  definitionKeys: readonly string[]
  selectedKeys: readonly string[]
  mandatoryKeys: readonly string[]
}>

export type ServiceVnx1CBriefCandidate = Readonly<{
  schema: typeof SERVICE_VNX1_C_BRIEF_SCHEMA
  release: Readonly<{
    id: typeof SERVICE_VNX1_C_BRIEF_ID
    domain: "services"
    version: typeof SERVICE_VNX1_C_BRIEF_VERSION
    status: "candidate"
    generatedAt: "2026-08-10"
    timezone: "Asia/Riyadh"
    briefKind: "GIG_BOUND_PRIVATE_CLIENT_BRIEF"
    source: string
    activationRule: string
    ownerApproved: false
    runtimeActive: false
    publishReady: false
  }>
  pinnedAuthorities: Readonly<{
    structureCandidate: ServiceVnx1CAuthorityPin
    b2bVocabularyCandidate: ServiceVnx1CAuthorityPin
    leafExpansionAuthority: ServiceVnx1CAuthorityPin
    gigSchemaCandidate: ServiceVnx1CAuthorityPin
    legacyBriefSchema: ServiceVnx1CAuthorityPin
  }>
  answerKindMapping: Readonly<{
    text: "text"
    textarea: "text"
    bullets: "text"
    links: "text"
    "single-select": "single"
    "multi-select": "multi"
    file: "upload_ids"
  }>
  fieldDefinitions: Readonly<Record<string, ServiceVnx1CPlannedBriefField>>
  categoryBriefSpecs: Readonly<
    Record<string, readonly ServiceVnx1CBriefFieldSpec[]>
  >
  buyerRequirementTemplates: Readonly<
    Record<string, ServiceVnx1CBuyerRequirementTemplate>
  >
  categoryPolicyBindings: Readonly<
    Record<
      string,
      Readonly<{
        structureLaunchGate: string
        safetyReviewRequired: boolean
        credentialPolicyRequired: boolean
        launchAvailabilityDeferred: true
      }>
    >
  >
  gigBinding: Readonly<{
    gigSchemaReleaseId: typeof SERVICE_VNX1_C_GIG_ID
    gigSchemaVersion: typeof SERVICE_VNX1_C_GIG_VERSION
    categoryProjection: "EXACT_GIG_CATEGORY_SPEC_KEYS"
    buyerRequirementBridge: "EXACT_SECTION_KEY_REFERENCES"
    storesAnswersInGigSchema: false
    publicationSnapshotPolicy: "RELEASE_ID_AND_SHA256"
  }>
  marketplaceBriefCompatibility: Readonly<{
    status: "DEFERRED_NON_RUNTIME"
    excludedLegacyTopLevelKeys: readonly [
      "publishFields",
      "conditionalFields",
      "visibilityRules",
    ]
    activeCompatibilityFieldCount: 0
    consumedByClientBriefResolution: false
  }>
  linkPolicy: Readonly<{
    representation: "TEXT_ANSWER_ONLY"
    fetchBehavior: "NEVER_FETCH"
  }>
  securityContract: Readonly<{
    allowUnknownKeys: false
    allowClientOwnedReleaseFields: false
    allowContactOrPaymentFields: false
    allowCredentialsOrSecrets: false
    allowRawStorageKeys: false
    allowMarketplaceBriefBehavior: false
    governedUploadPurpose: "client_brief_attachment"
    maxArtifactBytes: 10_000_000
    maxStringLength: 20_000
    maxArrayLength: 20_000
    maxFieldsPerCategory: 50
    maxOptionsPerField: 100
  }>
  arabicReviewDictionary: Readonly<{
    status: "OWNER_NATIVE_REVIEW_REQUIRED"
    ownerApproved: false
    fields: readonly Readonly<{
      sectionKey: string
      enCandidate: string
      arCandidate: string
      helpTextEnCandidate: string
      helpTextArCandidate: string
      optionCandidates: readonly Readonly<{
        value: string
        enCandidate: string
        arCandidate: string
      }>[]
      translationReviewRequired: true
      contributingLeafKeys: readonly string[]
    }>[]
  }>
  summary: Readonly<Record<string, unknown>>
}>

export type ServiceVnx1CGigBriefAuthorityManifest = Readonly<{
  schema: typeof SERVICE_VNX1_C_MANIFEST_SCHEMA
  release: Readonly<{
    id: typeof SERVICE_VNX1_C_MANIFEST_ID
    domain: "services"
    version: typeof SERVICE_VNX1_C_MANIFEST_VERSION
    status: "candidate"
    generatedAt: "2026-08-10"
    timezone: "Asia/Riyadh"
    ownerApproved: false
    runtimeActive: false
    publishReady: false
  }>
  pinnedAuthorities: Readonly<{
    structureCandidate: ServiceVnx1CAuthorityPin
    b2bVocabularyCandidate: ServiceVnx1CAuthorityPin
    b2bMigrationCandidate: ServiceVnx1CAuthorityPin
    leafExpansionAuthority: ServiceVnx1CAuthorityPin
    legacyGigSchema: ServiceVnx1CAuthorityPin
    legacyBriefSchema: ServiceVnx1CAuthorityPin
    gigSchemaCandidate: ServiceVnx1CAuthorityPin
    briefSchemaCandidate: ServiceVnx1CAuthorityPin
  }>
  compositionContract: Readonly<Record<string, unknown>>
  pointerGuard: Readonly<Record<string, unknown>>
  securityReview: Readonly<Record<string, unknown>>
  compositionSummary: Readonly<Record<string, unknown>>
}>
