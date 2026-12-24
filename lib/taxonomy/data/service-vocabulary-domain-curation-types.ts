import type {
  ServiceVocabularyAliasDisposition,
  ServiceVocabularyArabicReviewStatus,
  ServiceVocabularyCurationReleaseStatus,
  ServiceVocabularyLabels,
  ServiceVocabularyMigrationAction,
  ServiceVocabularyMigrationConfidence,
  ServiceVocabularyProvenance,
  ServiceVocabularyRegistryLayer,
  ServiceVocabularyRelationshipType,
  ServiceVocabularySourceType,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"

export const SERVICE_VOCABULARY_DOMAIN_CURATION_SCHEMA =
  "service-vocabulary-domain-curation-wave1-technical/v1"

export type ServiceVocabularyDomainCurationDecisionStatus =
  | "RESOLVED_CANDIDATE"
  | "DEFERRED_EDITORIAL"

export type ServiceVocabularyDomainCurationTargetOperationKind =
  | "ADD"
  | "AMEND"
  | "DEPRECATE"

export type ServiceVocabularyDomainCurationRelease =
  Readonly<{
    id: string
    version: string
    status: ServiceVocabularyCurationReleaseStatus
    generatedAt: string
    timezone: string
    ownerApproved: false
    runtimeActive: false
    publishReady: false
  }>

export type ServiceVocabularyDomainCurationScope =
  Readonly<{
    wave: "wave1-technical"
    sourceTypes: readonly ServiceVocabularySourceType[]
    sourceSkillIds: readonly string[]
    sourceSkillCount: number
    sourceTypeCounts: Readonly<
      Record<
        Extract<
          ServiceVocabularySourceType,
          "tool" | "platform" | "framework" | "language" | "runtime"
        >,
        number
      >
    >
    sourceScopeDigestSha256: string
    sourceScopeDigestCanonicalization: string
    targetRegistries: readonly ServiceVocabularyRegistryLayer[]
  }>

export type ServiceVocabularyDomainCurationSourceDecision =
  Readonly<{
    sourceSkillId: string
    sourceSlug: string
    legacySourceType: ServiceVocabularySourceType
    sourceLabels: ServiceVocabularyLabels
    sourceAliases: Readonly<{ en: readonly string[]; ar: readonly string[] }>
    categoryApplicability: readonly string[]
    candidate2Action: ServiceVocabularyMigrationAction
    candidate2TargetIds: readonly string[]
    decisionStatus: ServiceVocabularyDomainCurationDecisionStatus
    proposedAction: ServiceVocabularyMigrationAction
    targetIds: readonly string[]
    targetRegistry: ServiceVocabularyRegistryLayer | null
    confidence: ServiceVocabularyMigrationConfidence
    reasonCode: string
    rationale: string
    provenance: ServiceVocabularyProvenance
    aliasDisposition: ServiceVocabularyAliasDisposition
    arabicReviewStatus: ServiceVocabularyArabicReviewStatus
    nativeReviewRequired: boolean
    editorialReviewRequired: boolean
    notes: string
    evidenceKind?: ServiceVocabularyDomainCurationEvidenceKind
    evidenceReference?: string
    curationEvidenceClassification?: string
  }>

export type ServiceVocabularyDomainCurationTargetAddOperation =
  Readonly<{
    operation: "ADD"
    targetId: string
    registry: ServiceVocabularyRegistryLayer
    labels: ServiceVocabularyLabels
    aliases: Readonly<{ en: readonly string[]; ar: readonly string[] }>
    applicableCategoryKeys: readonly string[]
    nativeReviewRequired: boolean
    provenance: ServiceVocabularyProvenance
    crossRegistryRelationships: readonly []
    replacementMetadata: null
    sourceDecisionIds: readonly string[]
    reason: string
  }>

export type ServiceVocabularyDomainCurationTargetAmendOperation =
  Readonly<{
    operation: "AMEND"
    targetId: string
    registry: ServiceVocabularyRegistryLayer
    changedFields: Readonly<Record<string, unknown>>
    sourceDecisionIds: readonly string[]
    reason: string
  }>

export type ServiceVocabularyDomainCurationTargetDeprecateOperation =
  Readonly<{
    operation: "DEPRECATE"
    targetId: string
    registry: ServiceVocabularyRegistryLayer
    replacementTargetId: string | null
    sourceDecisionIds: readonly string[]
    reason: string
  }>

export type ServiceVocabularyDomainCurationTargetOperation =
  | ServiceVocabularyDomainCurationTargetAddOperation
  | ServiceVocabularyDomainCurationTargetAmendOperation
  | ServiceVocabularyDomainCurationTargetDeprecateOperation

export type ServiceVocabularyDomainCurationRelationshipOperation =
  Readonly<{
    conceptKey: string
    memberIds: readonly string[]
    relationshipType: ServiceVocabularyRelationshipType
    reason: string
    sourceEvidence: string
    sourceDecisionIds: readonly string[]
  }>

export type ServiceVocabularyDomainCurationEditorialQueueItem =
  Readonly<{
    sourceSkillId: string
    reasonCode: string
    rationale: string
    nativeReviewRequired: boolean
  }>

export type ServiceVocabularyDomainCurationCandidate1AddAccounting =
  Readonly<{
    candidate1AddCount: number
    confirmed?: number
    corrected?: number
    removed?: number
    deferred?: number
    confirmedSameTarget?: number
    correctedToTarget?: number
    removedNoReplacement?: number
    deferredWithSource?: number
    candidate3AddCount?: number
  }>

export type ServiceVocabularyDomainCurationSummary =
  Readonly<{
    sourceSkillCount: number
    resolvedCandidateCount: number
    deferredEditorialCount: number
    actionCounts: Readonly<Record<ServiceVocabularyMigrationAction, number>>
    confidenceCounts: Readonly<
      Record<ServiceVocabularyMigrationConfidence, number>
    >
    targetAddCount: number
    targetAmendCount: number
    targetDeprecateCount: number
    relationshipOperationCount: number
    arabicNativeReviewCount: number
    publishReadyCount: 0
    candidate1AddAccounting?: ServiceVocabularyDomainCurationCandidate1AddAccounting
  }>

export type ServiceVocabularyDomainCurationWaveCandidate =
  Readonly<{
    schema: typeof SERVICE_VOCABULARY_DOMAIN_CURATION_SCHEMA
    release: ServiceVocabularyDomainCurationRelease
    predecessorWaveCandidateId?: string
    baseVocabularyCandidateId: string
    baseMigrationCandidateId: string
    structureCandidateId: string
    scope: ServiceVocabularyDomainCurationScope
    sourceDecisions: readonly ServiceVocabularyDomainCurationSourceDecision[]
    targetOperations: readonly ServiceVocabularyDomainCurationTargetOperation[]
    relationshipOperations: readonly ServiceVocabularyDomainCurationRelationshipOperation[]
    unresolvedEditorialQueue: readonly ServiceVocabularyDomainCurationEditorialQueueItem[]
    summary: ServiceVocabularyDomainCurationSummary
  }>

export const B2A2_TECHNICAL_SOURCE_TYPES = [
  "tool",
  "platform",
  "framework",
  "language",
  "runtime",
] as const satisfies readonly ServiceVocabularySourceType[]

export const B2A2_TECHNICAL_TARGET_REGISTRIES = [
  "toolsSoftware",
  "platforms",
  "frameworksSdks",
  "programmingLanguages",
] as const satisfies readonly ServiceVocabularyRegistryLayer[]

export const B2A2_TECHNICAL_SCOPE_DIGEST_SHA256 =
  "27b771a2ae5998fa5ab313d4a24578d28631e6d90ca1c3613c4217c8e3ccbf1b"

export const B2A2_WAVE1_RELEASE_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07"

export const B2A2_WAVE1_CANDIDATE2_RELEASE_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2"

export const B2A2_WAVE1_CANDIDATE3_RELEASE_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3"

export const B2A2_WAVE1_CANDIDATE1_SHA256 =
  "4580301b9f40040570bb19b1b2e70e8f464adf3ea02d21b1090c7facb50bdd6f"

export const B2A2_WAVE1_CANDIDATE2_SHA256 =
  "55a4213687ad336c9145cee5dd51c1c3240f732db0fd74e0891db66158359c39"

export const B2A2_EXPLICIT_DECISION_REGISTRY_ID =
  "b2a2-wave1-technical-explicit-decision-registry-2026-08-07"

export type ServiceVocabularyDomainCurationEvidenceKind =
  | "REPOSITORY_EXACT"
  | "OFFICIAL_SOURCE"
  | "EDITORIAL_JUDGMENT"
