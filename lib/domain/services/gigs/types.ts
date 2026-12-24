import type { UploadPublicBindingMediaFreezeCoreV4 } from "@/lib/uploads/contracts"
import type { ServiceFulfillmentIntentV1 } from "@/lib/contracts/services/service-fulfillment-v1"

export type ServiceGigContentLocale = "ar" | "en"
export type ServiceGigPackageMode = "packages" | "fixed" | "fixed-unit"
export type ServiceGigPackageTier =
  "basic" | "standard" | "premium" | "fixed" | "unit"

export type MoneyReference = Readonly<{
  amount: string
  currency: string
}>

export type StoredServiceMoney = Readonly<{
  currencyCode: string
  amountMinor: bigint
  minorUnitExponent: number
  pricingPolicyVersion: string
}>

export type CanonicalStoredServiceMoney = Readonly<{
  currencyCode: string
  amountMinor: string
  minorUnitExponent: number
  pricingPolicyVersion: string
}>

export type ServiceTypeSelection = Readonly<{
  groupKey: string
  valueKey: string
}>

export type MetadataValue =
  | Readonly<{ kind: "text"; value: string }>
  | Readonly<{ kind: "integer"; value: string }>
  | Readonly<{ kind: "boolean"; value: boolean }>
  | Readonly<{ kind: "single"; optionKey: string; otherText?: string }>
  | Readonly<{
      kind: "multi"
      optionKeys: readonly string[]
      otherText?: string
    }>

export type PackageFeatureValue =
  | Readonly<{ kind: "boolean"; value: boolean }>
  | Readonly<{ kind: "integer"; value: string }>
  | Readonly<{ kind: "single"; optionKey: string }>
  | Readonly<{ kind: "multi"; optionKeys: readonly string[] }>

export type ServiceGigPackage = Readonly<{
  packageId: string
  tierKey: ServiceGigPackageTier
  title: string
  description: string
  price: MoneyReference
  deliveryDays: number
  revisions:
    | Readonly<{ kind: "count"; count: number }>
    | Readonly<{ kind: "not_included" }>
  unit?: Readonly<{
    unitKey: string
    minimumQuantity: number
    maximumQuantity?: number
  }>
  featureValues: Readonly<Record<string, PackageFeatureValue>>
}>

export type ServiceGigExtraSelection = Readonly<{
  extraKey: string
  priceEffect: MoneyReference
  additionalDeliveryDays: number
  displayOrder: number
}>

export type BuyerRequirementTemplate = Readonly<{
  definitionKeys: readonly string[]
  selectedKeys: readonly string[]
}>

/** Pure client reference; it carries no storage, scan, or delivery authority. */
export type GovernedServiceMediaReference = Readonly<{
  uploadId: string
  intendedPurpose: "service_media"
  displayOrder: number
  caption?: string
  altText?: string
}>

export type GovernedMediaReference = Readonly<{
  uploadId: string
  purpose: "service_media"
  parentType: "service_gig"
  parentId: string
  contentSha256: string
  finalizedObjectVersion: string
  approvedDerivativeId: string
  deliveryClass: "public-derivative"
  scanPolicyVersion: string
  moderationPolicyVersion: string
  retentionPolicyVersion: string
}>

export type ServiceGigDraftContent = Readonly<{
  /** Versioned extension. Absent only on historical content; never default when reading. */
  fulfillmentIntent?: ServiceFulfillmentIntentV1
  contentLocale: ServiceGigContentLocale
  title: string
  description: string
  categoryKey: string | null
  selectedSkillIds: readonly string[]
  serviceType: ServiceTypeSelection | null
  metadataValues: Readonly<Record<string, MetadataValue>>
  packageMode: ServiceGigPackageMode
  packages: readonly ServiceGigPackage[]
  extras: readonly ServiceGigExtraSelection[]
  buyerRequirementTemplate: BuyerRequirementTemplate
  mediaUploadIds: readonly string[]
}>

export type ReleaseKind =
  "service-taxonomy" | "service-gig-schema" | "service-brief-schema"

export type ServiceGigReleaseStatus =
  | "candidate"
  | "candidate-translation-review-required"
  | "draft"
  | "published"
  | "deprecated"

export type ResolvedReleaseRef = Readonly<{
  kind: ReleaseKind
  id: string
  version: string
  status: ServiceGigReleaseStatus
  artifactSha256: string
}>

export type ResolvedMetadataType =
  | "boolean"
  | "number"
  | "string"
  | "single-select"
  | "multi-select"
  | "string-list"
  | "text"
  | "textarea"
  | "files"

export type ResolvedMetadataDefinition = Readonly<{
  key: string
  type: ResolvedMetadataType
  required: boolean
  clientWritable: boolean
  options: readonly string[]
  constraints: Readonly<{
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
}>

export type ResolvedPackageFeatureDefinition = Readonly<{
  key: string
  type: "boolean" | "number" | "single-select" | "multi-select"
  required: boolean
  options: readonly string[]
  min?: number
  max?: number
  integerOnly?: boolean
}>

export type ResolvedBuyerRequirementDefinition = Readonly<{
  key: string
  required: boolean
}>

export type ResolvedServiceGigValidationContext = Readonly<{
  environment: "production" | "development" | "test"
  releaseAccess: "published-only" | "candidate-review"
  releaseUsage: "new-draft" | "existing-draft"
  taxonomyRelease: ResolvedReleaseRef
  gigSchemaRelease: ResolvedReleaseRef
  briefSchemaRelease: ResolvedReleaseRef | null
  category: Readonly<{
    key: string
    domain: "services"
    nodeType: "leaf"
    selectable: true
    active: boolean
  }>
  skills: readonly Readonly<{
    id: string
    active: boolean
    categoryKeys: readonly string[]
  }>[]
  metadataDefinitions: readonly ResolvedMetadataDefinition[]
  serviceType: Readonly<{
    required: boolean
    groupKey?: string
    allowedValues: readonly string[]
  }>
  packageFeatures: readonly ResolvedPackageFeatureDefinition[]
  allowedExtras: readonly Readonly<{
    key: string
    allowZeroEffect: boolean
  }>[]
  allowedUnitKeys: readonly string[]
  buyerRequirements: readonly ResolvedBuyerRequirementDefinition[]
  contactPolicyVersion: string | null
  pricingPolicyVersion: string | null
  retentionPolicyVersion: string | null
}>

export type ServiceGigBilingualLabel = Readonly<{
  en: string
  ar: string
}>

export type ServiceGigStableLabel = Readonly<{
  key: string
  labels: ServiceGigBilingualLabel
}>

export type ResolvedServiceGigSchemaPresentation = Readonly<{
  categoryBreadcrumb: readonly ServiceGigStableLabel[]
  skills: readonly ServiceGigStableLabel[]
  metadataFields: readonly ServiceGigStableLabel[]
  metadataOptions: readonly Readonly<{
    fieldKey: string
    options: readonly ServiceGigStableLabel[]
  }>[]
  serviceTypeGroup: ServiceGigStableLabel | null
  serviceTypeValues: readonly ServiceGigStableLabel[]
  packageFeatures: readonly ServiceGigStableLabel[]
  extras: readonly ServiceGigStableLabel[]
  buyerRequirements: readonly ServiceGigStableLabel[]
}>

export type ServiceGigBeneficiaryPublicationReadyState =
  "READY" | "NOT_READY" | "UNKNOWN"

export type ServiceGigReadinessBlockingCode =
  | "INVALID_CONTENT"
  | "RELEASE_CONTEXT_UNAVAILABLE"
  | "RELEASE_NOT_AUTHORIZED"
  | "PRICING_POLICY_UNAVAILABLE"
  | "CONTACT_POLICY_UNAVAILABLE"
  | "BRIEF_CONTEXT_UNAVAILABLE"
  | "MEDIA_REFERENCE_INVALID"
  | "MEDIA_EVIDENCE_UNAVAILABLE"
  | "PROVIDER_ELIGIBILITY_UNAVAILABLE"
  | "RETENTION_POLICY_UNAVAILABLE"
  | "SETTLEMENT_BENEFICIARY_REQUIRED"
  | "SETTLEMENT_BENEFICIARY_AUTHORITY_UNAVAILABLE"

export type SettlementBeneficiaryPublicationAuthoritySnapshot = Readonly<{
  beneficiaryId: string
  beneficiaryVersion: number
  evaluatorVersion: "settlement-beneficiary-publication-readiness-v1"
  decidedAt: string
}>

export type ServiceGigReadinessResult = Readonly<{
  ready: boolean
  previewReady: boolean
  blockingCodes: readonly ServiceGigReadinessBlockingCode[]
  issues: readonly import("@/lib/domain/services/gigs/issues").ServiceGigValidationIssue[]
  policyVersions: Readonly<{
    contact: string | null
    pricing: string | null
    retention: string | null
  }>
  releaseRefs: readonly ResolvedReleaseRef[]
  normalizedContent?: ServiceGigDraftContent
}>

export type ResolvedServiceGigSchemaSnapshot = Readonly<{
  category: ResolvedServiceGigValidationContext["category"]
  allowedSkills: readonly string[]
  selectedSkills: readonly string[]
  metadataDefinitions: readonly ResolvedMetadataDefinition[]
  serviceType: ResolvedServiceGigValidationContext["serviceType"]
  packageFeatures: readonly ResolvedPackageFeatureDefinition[]
  allowedExtras: ResolvedServiceGigValidationContext["allowedExtras"]
  buyerRequirements: readonly ResolvedBuyerRequirementDefinition[]
  pricingPolicyVersion: string
  presentation: ResolvedServiceGigSchemaPresentation
}>

export type ProviderCapabilitySnapshot = Readonly<{
  providerProfileId: string
  providerProfileVersion: number
  capabilityCodes: readonly ["services.provider", "service.publish"]
  capabilityDecision: "allowed"
  capabilityPolicyVersion: string
  decidedAt: string
}>

export type ProviderPublicSnapshot = Readonly<{
  providerProfileId: string
  publicHandle: string
  displayLabel: string
  approvedAvatarDerivativeId: string | null
  approvedAvatarSha256: string | null
}>

export type ServiceGigSnapshotInput = Readonly<{
  serviceId: string
  publicationId: string
  revision: number
  sourceDraftVersion: number
  releaseRefs: Readonly<{
    taxonomy: ResolvedReleaseRef
    gigSchema: ResolvedReleaseRef
    briefSchema: ResolvedReleaseRef | null
  }>
  resolvedSchemaSnapshot: ResolvedServiceGigSchemaSnapshot
  content: ServiceGigDraftContent
  normalizedMoney: readonly CanonicalStoredServiceMoney[]
  mediaBindings: readonly GovernedMediaReference[]
  providerPublicSnapshot: ProviderPublicSnapshot
  providerCapabilitySnapshot: ProviderCapabilitySnapshot
  beneficiaryPublicationAuthority: SettlementBeneficiaryPublicationAuthoritySnapshot
  createdAt: string
}>

export type ServiceGigImmutableSnapshot = Readonly<{
  canonicalizationVersion: "jnbk-json-c14n-v1"
  hashAlgorithm: "sha256"
  resolvedSchemaSnapshotHash: `sha256:${string}`
  publicationSnapshotHash: `sha256:${string}`
  snapshot: ServiceGigSnapshotInput
}>

/**
 * The unversioned snapshot names above are the historical schema-v1 contract.
 * They stay readable for retained publications, but are never P4 public
 * eligibility authority and are never promoted in place.
 */
export type ServiceGigSnapshotInputV1 = ServiceGigSnapshotInput
export type ServiceGigImmutableSnapshotV1 = ServiceGigImmutableSnapshot

export const SERVICE_GIG_PUBLICATION_SNAPSHOT_SCHEMA_VERSION_V2 = 2 as const

export type ServiceGigPublishedArtifactRefV2 = Readonly<{
  id: string
  version: string
  status: "published"
  artifactSha256: string
}>

/** Exact published bundle plus its four publication-time component artifacts. */
export type ServiceGigPublishedReleaseAuthorityV2 = Readonly<{
  bundle: ServiceGigPublishedArtifactRefV2
  taxonomy: ServiceGigPublishedArtifactRefV2
  gigSchema: ServiceGigPublishedArtifactRefV2
  briefSchema: ServiceGigPublishedArtifactRefV2
  availability: ServiceGigPublishedArtifactRefV2
}>

export type ServiceGigPublicationPolicyAuthorityV2 = Readonly<{
  pricingPolicyVersion: string
  contactPolicyVersion: string
  publicationPolicyVersion: string
  retentionPolicyVersion: string
}>

/** Minimal verified-phone evidence. It deliberately contains no phone value. */
export type ServiceGigPhoneAuthoritySnapshotV2 = Readonly<{
  evidenceId: string
  evidenceVersion: 1
  verifiedAt: string
  decidedAt: string
}>

/** Minimal Agreement evidence. It deliberately contains no document body. */
export type ServiceGigAgreementAuthoritySnapshotV2 = Readonly<{
  acceptanceId: string
  acceptanceSchemaVersion: 1
  agreementKey: "PROVIDER_AGREEMENT"
  agreementVersion: string
  agreementContentHash: string
  acceptedAt: string
  decidedAt: string
}>

export type ServiceGigProviderTierAuthoritySnapshotV2 = Readonly<{
  tier: "standard" | "jnbk_verified_active"
  policyVersion: string
  decidedAt: string
}>

export type ServiceGigValidationAuthoritySnapshotV2 = Readonly<{
  evaluatorVersion: string
  authorityDigest: `sha256:${string}`
  validatedAt: string
}>

export type ServiceGigPublicationMediaDecisionV2 = Readonly<{
  decisionId: string
  decisionType:
    "MALWARE_SCAN" | "MEDIA_INTEGRITY" | "IMAGE_SAFETY" | "CONTENT_MODERATION"
  result: "SAFE"
  decisionSource: "SCANNER" | "MODERATOR" | "GOVERNANCE"
  policyId: string
  policyVersion: string
  sourceManifestDigest: string
  attemptId: string
  leaseId: string
  governanceEpoch: number
  acceptedOrder: number
  acceptedUploadVersion: number
  normalizedEvidenceDigest: string
}>

/**
 * Publication-owned projection of one final ordered media binding. This is not
 * an upload document and contains no bucket, object key, provider payload, URL,
 * filename, reviewer identity, or client-selected authority.
 */
export type ServiceGigPublicationMediaFreezeV2 = Readonly<{
  core: UploadPublicBindingMediaFreezeCoreV4
  parentAuthorityVersion: number
  sourceServiceVersion: number
  publicBindingReferenceVersion: number
  decisions: readonly [
    ServiceGigPublicationMediaDecisionV2 &
      Readonly<{ decisionType: "MALWARE_SCAN" }>,
    ServiceGigPublicationMediaDecisionV2 &
      Readonly<{ decisionType: "MEDIA_INTEGRITY" }>,
    ServiceGigPublicationMediaDecisionV2 &
      Readonly<{ decisionType: "IMAGE_SAFETY" }>,
    ServiceGigPublicationMediaDecisionV2 &
      Readonly<{ decisionType: "CONTENT_MODERATION" }>,
  ]
  mediaFreezeCoreDigest: string
  finalRoot: Readonly<{
    rootVersion: number
    referenceEpoch: number
    activeReferenceCount: number
    activeReferenceSetDigest: string
  }>
}>

export type ServiceGigSnapshotInputV2 = Readonly<{
  serviceId: string
  publicationId: string
  ownerUserId: string
  providerProfileId: string
  revision: number
  sourceDraftVersion: number
  releaseAuthority: ServiceGigPublishedReleaseAuthorityV2
  resolvedSchemaSnapshot: ResolvedServiceGigSchemaSnapshot
  content: ServiceGigDraftContent
  normalizedMoney: readonly CanonicalStoredServiceMoney[]
  startingPrice: CanonicalStoredServiceMoney
  policyAuthority: ServiceGigPublicationPolicyAuthorityV2
  providerPublicSnapshot: ProviderPublicSnapshot
  providerCapabilitySnapshot: ProviderCapabilitySnapshot
  phoneAuthority: ServiceGigPhoneAuthoritySnapshotV2
  agreementAuthority: ServiceGigAgreementAuthoritySnapshotV2
  beneficiaryPublicationAuthority: SettlementBeneficiaryPublicationAuthoritySnapshot
  providerTierAuthority: ServiceGigProviderTierAuthoritySnapshotV2
  validationAuthority: ServiceGigValidationAuthoritySnapshotV2
  orderedMedia: readonly ServiceGigPublicationMediaFreezeV2[]
  createdAt: string
}>

export type ServiceGigImmutableSnapshotV2 = Readonly<{
  schemaVersion: typeof SERVICE_GIG_PUBLICATION_SNAPSHOT_SCHEMA_VERSION_V2
  canonicalizationVersion: "jnbk-json-c14n-v1"
  hashAlgorithm: "sha256"
  resolvedSchemaSnapshotHash: `sha256:${string}`
  publicationSnapshotHash: `sha256:${string}`
  snapshot: ServiceGigSnapshotInputV2
}>

/**
 * Deliberately partial, non-authoritative public-safe fields. This is not the
 * T2B6 card/detail DTO and cannot prove activation or public eligibility.
 */
export type ServiceGigPublicationPublicIdentityProjectionV2 = Readonly<{
  serviceId: string
  revision: number
  contentLocale: ServiceGigContentLocale
  startingPrice: MoneyReference
  media: readonly Readonly<{
    displayOrder: number
    altText: string | null
    publicMediaRef: string
  }>[]
}>
