#!/usr/bin/env node
/**
 * VNX1-B2A — Generate semantic vocabulary curation and source migration candidates.
 * Generator-only read of proposals and review-history artifacts; runtime must not import proposals.
 */
import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")
const RELEASES = join(ROOT, "data/taxonomy/services/releases")
const PROPOSAL_PATH = join(
  ROOT,
  "data/taxonomy/proposals/services-skills-vnext.proposal.json"
)

const GENERATED_AT = "2026-08-06"
const STRUCTURE_CANDIDATE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const LEGACY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"
const LEGACY_SHA =
  "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14"

const CANDIDATE_VARIANT = process.argv.includes("--candidate=2") ? 2 : 1
const CANDIDATE_SUFFIX = CANDIDATE_VARIANT === 2 ? "-2" : ""
const CANDIDATE_VERSION = `0.1.0-candidate.${CANDIDATE_VARIANT}`
const VOCABULARY_RELEASE_ID = `service-vocabularies-vnext-curation-candidate-2026-08-06${CANDIDATE_SUFFIX}`
const MIGRATION_RELEASE_ID = `service-vocabulary-source-migration-candidate-2026-08-06${CANDIDATE_SUFFIX}`

const REGISTRY_LAYERS = [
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
]

const TARGET_PREFIX_TO_LAYER = {
  skill: "skills",
  tool: "toolsSoftware",
  platform: "platforms",
  framework: "frameworksSdks",
  "programming-language": "programmingLanguages",
  specialization: "specializations",
  deliverable: "deliverables",
  "natural-language": "naturalLanguages",
  industry: "industries",
  "delivery-mode": "deliveryModes",
  "engagement-model": "engagementModels",
  evidence: "providerEvidenceTypes",
}

const SOURCE_TYPE_TO_LAYER = {
  framework: "frameworksSdks",
  language: "programmingLanguages",
  platform: "platforms",
  runtime: "frameworksSdks",
  tool: "toolsSoftware",
  topic: "skills",
}

const ARABIC_COLLISION_FIXES = {
  "skill_linkedin-profile": {
    proposedArLabel: "ملف لينكدإن",
    note: "Distinct Arabic wording from LinkedIn optimization; native review required.",
  },
  "skill_linkedin-optimization": {
    proposedArLabel: "تحسين ملف لينكدإن",
    note: "Distinct Arabic wording from LinkedIn profile; native review required.",
  },
  skill_sfx: {
    proposedArLabel: "مؤثرات صوتية (SFX)",
    note: "Abbreviation disambiguation from sound effects; native review required.",
  },
  "skill_sound-effects": {
    proposedArLabel: "تأثيرات صوتية",
    note: "Full-term disambiguation from SFX abbreviation; native review required.",
  },
}

function layerFromTargetId(targetId) {
  const prefix = targetId.includes(".")
    ? targetId.slice(0, targetId.indexOf("."))
    : targetId
  const layer = TARGET_PREFIX_TO_LAYER[prefix]
  if (!layer) {
    throw new Error(`Unknown target prefix for ${targetId}`)
  }
  return layer
}

function buildCrossRegistryIndex(proposal) {
  const byMember = new Map()
  for (const relationship of proposal.crossRegistryDisambiguation.relationships) {
    for (const memberId of relationship.memberIds) {
      if (!byMember.has(memberId)) {
        byMember.set(memberId, [])
      }
      byMember.get(memberId).push({
        conceptKey: relationship.conceptKey,
        relationshipType: relationship.relationshipType,
        memberIds: relationship.memberIds,
      })
    }
  }
  return byMember
}

function buildDeprecationIndex(proposal) {
  const byRetired = new Map()
  for (const entry of proposal.crossRegistryDisambiguation.aliasCanonicalization) {
    byRetired.set(entry.retiredProposalId, {
      canonicalId: entry.canonicalId,
      aliases: entry.aliases,
    })
  }
  return byRetired
}

function buildCanonicalAliasIndex(proposal) {
  const byCanonical = new Map()
  for (const entry of proposal.crossRegistryDisambiguation.aliasCanonicalization) {
    byCanonical.set(entry.canonicalId, {
      aliases: entry.aliases,
      retiredProposalId: entry.retiredProposalId,
    })
  }
  return byCanonical
}

function buildApplicableCategoryKeysFromLegacy(legacySkills, exactMappings) {
  const byTarget = new Map()
  const legacyById = new Map(legacySkills.map((skill) => [skill.id, skill]))
  for (const mapping of exactMappings) {
    if (mapping.action !== "EXACT_LABEL_REVIEW") {
      continue
    }
    const source = legacyById.get(mapping.sourceId)
    if (!source) {
      continue
    }
    const targetId = mapping.targetIds[0]
    if (!byTarget.has(targetId)) {
      byTarget.set(targetId, new Set())
    }
    for (const key of source.categoryKeys) {
      byTarget.get(targetId).add(key)
    }
  }
  return byTarget
}

function buildApplicableCategoryKeysFromBridge(exactMappings, bridgedById) {
  const byTarget = new Map()
  for (const mapping of exactMappings) {
    if (mapping.action !== "EXACT_LABEL_REVIEW") {
      continue
    }
    const bridged = bridgedById.get(mapping.sourceId)
    if (!bridged) {
      continue
    }
    const targetId = mapping.targetIds[0]
    if (!byTarget.has(targetId)) {
      byTarget.set(targetId, new Set())
    }
    for (const key of bridged.categoryKeys) {
      byTarget.get(targetId).add(key)
    }
  }
  return byTarget
}

function transformRegistryRecord(
  record,
  layer,
  crossRegistryIndex,
  deprecationIndex,
  canonicalAliasIndex,
  applicableCategoryKeys
) {
  const relationships = crossRegistryIndex.get(record.id) ?? []
  const deprecation = deprecationIndex.get(record.id)
  const canonicalAlias = canonicalAliasIndex.get(record.id)

  const replacement = canonicalAlias
    ? {
        retiredProposalId: canonicalAlias.retiredProposalId,
        reason: "alias-canonicalization",
      }
    : deprecation
      ? {
          canonicalId: deprecation.canonicalId,
          reason: "alias-canonicalization",
          aliases: deprecation.aliases,
        }
      : null

  const aliases = canonicalAlias
    ? { en: canonicalAlias.aliases, ar: [] }
    : { en: deprecation?.aliases ?? [], ar: [] }

  return {
    id: record.id,
    registry: layer,
    labels: {
      en: record.labels.en,
      ar: record.labels.ar,
    },
    aliases,
    status: "candidate",
    nativeReviewRequired: record.nativeReviewRequired !== false,
    provenance: {
      kind: "vnext-skills-proposal",
      proposalSchema: "jnbk.services-skills-vnext.proposal.v1",
      generatedAt: GENERATED_AT,
      ownerApproved: false,
    },
    applicableCategoryKeys: Object.freeze(
      [...(applicableCategoryKeys.get(record.id) ?? [])].sort()
    ),
    crossRegistryRelationships: Object.freeze(relationships),
    replacementMetadata: replacement,
  }
}

function buildVocabularyCandidate(proposal, legacySkills, manifest, structureCandidate) {
  const crossRegistryIndex = buildCrossRegistryIndex(proposal)
  const deprecationIndex = buildDeprecationIndex(proposal)
  const canonicalAliasIndex = buildCanonicalAliasIndex(proposal)
  const bridgedById = new Map(
    structureCandidate.skills.map((skill) => [skill.id, skill])
  )
  const applicableCategoryKeys =
    CANDIDATE_VARIANT === 2
      ? buildApplicableCategoryKeysFromBridge(
          manifest.exactLabelMappings,
          bridgedById
        )
      : buildApplicableCategoryKeysFromLegacy(legacySkills, manifest.exactLabelMappings)

  const registries = {}
  const registryCounts = {}
  let targetIdCount = 0

  for (const layer of REGISTRY_LAYERS) {
    const records = (proposal.registries[layer] ?? []).map((record) =>
      transformRegistryRecord(
        record,
        layer,
        crossRegistryIndex,
        deprecationIndex,
        canonicalAliasIndex,
        applicableCategoryKeys
      )
    )
    registries[layer] = Object.freeze(records)
    registryCounts[layer] = records.length
    targetIdCount += records.length
  }

  return {
    schema: "service-vocabularies-vnext-curation-candidate/v1",
    release: {
      id: VOCABULARY_RELEASE_ID,
      version: CANDIDATE_VERSION,
      status: "candidate",
      generatedAt: GENERATED_AT,
      timezone: "Asia/Riyadh",
      semanticSkillCurationStatus: "incomplete",
      ownerApproved: false,
      runtimeActive: false,
    },
    identityRules: Object.freeze([...proposal.identityRules]),
    crossRegistryRelationships: Object.freeze(
      proposal.crossRegistryDisambiguation.relationships.map((relationship) =>
        Object.freeze({ ...relationship })
      )
    ),
    registries,
    summary: Object.freeze({
      registryLayerCount: REGISTRY_LAYERS.length,
      registryCounts: Object.freeze(registryCounts),
      targetIdCount,
      crossRegistryRelationshipCount:
        proposal.crossRegistryDisambiguation.relationships.length,
    }),
  }
}

function buildMigrationRow({
  source,
  bridged,
  exact,
  curationRequired,
  registryIds,
  structureCategoryKeys,
}) {
  const base = {
    sourceSkillId: source.id,
    sourceSlug: source.slug,
    sourceType: source.type,
    sourceLabels: Object.freeze({ ...source.labels }),
    sourceAliases: Object.freeze({
      en: Object.freeze([...(source.aliases?.en ?? [])]),
      ar: Object.freeze([...(source.aliases?.ar ?? [])]),
    }),
    sourceCategoryKeys: Object.freeze([...source.categoryKeys]),
    categoryApplicability: Object.freeze([...(bridged?.categoryKeys ?? [])]),
    provenance: Object.freeze({
      kind: "legacy-skill-monolith",
      sourceReleaseId: LEGACY_RELEASE_ID,
      structureCandidateId: STRUCTURE_CANDIDATE_ID,
      generatedAt: GENERATED_AT,
      ownerApproved: false,
    }),
    aliasDisposition: Object.freeze({
      preserveSourceAliases: true,
      reviewRequired: true,
    }),
    arabicReviewStatus: ARABIC_COLLISION_FIXES[source.id]
      ? "collision-isolated"
      : "pending-native-review",
    nativeReviewRequired: true,
    reviewNotes: "",
  }

  const collisionFix = ARABIC_COLLISION_FIXES[source.id]
  if (collisionFix) {
    base.proposedArLabel = collisionFix.proposedArLabel
    base.reviewNotes = collisionFix.note
    base.nativeReviewRequired = true
  }

  for (const key of base.categoryApplicability) {
    if (!structureCategoryKeys.has(key)) {
      throw new Error(
        `Unknown category key ${key} for source ${source.id} in structure candidate`
      )
    }
  }

  if (exact?.action === "DISAMBIGUATE_EXACT_LABEL") {
    return Object.freeze({
      ...base,
      proposedAction: "REVIEW_REQUIRED",
      targetIds: Object.freeze([...exact.targetIds]),
      targetRegistry: null,
      confidence: "EDITORIAL_REVIEW_REQUIRED",
      rationale:
        "Exact English label matches multiple registry layers; explicit disambiguation required before MAP.",
      editorialReviewRequired: true,
      publishReady: false,
    })
  }

  if (exact?.action === "EXACT_LABEL_REVIEW") {
    const targetId = exact.targetIds[0]
    if (!registryIds.has(targetId)) {
      throw new Error(`Exact mapping target missing from registry: ${targetId}`)
    }
    const useHighConfidence = CANDIDATE_VARIANT === 2
    return Object.freeze({
      ...base,
      proposedAction: "MAP",
      targetIds: Object.freeze([targetId]),
      targetRegistry: layerFromTargetId(targetId),
      confidence: useHighConfidence ? "HIGH" : "DETERMINISTIC",
      rationale:
        "NFKC-normalized English label exact match in vNext proposal registry; reviewer proposal only, not auto-activation.",
      editorialReviewRequired: useHighConfidence,
      publishReady: false,
    })
  }

  if (curationRequired) {
    return Object.freeze({
      ...base,
      proposedAction: "REVIEW_REQUIRED",
      targetIds: Object.freeze([]),
      targetRegistry: SOURCE_TYPE_TO_LAYER[source.type] ?? "skills",
      confidence: "EDITORIAL_REVIEW_REQUIRED",
      rationale:
        "No exact vNext registry mapping; explicit MAP/MERGE/SPLIT/DEPRECATE decision required.",
      editorialReviewRequired: true,
      publishReady: false,
    })
  }

  throw new Error(`Unclassified source skill ${source.id}`)
}

function buildMigrationCandidate({
  proposal,
  legacySkills,
  structureCandidate,
}) {
  const manifest = proposal.currentCandidateMigrationManifest
  const exactBySource = new Map(
    manifest.exactLabelMappings.map((entry) => [entry.sourceId, entry])
  )
  const curationSet = new Set(manifest.curationRequiredSourceIds)
  const bridgedById = new Map(
    structureCandidate.skills.map((skill) => [skill.id, skill])
  )
  const structureCategoryKeys = new Set(
    structureCandidate.categories.map((category) => category.key)
  )

  const registryIds = new Set()
  for (const layer of REGISTRY_LAYERS) {
    for (const record of proposal.registries[layer] ?? []) {
      registryIds.add(record.id)
    }
  }

  const mappings = legacySkills
    .slice()
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((source) =>
      buildMigrationRow({
        source,
        bridged: bridgedById.get(source.id),
        exact: exactBySource.get(source.id),
        curationRequired: curationSet.has(source.id),
        registryIds,
        structureCategoryKeys,
      })
    )

  if (mappings.length !== 700) {
    throw new Error(`Expected 700 migration rows, got ${mappings.length}`)
  }

  const actionCounts = {
    RETAIN_AS_CAPABILITY: 0,
    MAP: 0,
    MERGE: 0,
    SPLIT: 0,
    DEPRECATE: 0,
    REVIEW_REQUIRED: 0,
  }
  const confidenceCounts = {
    DETERMINISTIC: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    EDITORIAL_REVIEW_REQUIRED: 0,
  }

  for (const row of mappings) {
    actionCounts[row.proposedAction] += 1
    confidenceCounts[row.confidence] += 1
  }

  const reviewRequiredCount = mappings.filter(
    (row) => row.proposedAction === "REVIEW_REQUIRED"
  ).length
  const deterministicCount = mappings.filter(
    (row) => row.confidence === "DETERMINISTIC"
  ).length

  return {
    schema: "service-vocabulary-source-migration-candidate/v1",
    release: {
      id: MIGRATION_RELEASE_ID,
      version: CANDIDATE_VERSION,
      status: "candidate",
      generatedAt: GENERATED_AT,
      timezone: "Asia/Riyadh",
      semanticSkillCurationStatus: "incomplete",
      ownerApproved: false,
      runtimeActive: false,
    },
    sourceArtifact: Object.freeze({
      releaseId: LEGACY_RELEASE_ID,
      sha256: LEGACY_SHA,
      sourceRecordCount: 700,
      sourceRecordIdDigestSha256: manifest.sourceRecordIdDigestSha256,
      sourceRecordIdDigestCanonicalization:
        manifest.sourceRecordIdDigestCanonicalization,
    }),
    structureCandidateId: STRUCTURE_CANDIDATE_ID,
    vocabularyCandidateId: VOCABULARY_RELEASE_ID,
    mappings: Object.freeze(mappings),
    arabicLabelCollisions: Object.freeze([
      Object.freeze({
        arLabel: "تحسين لينكدإن",
        skillIds: Object.freeze([
          "skill_linkedin-profile",
          "skill_linkedin-optimization",
        ]),
        nativeReviewRequired: true,
        disposition: "isolated-with-distinct-proposed-wording",
      }),
      Object.freeze({
        arLabel: "مؤثرات صوتية",
        skillIds: Object.freeze(["skill_sfx", "skill_sound-effects"]),
        nativeReviewRequired: true,
        disposition: "isolated-with-distinct-proposed-wording",
      }),
    ]),
    summary: Object.freeze({
      sourceSkillCount: mappings.length,
      sourceMappingCount: mappings.length,
      unclassifiedCount: 0,
      actionCounts: Object.freeze(actionCounts),
      confidenceCounts: Object.freeze(confidenceCounts),
      reviewRequiredCount,
      deterministicCount,
      arabicCollisionCount: 2,
      publishReadyCount: 0,
    }),
  }
}

function main() {
  const proposal = JSON.parse(readFileSync(PROPOSAL_PATH, "utf8"))
  const legacy = JSON.parse(
    readFileSync(join(RELEASES, `${LEGACY_RELEASE_ID}.json`), "utf8")
  )
  const structureCandidate = JSON.parse(
    readFileSync(join(RELEASES, `${STRUCTURE_CANDIDATE_ID}.json`), "utf8")
  )

  mkdirSync(CURATION_DIR, { recursive: true })

  const vocabularyCandidate = buildVocabularyCandidate(
    proposal,
    legacy.skills,
    proposal.currentCandidateMigrationManifest,
    structureCandidate
  )
  const migrationCandidate = buildMigrationCandidate({
    proposal,
    legacySkills: legacy.skills,
    structureCandidate,
  })

  const vocabularyPath = join(CURATION_DIR, `${VOCABULARY_RELEASE_ID}.json`)
  const migrationPath = join(CURATION_DIR, `${MIGRATION_RELEASE_ID}.json`)

  const vocabularyWrite = writeImmutableJson(vocabularyPath, vocabularyCandidate, {
    releaseId: VOCABULARY_RELEASE_ID,
  })
  const migrationWrite = writeImmutableJson(migrationPath, migrationCandidate, {
    releaseId: MIGRATION_RELEASE_ID,
  })

  console.log(
    JSON.stringify(
      {
        candidateVariant: CANDIDATE_VARIANT,
        vocabulary: vocabularyWrite,
        migration: migrationWrite,
        registryCounts: vocabularyCandidate.summary.registryCounts,
        actionCounts: migrationCandidate.summary.actionCounts,
        confidenceCounts: migrationCandidate.summary.confidenceCounts,
      },
      null,
      2
    )
  )
}

main()
