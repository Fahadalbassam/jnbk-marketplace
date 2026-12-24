import { mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import baseMigrationJson from "../../data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import technicalJson from "../../data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import w1Json from "../../data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json"
import w2Json from "../../data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2.json"
import w3Json from "../../data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3.json"
import w4Json from "../../data/taxonomy/services/curation/service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09-2.json"
import vocabularyJson from "../../data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import structureJson from "../../data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import { composeB2bServiceVocabulary } from "../../lib/taxonomy/data/service-vocabulary-b2b-composition"
import { validateB2bCandidate2Authority } from "../../lib/taxonomy/data/service-vocabulary-b2b-composition-validation"
import {
  B2B2_AUTHORITY_MANIFEST_ID,
  B2B2_AUTHORITY_MANIFEST_VERSION,
  B2B2_MIGRATION_CANDIDATE_ID,
  B2B2_MIGRATION_CANDIDATE_VERSION,
  B2B2_VOCABULARY_CANDIDATE_ID,
  B2B2_VOCABULARY_CANDIDATE_VERSION,
  B2B_COMPOSITION_ORDER,
  B2B_PINNED_AUTHORITIES,
  SERVICE_VOCABULARY_B2B_COMPOSITION_SCHEMA,
  type ServiceVocabularyB2bCandidate2Manifest,
} from "../../lib/taxonomy/data/service-vocabulary-b2b-composition-types"
import type { ServiceVocabularyDomainCurationWaveCandidate } from "../../lib/taxonomy/data/service-vocabulary-domain-curation-types"
import type {
  ServiceVocabularyCurationCandidate,
  ServiceVocabularySourceMigrationCandidate,
} from "../../lib/taxonomy/data/service-vocabulary-curation-types"
import type { ServiceVocabularyTopicWaveCurationCandidate } from "../../lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"
import type { ServiceTaxonomyData } from "../../lib/taxonomy/data/service-release-types"
import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")

const inputs = {
  baseVocabulary: vocabularyJson as ServiceVocabularyCurationCandidate,
  baseMigration: baseMigrationJson as ServiceVocabularySourceMigrationCandidate,
  technical: technicalJson as unknown as ServiceVocabularyDomainCurationWaveCandidate,
  w1: w1Json as unknown as ServiceVocabularyTopicWaveCurationCandidate,
  w2: w2Json as unknown as ServiceVocabularyTopicWaveCurationCandidate,
  w3: w3Json as unknown as ServiceVocabularyTopicWaveCurationCandidate,
  w4: w4Json as unknown as ServiceVocabularyTopicWaveCurationCandidate,
}

const composed = composeB2bServiceVocabulary(inputs)
const vocabularyPath = join(CURATION_DIR, `${B2B2_VOCABULARY_CANDIDATE_ID}.json`)
const migrationPath = join(CURATION_DIR, `${B2B2_MIGRATION_CANDIDATE_ID}.json`)
const manifestPath = join(CURATION_DIR, `${B2B2_AUTHORITY_MANIFEST_ID}.json`)

mkdirSync(CURATION_DIR, { recursive: true })

const vocabularyWrite = writeImmutableJson(vocabularyPath, composed.vocabulary, {
  releaseId: B2B2_VOCABULARY_CANDIDATE_ID,
})
const migrationWrite = writeImmutableJson(migrationPath, composed.migration, {
  releaseId: B2B2_MIGRATION_CANDIDATE_ID,
})

const manifest: ServiceVocabularyB2bCandidate2Manifest = {
  schema: SERVICE_VOCABULARY_B2B_COMPOSITION_SCHEMA,
  release: {
    id: B2B2_AUTHORITY_MANIFEST_ID,
    version: B2B2_AUTHORITY_MANIFEST_VERSION,
    status: "candidate",
    generatedAt: "2026-08-09",
    timezone: "Asia/Riyadh",
    semanticSkillCurationStatus: "incomplete",
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
  compositionOrder: [...B2B_COMPOSITION_ORDER],
  pinnedAuthorities: B2B_PINNED_AUTHORITIES,
  outputs: {
    vocabularyCandidate: {
      id: B2B2_VOCABULARY_CANDIDATE_ID,
      version: B2B2_VOCABULARY_CANDIDATE_VERSION,
      sha256: vocabularyWrite.sha256,
    },
    migrationCandidate: {
      id: B2B2_MIGRATION_CANDIDATE_ID,
      version: B2B2_MIGRATION_CANDIDATE_VERSION,
      sha256: migrationWrite.sha256,
    },
    predecessorHistory: {
      vocabularyCandidate: {
        id: "service-vocabularies-vnext-semantic-candidate-2026-08-09",
        sha256: "64abe8ef5024e0d0ae56f7f2a81a00abe5b5e4541cb18b6e78b9a84d301386c1",
      },
      migrationCandidate: {
        id: "service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09",
        sha256: "68241de14fdb2e41e32323a01095ca9e3b910e4533ded85055e0a9fd69ad07d6",
      },
      manifest: {
        id: "service-vocabulary-b2b-composition-authority-manifest-2026-08-09",
        sha256: "7a30b26c90eb4a0dacddd881a5a2ac450b066017f47d94527d9e2578687a2ad2",
      },
    },
  },
  summary: {
    ...composed.summary,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
}

const manifestWrite = writeImmutableJson(manifestPath, manifest, {
  releaseId: B2B2_AUTHORITY_MANIFEST_ID,
})

validateB2bCandidate2Authority(
  inputs,
  structureJson as ServiceTaxonomyData,
  composed.vocabulary,
  composed.migration,
  manifest,
  {
    vocabulary: vocabularyWrite.sha256,
    migration: migrationWrite.sha256,
  }
)

console.log(
  JSON.stringify(
    {
      vocabulary: vocabularyWrite,
      migration: migrationWrite,
      manifest: manifestWrite,
      summary: composed.summary,
    },
    null,
    2
  )
)
