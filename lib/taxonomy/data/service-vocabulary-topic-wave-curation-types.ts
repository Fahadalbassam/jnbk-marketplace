import type {
  ServiceVocabularyLabels,
  ServiceVocabularyMigrationAction,
  ServiceVocabularyMigrationConfidence,
  ServiceVocabularyProvenance,
  ServiceVocabularyRegistryLayer,
  ServiceVocabularySourceType,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"

export const SERVICE_VOCABULARY_TOPIC_WAVE_CURATION_SCHEMA =
  "service-vocabulary-topic-wave-curation/v1"

export const B2A3_W1_WAVE_ID = "B2A3-W1"
export const B2A3_W1_SOURCE_COUNT = 126
export const B2A3_W1_SOURCE_DIGEST_SHA256 =
  "34327a29e62983b2f7056372b7970eb8db7d11a0bdaeb17a99d8582faed7dd22"
export const B2A3_W1_CREATIVE_CANDIDATE_ID =
  "service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08"
export const B2A3_W1_CREATIVE_CANDIDATE_2_ID =
  "service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2"
export const B2A3_W1_EXPLICIT_DECISION_REGISTRY_ID =
  "b2a3-wave1-creative-explicit-decision-registry-2026-08-08"
export const B2A3_W1_EXPLICIT_DECISION_REGISTRY_2_ID =
  "b2a3-wave1-creative-explicit-decision-registry-2026-08-08-2"

export const B2A3_W1_CREATIVE_CANDIDATE_IDS = [
  B2A3_W1_CREATIVE_CANDIDATE_ID,
  B2A3_W1_CREATIVE_CANDIDATE_2_ID,
] as const

export const B2A3_W3_WAVE_ID = "B2A3-W3"
export const B2A3_W3_SOURCE_COUNT = 130
export const B2A3_W3_SOURCE_DIGEST_SHA256 =
  "1d72658ee0a114de82aa9185d9279cc293036732aaa0f151a704b4f6644bc553"
export const B2A3_W3_SOFTWARE_CANDIDATE_ID =
  "service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08"
export const B2A3_W3_SOFTWARE_CANDIDATE_2_ID =
  "service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2"
export const B2A3_W3_SOFTWARE_CANDIDATE_3_ID =
  "service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3"
export const B2A3_W3_EXPLICIT_DECISION_REGISTRY_ID =
  "b2a3-wave3-software-data-explicit-decision-registry-2026-08-08"
export const B2A3_W3_EXPLICIT_DECISION_REGISTRY_2_ID =
  "b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-2"
export const B2A3_W3_EXPLICIT_DECISION_REGISTRY_3_ID =
  "b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-3"

export const B2A3_W2_WAVE_ID = "B2A3-W2"
export const B2A3_W2_SOURCE_COUNT = 98
export const B2A3_W2_SOURCE_DIGEST_SHA256 =
  "91433ae32a200dd6f9190ad317f4edd08822b195972806eff5913c4fa454a25b"
export const B2A3_W2_BUSINESS_CANDIDATE_ID =
  "service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08"
export const B2A3_W2_BUSINESS_CANDIDATE_2_ID =
  "service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2"
export const B2A3_W2_EXPLICIT_DECISION_REGISTRY_ID =
  "b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08"
export const B2A3_W2_EXPLICIT_DECISION_REGISTRY_2_ID =
  "b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08-2"

export const B2A3_W4_WAVE_ID = "B2A3-W4"
export const B2A3_W4_SOURCE_COUNT = 124
export const B2A3_W4_SOURCE_DIGEST_SHA256 =
  "638869b70f87a873e3866572be833998708a0d553c8c00865073336f98a1585c"
export const B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID =
  "service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09"
export const B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_2_ID =
  "service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09-2"
export const B2A3_W4_EXPLICIT_DECISION_REGISTRY_ID =
  "b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09"
export const B2A3_W4_EXPLICIT_DECISION_REGISTRY_2_ID =
  "b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09-2"

export type ServiceVocabularyTopicWaveContextRole =
  "output-language" | "source-language" | "target-language" | "content-format"

export const SERVICE_VOCABULARY_TOPIC_WAVE_CONTEXT_ROLES = [
  "output-language",
  "source-language",
  "target-language",
  "content-format",
] as const satisfies readonly ServiceVocabularyTopicWaveContextRole[]

export const SERVICE_VOCABULARY_TOPIC_WAVE_CONTENT_FORMAT_VALUES = [
  "post",
  "story",
  "reel",
] as const

export type ServiceVocabularyTopicWaveContentFormatValue =
  (typeof SERVICE_VOCABULARY_TOPIC_WAVE_CONTENT_FORMAT_VALUES)[number]

export type ServiceVocabularyTopicWaveDecisionStatus =
  "RESOLVED_CANDIDATE" | "DEFERRED_EDITORIAL"

export type ServiceVocabularyTopicWaveEvidenceKind =
  "REPOSITORY_EXACT" | "OFFICIAL_SOURCE" | "EDITORIAL_JUDGMENT"

export type ServiceVocabularyTopicWaveSemanticRole =
  | "capability"
  | "specialization"
  | "deliverable"
  | "domain-context"
  | "platform-context"
  | "language-context"
  | "presentation-context"

export type ServiceVocabularyTopicWaveTargetLayer = Readonly<{
  targetId: string
  registry: ServiceVocabularyRegistryLayer
  semanticRole: ServiceVocabularyTopicWaveSemanticRole
}>

export type ServiceVocabularyTopicWaveRelationshipType =
  | "CAPABILITY_AND_SPECIALIZATION"
  | "CAPABILITY_AND_DELIVERABLE"
  | "CAPABILITY_AND_PLATFORM"
  | "CAPABILITY_AND_TECHNICAL_CONTEXT"
  | "CAPABILITY_AND_NATURAL_LANGUAGE"
  | "DELIVERABLE_AND_SPECIALIZATION"
  | "DELIVERABLE_AND_PLATFORM"
  | "DELIVERABLE_COMPONENT_OF"
  | "COMPOSED_DELIVERABLE"
  | "FILE_FORMAT_CONTEXT"
  | "ALIAS_CANONICALIZATION"

export type ServiceVocabularyTopicWaveRelationshipRequirement = Readonly<{
  relationshipId: string
  relationshipType: ServiceVocabularyTopicWaveRelationshipType
  memberIds: readonly string[]
  contextRole?: ServiceVocabularyTopicWaveContextRole
  contextValue?: string
}>

export type ServiceVocabularyTopicWaveSourceDecision = Readonly<{
  sourceSkillId: string
  sourceSlug: string
  legacySourceType: ServiceVocabularySourceType
  sourceLabels: ServiceVocabularyLabels
  sourceAliases: Readonly<{ en: readonly string[]; ar: readonly string[] }>
  categoryApplicability: readonly string[]
  previousAction: ServiceVocabularyMigrationAction
  previousTargetIds: readonly string[]
  decisionStatus: ServiceVocabularyTopicWaveDecisionStatus
  proposedAction: ServiceVocabularyMigrationAction
  targetIds: readonly string[]
  targetRegistry: ServiceVocabularyRegistryLayer | null
  targetLayers: readonly ServiceVocabularyTopicWaveTargetLayer[]
  confidence: ServiceVocabularyMigrationConfidence
  reasonCode: string
  rationale: string
  evidenceKind: ServiceVocabularyTopicWaveEvidenceKind
  evidenceReference: string
  provenance: ServiceVocabularyProvenance
  nativeReviewRequired: boolean
  editorialReviewRequired: boolean
  relationshipRequirements: readonly ServiceVocabularyTopicWaveRelationshipRequirement[]
  notes: string
}>

export type ServiceVocabularyTopicWaveTargetAdd = Readonly<{
  operation: "ADD"
  targetId: string
  registry: Extract<
    ServiceVocabularyRegistryLayer,
    "skills" | "specializations" | "deliverables"
  >
  labels: ServiceVocabularyLabels
  aliases: Readonly<{ en: readonly string[]; ar: readonly string[] }>
  applicableCategoryKeys: readonly string[]
  nativeReviewRequired: true
  provenance: ServiceVocabularyProvenance
  sourceDecisionIds: readonly string[]
  reason: string
}>

export type ServiceVocabularyTopicWaveTargetAmend = Readonly<{
  operation: "AMEND"
  targetId: string
  registry: Extract<
    ServiceVocabularyRegistryLayer,
    "skills" | "specializations" | "deliverables"
  >
  changedFields: Readonly<Record<string, unknown>>
  sourceDecisionIds: readonly string[]
  reason: string
}>

export type ServiceVocabularyTopicWaveTargetDeprecate = Readonly<{
  operation: "DEPRECATE"
  targetId: string
  registry: Extract<
    ServiceVocabularyRegistryLayer,
    "skills" | "specializations" | "deliverables"
  >
  replacementTargetId: string | null
  sourceDecisionIds: readonly string[]
  reason: string
}>

export type ServiceVocabularyTopicWaveTargetOperation =
  | ServiceVocabularyTopicWaveTargetAdd
  | ServiceVocabularyTopicWaveTargetAmend
  | ServiceVocabularyTopicWaveTargetDeprecate

export type ServiceVocabularyTopicWaveRelationshipOperation = Readonly<{
  relationshipId: string
  relationshipType: ServiceVocabularyTopicWaveRelationshipType
  memberIds: readonly string[]
  contextRole?: ServiceVocabularyTopicWaveContextRole
  contextValue?: string
  sourceDecisionIds: readonly string[]
  reason: string
}>

export type ServiceVocabularyTopicWaveRelationshipRetirement = Readonly<{
  relationshipId: string
  relationshipType: ServiceVocabularyTopicWaveRelationshipType
  memberIds: readonly string[]
  sourceDecisionIds: readonly string[]
  reason: string
}>

export type ServiceVocabularyTopicWaveAuthorityEntry = Readonly<{
  role: string
  id: string
  path: string
  sha256: string
}>

export type ServiceVocabularyTopicWaveScope = Readonly<{
  waveId: string
  domain: string
  sourceTypes: readonly ["topic"]
  sourceSkillIds: readonly string[]
  sourceSkillCount: number
  sourceScopeDigestSha256: string
  sourceScopeDigestCanonicalization: string
  technicalSourceScopeDigestSha256: string
  mutableTargetRegistries: readonly ServiceVocabularyRegistryLayer[]
  contextualReferenceRegistries: readonly ServiceVocabularyRegistryLayer[]
}>

export type ServiceVocabularyTopicWaveSummary = Readonly<{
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
  editorialQueueCount: number
  publishReadyCount: 0
}>

export type ServiceVocabularyTopicWaveEditorialQueueItem = Readonly<{
  sourceSkillId: string
  reasonCode: string
  rationale: string
  nativeReviewRequired: true
}>

export type ServiceVocabularyTopicWaveCurationCandidate = Readonly<{
  schema: typeof SERVICE_VOCABULARY_TOPIC_WAVE_CURATION_SCHEMA
  release: Readonly<{
    id: string
    version: string
    status: "candidate"
    generatedAt: string
    timezone: "Asia/Riyadh"
    ownerApproved: false
    runtimeActive: false
    publishReady: false
  }>
  decisionRegistryId: string
  predecessorCandidateId?: string
  authority: Readonly<Record<string, ServiceVocabularyTopicWaveAuthorityEntry>>
  baseVocabularyCandidateId: string
  baseMigrationCandidateId: string
  structureCandidateId: string
  frozenTechnicalCandidateId: string
  scope: ServiceVocabularyTopicWaveScope
  sourceDecisions: readonly ServiceVocabularyTopicWaveSourceDecision[]
  targetOperations: readonly ServiceVocabularyTopicWaveTargetOperation[]
  relationshipOperations: readonly ServiceVocabularyTopicWaveRelationshipOperation[]
  relationshipRetirements?: readonly ServiceVocabularyTopicWaveRelationshipRetirement[]
  unresolvedEditorialQueue: readonly ServiceVocabularyTopicWaveEditorialQueueItem[]
  summary: ServiceVocabularyTopicWaveSummary
}>

export type ServiceVocabularyTopicWaveExplicitDecisionRegistry = Readonly<{
  schema: string
  id: string
  candidateId: string
  generatedAt: string
  timezone: "Asia/Riyadh"
  ownerApproved: false
  runtimeActive: false
  publishReady: false
  authority: Readonly<Record<string, ServiceVocabularyTopicWaveAuthorityEntry>>
  scope: ServiceVocabularyTopicWaveScope
  decisions: readonly ServiceVocabularyTopicWaveSourceDecision[]
  summary: ServiceVocabularyTopicWaveSummary
}>

/** Historical alias retained for W1 consumers. */
export type B2A3W1ExplicitDecisionRegistry =
  ServiceVocabularyTopicWaveExplicitDecisionRegistry

export type ServiceVocabularyTopicWavePolicy = Readonly<{
  waveId: string
  domain: string
  sourceCount: number
  sourceDigestSha256: string
  sourceSkillIds: readonly string[]
  candidateRegistryPairs: readonly (readonly [string, string])[]
  registrySchema: string
}>
