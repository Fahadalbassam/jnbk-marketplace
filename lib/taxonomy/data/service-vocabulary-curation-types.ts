export const SERVICE_VOCABULARY_REGISTRY_LAYERS = [
  "skills",
  "toolsSoftware",
  "platforms",
  "frameworksSdks",
  "programmingLanguages",
  "naturalLanguages",
  "specializations",
  "industries",
  "deliverables",
  "deliveryModes",
  "engagementModels",
  "providerEvidenceTypes",
] as const

export type ServiceVocabularyRegistryLayer =
  (typeof SERVICE_VOCABULARY_REGISTRY_LAYERS)[number]

export type ServiceVocabularyCurationReleaseStatus = "candidate"

export type ServiceVocabularySemanticCurationStatus = "incomplete"

export type ServiceVocabularyMigrationAction =
  | "RETAIN_AS_CAPABILITY"
  | "MAP"
  | "MERGE"
  | "SPLIT"
  | "DEPRECATE"
  | "REVIEW_REQUIRED"

export type ServiceVocabularyMigrationConfidence =
  | "DETERMINISTIC"
  | "HIGH"
  | "MEDIUM"
  | "LOW"
  | "EDITORIAL_REVIEW_REQUIRED"

export type ServiceVocabularySourceType =
  | "topic"
  | "tool"
  | "platform"
  | "framework"
  | "language"
  | "runtime"

export type ServiceVocabularyArabicReviewStatus =
  | "pending-native-review"
  | "collision-isolated"

export type ServiceVocabularyCollisionDisposition =
  | "isolated-with-distinct-proposed-wording"

export type ServiceVocabularyProvenanceKind =
  | "vnext-skills-proposal"
  | "legacy-skill-monolith"

export type ServiceVocabularyReplacementReason = "alias-canonicalization"

export type ServiceVocabularyRelationshipType =
  | "CAPABILITY_AND_SPECIALIZATION"
  | "EVIDENCE_AND_INDUSTRY"
  | "LANGUAGE_AND_TOOL"
  | "PLATFORM_AND_SPECIALIZATION"

export type ServiceVocabularyLabels = Readonly<{
  en: string
  ar: string
}>

export type ServiceVocabularyAliases = Readonly<{
  en: readonly string[]
  ar: readonly string[]
}>

export type ServiceVocabularyProvenance = Readonly<{
  kind: ServiceVocabularyProvenanceKind
  generatedAt: string
  ownerApproved: boolean
  proposalSchema?: string
  sourceReleaseId?: string
  structureCandidateId?: string
}>

export type ServiceVocabularyReplacementMetadata = Readonly<{
  retiredProposalId?: string
  canonicalId?: string
  reason: ServiceVocabularyReplacementReason
}>

export type ServiceVocabularyCrossRegistryRelationship = Readonly<{
  conceptKey: string
  memberIds: readonly string[]
  relationshipType: ServiceVocabularyRelationshipType
}>

export type ServiceVocabularyCurationRecord = Readonly<{
  id: string
  registry: ServiceVocabularyRegistryLayer
  labels: ServiceVocabularyLabels
  aliases: ServiceVocabularyAliases
  status: ServiceVocabularyCurationReleaseStatus
  nativeReviewRequired: boolean
  provenance: ServiceVocabularyProvenance
  applicableCategoryKeys: readonly string[]
  crossRegistryRelationships: readonly ServiceVocabularyCrossRegistryRelationship[]
  replacementMetadata: ServiceVocabularyReplacementMetadata | null
}>

export type ServiceVocabularyCurationRelease = Readonly<{
  id: string
  version: string
  status: ServiceVocabularyCurationReleaseStatus
  generatedAt: string
  timezone: string
  semanticSkillCurationStatus: ServiceVocabularySemanticCurationStatus
  ownerApproved: boolean
  runtimeActive: boolean
}>

export type ServiceVocabularyCurationCandidate = Readonly<{
  schema: string
  release: ServiceVocabularyCurationRelease
  identityRules: readonly string[]
  crossRegistryRelationships: readonly ServiceVocabularyCrossRegistryRelationship[]
  registries: Readonly<
    Record<ServiceVocabularyRegistryLayer, readonly ServiceVocabularyCurationRecord[]>
  >
  summary: Readonly<{
    registryLayerCount: number
    registryCounts: Readonly<Record<ServiceVocabularyRegistryLayer, number>>
    targetIdCount: number
    crossRegistryRelationshipCount: number
  }>
}>

export type ServiceVocabularySourceLabels = ServiceVocabularyLabels

export type ServiceVocabularySourceAliases = ServiceVocabularyAliases

export type ServiceVocabularyAliasDisposition = Readonly<{
  preserveSourceAliases: boolean
  reviewRequired: boolean
}>

export type ServiceVocabularySourceArtifact = Readonly<{
  releaseId: string
  sha256: string
  sourceRecordCount: number
  sourceRecordIdDigestSha256: string
  sourceRecordIdDigestCanonicalization: string
}>

export type ServiceVocabularyArabicLabelCollision = Readonly<{
  arLabel: string
  skillIds: readonly string[]
  nativeReviewRequired: boolean
  disposition: ServiceVocabularyCollisionDisposition
}>

export type ServiceVocabularySourceMigrationRow = Readonly<{
  sourceSkillId: string
  sourceSlug: string
  sourceType: ServiceVocabularySourceType
  sourceLabels: ServiceVocabularySourceLabels
  sourceAliases: ServiceVocabularySourceAliases
  sourceCategoryKeys: readonly string[]
  proposedAction: ServiceVocabularyMigrationAction
  targetIds: readonly string[]
  targetRegistry: ServiceVocabularyRegistryLayer | null
  categoryApplicability: readonly string[]
  confidence: ServiceVocabularyMigrationConfidence
  rationale: string
  provenance: ServiceVocabularyProvenance
  aliasDisposition: ServiceVocabularyAliasDisposition
  arabicReviewStatus: ServiceVocabularyArabicReviewStatus
  nativeReviewRequired: boolean
  editorialReviewRequired: boolean
  publishReady: boolean
  reviewNotes: string
  proposedArLabel?: string
}>

export type ServiceVocabularySourceMigrationCandidate = Readonly<{
  schema: string
  release: ServiceVocabularyCurationRelease
  sourceArtifact: ServiceVocabularySourceArtifact
  structureCandidateId: string
  vocabularyCandidateId: string
  mappings: readonly ServiceVocabularySourceMigrationRow[]
  arabicLabelCollisions: readonly ServiceVocabularyArabicLabelCollision[]
  summary: Readonly<{
    sourceSkillCount: number
    sourceMappingCount: number
    unclassifiedCount: number
    actionCounts: Readonly<Record<ServiceVocabularyMigrationAction, number>>
    confidenceCounts: Readonly<Record<ServiceVocabularyMigrationConfidence, number>>
    reviewRequiredCount: number
    deterministicCount: number
    arabicCollisionCount: number
    publishReadyCount: number
  }>
}>

export const B2A_AUTHORITATIVE_VOCABULARY_CANDIDATE = Object.freeze({
  id: "service-vocabularies-vnext-curation-candidate-2026-08-06-2",
  version: "0.1.0-candidate.2",
})

export const B2A_AUTHORITATIVE_MIGRATION_CANDIDATE = Object.freeze({
  id: "service-vocabulary-source-migration-candidate-2026-08-06-2",
  version: "0.1.0-candidate.2",
})

export const B2A_AUTHORITATIVE_STRUCTURE_CANDIDATE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"

export const B2A_AUTHORITATIVE_LEGACY_SOURCE = Object.freeze({
  releaseId: "service-taxonomy-legacy-core-candidate-2026-07-30",
  sha256:
    "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14",
})

export type ServiceVocabularyCurationAuthorityPair = Readonly<{
  vocabularyCandidateId: string
  vocabularyCandidateVersion: string
  migrationCandidateId: string
  migrationCandidateVersion: string
  structureCandidateId: string
  legacyReleaseId: string
  legacySha256: string
}>

export const B2A_AUTHORITATIVE_CURATION_PAIR: ServiceVocabularyCurationAuthorityPair =
  Object.freeze({
    vocabularyCandidateId: B2A_AUTHORITATIVE_VOCABULARY_CANDIDATE.id,
    vocabularyCandidateVersion: B2A_AUTHORITATIVE_VOCABULARY_CANDIDATE.version,
    migrationCandidateId: B2A_AUTHORITATIVE_MIGRATION_CANDIDATE.id,
    migrationCandidateVersion: B2A_AUTHORITATIVE_MIGRATION_CANDIDATE.version,
    structureCandidateId: B2A_AUTHORITATIVE_STRUCTURE_CANDIDATE_ID,
    legacyReleaseId: B2A_AUTHORITATIVE_LEGACY_SOURCE.releaseId,
    legacySha256: B2A_AUTHORITATIVE_LEGACY_SOURCE.sha256,
  })
