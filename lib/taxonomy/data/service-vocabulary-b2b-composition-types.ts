import type {
  ServiceVocabularyCurationCandidate,
  ServiceVocabularyCurationRelease,
  ServiceVocabularySourceMigrationCandidate,
  ServiceVocabularySourceMigrationRow,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import type {
  ServiceVocabularyDomainCurationSourceDecision,
} from "@/lib/taxonomy/data/service-vocabulary-domain-curation-types"
import type {
  ServiceVocabularyTopicWaveRelationshipRequirement,
  ServiceVocabularyTopicWaveSourceDecision,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"

export const SERVICE_VOCABULARY_B2B_COMPOSITION_SCHEMA =
  "service-vocabulary-b2b-composition-authority/v1"

export const B2B_VOCABULARY_CANDIDATE_ID =
  "service-vocabularies-vnext-semantic-candidate-2026-08-09"

export const B2B_VOCABULARY_CANDIDATE_VERSION = "0.2.0-candidate.1"

export const B2B_MIGRATION_CANDIDATE_ID =
  "service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09"

export const B2B_MIGRATION_CANDIDATE_VERSION = "0.2.0-candidate.1"

export const B2B_AUTHORITY_MANIFEST_ID =
  "service-vocabulary-b2b-composition-authority-manifest-2026-08-09"

export const B2B_AUTHORITY_MANIFEST_VERSION = "0.2.0-candidate.1"

/** Immutable B2B candidate.2 successors. Candidate.1 remains historical evidence. */
export const B2B2_VOCABULARY_CANDIDATE_ID =
  "service-vocabularies-vnext-semantic-candidate-2026-08-09-2"
export const B2B2_VOCABULARY_CANDIDATE_VERSION = "0.2.0-candidate.2"
export const B2B2_MIGRATION_CANDIDATE_ID =
  "service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2"
export const B2B2_MIGRATION_CANDIDATE_VERSION = "0.2.0-candidate.2"
export const B2B2_AUTHORITY_MANIFEST_ID =
  "service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2"
export const B2B2_AUTHORITY_MANIFEST_VERSION = "0.2.0-candidate.2"
export const SERVICE_VOCABULARY_B2B2_SEMANTIC_AUTHORITY_SCHEMA =
  "service-vocabulary-b2b-semantic-authority/v1"
export const SERVICE_VOCABULARY_B2B2_MIGRATION_AUTHORITY_SCHEMA =
  "service-vocabulary-b2b-source-migration-authority/v1"

export const B2B_COMPOSITION_ORDER = [
  "base-vocabulary",
  "technical",
  "w1-creative",
  "w2-business-marketing",
  "w3-software-data",
  "w4-writing-education-local",
] as const

export type B2bCompositionAuthorityPin = Readonly<{
  id: string
  sha256: string
  role: string
}>

export const B2B_PINNED_AUTHORITIES = Object.freeze({
  structureCandidate: {
    id: "service-taxonomy-vnext-structure-candidate-2026-08-06-2",
    sha256:
      "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
    role: "structure",
  },
  baseVocabulary: {
    id: "service-vocabularies-vnext-curation-candidate-2026-08-06-2",
    sha256:
      "ba7a3ba9e784de386b79157851b4585a5c91e29a2d21935289634efd62ad8b61",
    role: "base-vocabulary",
  },
  baseMigration: {
    id: "service-vocabulary-source-migration-candidate-2026-08-06-2",
    sha256:
      "5bbd35a90ce22699d8a49e5638383e5175fdb55598d80b300e5069364e0be25a",
    role: "base-migration",
  },
  technicalCandidate: {
    id: "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3",
    sha256:
      "d7eeda5840412950cb0996487bb73e199dd4161ff9c514a3de3ab42c0878c311",
    role: "technical-candidate",
  },
  technicalRegistry: {
    id: "b2a2-wave1-technical-explicit-decision-registry-2026-08-07",
    sha256:
      "c456008d4fe9691a64d4adabe4496b07bac0edc7175b4a79ef683dc7bd9f1b6f",
    role: "technical-registry",
  },
  technicalSeal: {
    id: "b2a2-wave1-technical-curation-seal-manifest-2026-08-07",
    sha256:
      "9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3",
    role: "technical-seal",
  },
  w1Candidate: {
    id: "service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2",
    sha256:
      "5cba3fddac6730422303a14be1bc33371d9970f1d4470d1365bad493f05bcfa3",
    role: "w1-candidate",
  },
  w1Registry: {
    id: "b2a3-wave1-creative-explicit-decision-registry-2026-08-08-2",
    sha256:
      "aba7a995657f7e573d3522ae61861babff495b1cf56abed4bfc49ff11f20b6b1",
    role: "w1-registry",
  },
  w2Candidate: {
    id: "service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2",
    sha256:
      "1b5a542543af978d454115be5f2b4a33945f4b9e709b7a2271b8374c92ea8af2",
    role: "w2-candidate",
  },
  w2Registry: {
    id: "b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08-2",
    sha256:
      "1e15905d6acf3a83e31e86f7f71cf20ecdcea7a50d4acaa9e13fec9252420977",
    role: "w2-registry",
  },
  w3Candidate: {
    id: "service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3",
    sha256:
      "73a8f748fed6c62592c953dcec1b9a0ae204f8bd3587445449d3984db19e3a83",
    role: "w3-candidate",
  },
  w3Registry: {
    id: "b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-3",
    sha256:
      "a8c4adb31929080c4b430c9eaf0b39cdb12c32334a3ceedb771c967e7821ef32",
    role: "w3-registry",
  },
  w4Candidate: {
    id: "service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09-2",
    sha256:
      "67bb196a53e642ae4d3f1770bd0680919bb2c303748c73f14113ef063253d6d0",
    role: "w4-candidate",
  },
  w4Registry: {
    id: "b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09-2",
    sha256:
      "d316ca95ef9a5657e0b5bd339e15fc95ec7ca5798623b0c88ee2164a526d8e51",
    role: "w4-registry",
  },
} as const satisfies Record<string, B2bCompositionAuthorityPin>)

export const B2B_SOURCE_PARTITION = Object.freeze({
  technical: 222,
  w1: 126,
  w2: 98,
  w3: 130,
  w4: 124,
  total: 700,
})

export const B2B_DEFERRAL_PARTITION = Object.freeze({
  technical: 4,
  w1: 4,
  w2: 0,
  w3: 25,
  w4: 32,
  total: 65,
})

export const B2B_W3_MERGE_SOURCE_IDS = [
  "skill_automation-testing",
  "skill_data-pipeline",
  "skill_data-pipelines",
  "skill_test-automation",
] as const

export const B2B_W3_MAP_PERFORMANCE_SOURCE_IDS = [
  "skill_performance-optimization",
  "skill_speed-optimization",
] as const

export type ServiceVocabularyB2bCompositionManifest = Readonly<{
  schema: typeof SERVICE_VOCABULARY_B2B_COMPOSITION_SCHEMA
  release: ServiceVocabularyCurationRelease & {
    publishReady: false
  }
  compositionOrder: readonly (typeof B2B_COMPOSITION_ORDER)[number][]
  pinnedAuthorities: typeof B2B_PINNED_AUTHORITIES
  outputs: Readonly<{
    vocabularyCandidate: Readonly<{ id: string; version: string; sha256: string }>
    migrationCandidate: Readonly<{ id: string; version: string; sha256: string }>
  }>
  summary: Readonly<{
    sourceTotal: number
    resolvedSourceCount: number
    deferredSourceCount: number
    baseRegistryCounts: Readonly<Record<string, number>>
    finalRegistryCounts: Readonly<Record<string, number>>
    finalTargetTotal: number
    finalActiveTargetTotal: number
    technicalDelta: Readonly<{ add: number; amend: number; deprecate: number }>
    w1Delta: Readonly<{ add: number; amend: number; deprecate: number }>
    w2Delta: Readonly<{ add: number; amend: number; deprecate: number }>
    w3Delta: Readonly<{ add: number; amend: number; deprecate: number }>
    w4Delta: Readonly<{ add: number; amend: number; deprecate: number }>
    baseRelationshipCount: number
    waveRelationshipCount: number
    relationshipRetirementCount: number
    finalActiveRelationshipCount: number
    relationshipConflictCount: number
    subtitlingAddCount: number
    subtitlingOwner: string
    finalMergeCount: number
    finalMergeSourceIds: readonly string[]
    nativeReviewRequiredCount: number
    ownerApproved: false
    runtimeActive: false
    publishReady: false
  }>
}>

export type ServiceVocabularyB2bSemanticRelationship = Readonly<{
  relationshipId: string
  relationshipType: string
  memberIds: readonly string[]
  contextRole?: string
  contextValue?: string
  active: true
  sourceAuthorityIds: readonly string[]
  sourceDecisionIds: readonly string[]
}>

export type ServiceVocabularyB2bSemanticRelationshipRetirement = Readonly<{
  relationshipId: string
  relationshipType: string
  memberIds: readonly string[]
  sourceAuthorityIds: readonly string[]
  sourceDecisionIds: readonly string[]
  reason: string
}>

export type ServiceVocabularyB2bSourceAuthority = Readonly<{
  id: string
  sha256: string
  role: "technical" | "w1" | "w2" | "w3" | "w4"
}>

export type ServiceVocabularyB2bSourceDecisionTrace =
  | Readonly<{
      kind: "technical"
      authority: ServiceVocabularyB2bSourceAuthority
      decision: ServiceVocabularyDomainCurationSourceDecision
    }>
  | Readonly<{
      kind: "topic-wave"
      authority: ServiceVocabularyB2bSourceAuthority
      decision: ServiceVocabularyTopicWaveSourceDecision
    }>

export type ServiceVocabularyB2bSourceMigrationRow =
  ServiceVocabularySourceMigrationRow &
    Readonly<{
      decisionStatus: "RESOLVED_CANDIDATE" | "DEFERRED_EDITORIAL"
      reasonCode: string
      sourceAuthority: ServiceVocabularyB2bSourceAuthority
      sourceDecisionTrace: ServiceVocabularyB2bSourceDecisionTrace
      targetLayers?: ServiceVocabularyTopicWaveSourceDecision["targetLayers"]
      relationshipRequirements?: readonly ServiceVocabularyTopicWaveRelationshipRequirement[]
    }>

export type ServiceVocabularyB2bVocabularyCandidate = Omit<
  ServiceVocabularyCurationCandidate,
  "schema" | "release"
> &
  Readonly<{
    schema: typeof SERVICE_VOCABULARY_B2B2_SEMANTIC_AUTHORITY_SCHEMA
    release: ServiceVocabularyCurationRelease & { publishReady: false }
    semanticRelationships: readonly ServiceVocabularyB2bSemanticRelationship[]
    semanticRelationshipRetirements: readonly ServiceVocabularyB2bSemanticRelationshipRetirement[]
  }>

export type ServiceVocabularyB2bMigrationCandidate = Omit<
  ServiceVocabularySourceMigrationCandidate,
  "schema" | "release" | "mappings"
> &
  Readonly<{
    schema: typeof SERVICE_VOCABULARY_B2B2_MIGRATION_AUTHORITY_SCHEMA
    release: ServiceVocabularyCurationRelease & { publishReady: false }
    mappings: readonly ServiceVocabularyB2bSourceMigrationRow[]
  }>

export type ServiceVocabularyB2bCandidate2Manifest = Omit<
  ServiceVocabularyB2bCompositionManifest,
  "release" | "outputs"
> &
  Readonly<{
    release: ServiceVocabularyCurationRelease & { publishReady: false }
    outputs: Readonly<{
      vocabularyCandidate: Readonly<{ id: string; version: string; sha256: string }>
      migrationCandidate: Readonly<{ id: string; version: string; sha256: string }>
      predecessorHistory: Readonly<{
        vocabularyCandidate: Readonly<{ id: string; sha256: string }>
        migrationCandidate: Readonly<{ id: string; sha256: string }>
        manifest: Readonly<{ id: string; sha256: string }>
      }>
    }>
  }>
