#!/usr/bin/env node
/**
 * R2 — Materialize and publish the exact-four Services runtime release set from
 * reviewed VNX1-E3 authorities. Deterministic; never mutates candidate bytes.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import {
  writeImmutableJson,
  writeManifestJsonAtomic,
} from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const SERVICES = join(ROOT, "data/taxonomy/services")
const RELEASES = join(SERVICES, "releases")
const CURATION = join(SERVICES, "curation")

const SOURCE_PINS = {
  structure: {
    path: join(RELEASES, "service-taxonomy-vnext-structure-candidate-2026-08-17.json"),
    sha256: "2023fb9f17e3e0b29ca54c7beb389a7e513d88c7b44131692f43f6e62cd71f45",
  },
  gig: {
    path: join(RELEASES, "service-gig-schema-vnext-candidate-2026-08-17.json"),
    sha256: "a10242a5bfea5278444eb17bca50e47e86c55a5a5a247b565851a49c27667ca0",
  },
  brief: {
    path: join(RELEASES, "service-brief-schema-vnext-candidate-2026-08-17.json"),
    sha256: "f119923f44b4a0577b61c2e89edf55a48f63f2857ecd633a6626f85ff510fcd3",
  },
  b2bVocabulary: {
    path: join(CURATION, "service-vocabularies-vnext-semantic-candidate-2026-08-17.json"),
    sha256: "685213a2572b48a75483ccb3ebbfab90de65b9d0aee50b9f330d940cf8f91422",
  },
  availability: {
    path: join(RELEASES, "service-launch-availability-vnext-candidate-2026-08-10.json"),
    sha256: "51fd2b4e40c8c5526db94438093e0d9f927c6fe6a600fbaf7b82446a780b4aee",
  },
}

const PUBLISHED = {
  taxonomy: {
    id: "service-taxonomy-published-vnext-2026-08-17",
    version: "1.0.0",
  },
  gig: {
    id: "service-gig-schema-published-vnext-2026-08-17",
    version: "1.0.0",
  },
  brief: {
    id: "service-brief-schema-published-vnext-2026-08-17",
    version: "1.0.0",
  },
  availability: {
    id: "service-launch-availability-published-vnext-2026-08-17",
    version: "1.0.0",
  },
  bundle: {
    id: "service-release-bundle-published-vnext-2026-08-17",
    version: "1.0.0",
  },
}

const GENERATED_AT = "2026-08-17"
const EVIDENCE_SOURCE =
  "docs/release-reviews/2026-08-17_service-vnext-r2-publication-review.md"

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"))
}

function assertSourcePins() {
  for (const [label, pin] of Object.entries(SOURCE_PINS)) {
    const actual = sha256File(pin.path)
    if (actual !== pin.sha256) {
      throw new Error(
        `E3 source SHA mismatch for ${label}: expected ${pin.sha256}, found ${actual}`
      )
    }
  }
}

function mapCredentialPosture(value) {
  if (value === "POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK") {
    return "POLICY_EVIDENCE_REQUIRED"
  }
  return value
}

function materializeTaxonomy(structure, b2bVocabulary) {
  const categories = structure.categories.map((category) => ({
    ...category,
    status: "published",
  }))

  const skills = b2bVocabulary.registries.skills.map((skill) => ({
    id: skill.id,
    slug: skill.id.replace(/^skill\./, ""),
    labels: {
      en: skill.labels.en,
      ar: skill.labels.ar,
    },
    aliases: {
      en: [...(skill.aliases?.en ?? [])],
      ar: [...(skill.aliases?.ar ?? [])],
    },
    type: "topic",
    weight: 0.5,
    isActive: true,
    categoryKeys: [...skill.applicableCategoryKeys],
    related: [],
    status: "published",
  }))

  return {
    release: {
      id: PUBLISHED.taxonomy.id,
      domain: "services",
      version: PUBLISHED.taxonomy.version,
      status: "published",
      generatedAt: GENERATED_AT,
      sourceReleaseId: structure.release.id,
      sourceVocabularyId: b2bVocabulary.release.id,
      activationRule:
        "Published vNext runtime taxonomy with categories from reviewed structure and skills from reviewed B2B vocabulary.",
      structureOnly: false,
      semanticSkillCurationStatus: "complete",
    },
    categories,
    skills,
  }
}

function projectGigRuntime(gigCandidate) {
  return {
    release: {
      id: PUBLISHED.gig.id,
      domain: "services",
      version: PUBLISHED.gig.version,
      status: "published",
      generatedAt: GENERATED_AT,
      sourceReleaseId: gigCandidate.release.id,
      activationRule:
        "Published vNext Gig schema derived from reviewed E3 candidate without semantic mutation.",
    },
    metadataFields: gigCandidate.metadataFields,
    optionSets: gigCandidate.optionSets,
    presetFieldDefinitions: gigCandidate.presetFieldDefinitions,
    featureRows: gigCandidate.featureRows,
    extras: gigCandidate.extras,
    serviceTypeGroups: gigCandidate.serviceTypeGroups,
    categoryDefaultKeys: gigCandidate.categoryDefaultKeys,
    subcategoryAugmentKeys: gigCandidate.subcategoryAugmentKeys,
    categorySpecs: gigCandidate.categorySpecs,
  }
}

function projectBriefRuntime(briefCandidate) {
  return {
    release: {
      id: PUBLISHED.brief.id,
      domain: "services",
      version: PUBLISHED.brief.version,
      status: "published",
      generatedAt: GENERATED_AT,
      sourceReleaseId: briefCandidate.release.id,
      activationRule:
        "Published vNext Client Brief schema derived from reviewed E3 candidate without semantic mutation.",
    },
    categoryBriefSpecs: briefCandidate.categoryBriefSpecs,
    publishFields: [],
    conditionalFields: {},
    visibilityRules: {},
  }
}

function projectAvailabilityRuntime(availabilityCandidate) {
  const entries = availabilityCandidate.entries.map((entry) => {
    const proposedState = entry.candidateRecommendedState
    const selectableUnderState =
      proposedState === "ENABLED" || proposedState === "ENABLED_SELF_DECLARED"
    return {
      categoryKey: entry.leafKey,
      proposedState,
      selectableUnderState,
      evidenceSource:
        entry.dependencies?.policyEvidenceSources?.[0] ?? EVIDENCE_SOURCE,
      policyClassification: entry.policyClassification,
      regulatedRiskFlag: entry.regulatedOrHighRisk === true,
      credentialPosture: mapCredentialPosture(entry.credentialPosture),
      onSiteRiskFlag: entry.onSiteLocationRequirement !== "NONE",
      ownerReviewRequired: entry.ownerReviewRequired !== false,
      reason: entry.rationale,
    }
  })

  const enabledCount = entries.filter((entry) => entry.proposedState === "ENABLED").length
  const comingSoonCount = entries.filter(
    (entry) => entry.proposedState === "COMING_SOON"
  ).length
  if (enabledCount !== 35 || comingSoonCount !== 101) {
    throw new Error(
      `Availability projection counts drift: ENABLED=${enabledCount}, COMING_SOON=${comingSoonCount}`
    )
  }

  return {
    release: {
      id: PUBLISHED.availability.id,
      domain: "services",
      version: PUBLISHED.availability.version,
      status: "published",
      generatedAt: GENERATED_AT,
      sourceReleaseId: availabilityCandidate.release.id,
      source: "Published projection of reviewed VNX1-D availability authority.",
      activationRule:
        "Published launch availability overlay preserving reviewed 35 ENABLED / 101 COMING_SOON counts.",
    },
    entries,
  }
}

function assertTaxonomyMaterialization(taxonomy, categoryKeys) {
  const leaves = taxonomy.categories.filter((category) => category.isLeaf)
  if (taxonomy.categories.length !== 198) {
    throw new Error(`Expected 198 categories, found ${taxonomy.categories.length}`)
  }
  if (leaves.length !== 136) {
    throw new Error(`Expected 136 leaves, found ${leaves.length}`)
  }
  if (taxonomy.skills.length !== 278) {
    throw new Error(`Expected 278 skills, found ${taxonomy.skills.length}`)
  }
  const emptyApplicability = taxonomy.skills.filter(
    (skill) => skill.categoryKeys.length === 0
  )
  if (emptyApplicability.length !== 0) {
    throw new Error(
      `Expected 0 empty skill applicability, found ${emptyApplicability.length}`
    )
  }
  for (const skill of taxonomy.skills) {
    for (const key of skill.categoryKeys) {
      if (!categoryKeys.has(key)) {
        throw new Error(`Skill ${skill.id} references unknown category ${key}`)
      }
    }
  }
}

function verifiedHashesForManifest(manifest, newEntryHashes) {
  const verified = { ...newEntryHashes }
  for (const entry of manifest.releases ?? manifest.bundles ?? []) {
    if (!verified[entry.id]) {
      verified[entry.id] = sha256File(join(ROOT, entry.artifactPath))
    }
  }
  return verified
}

function appendPublishedManifestEntry(manifest, entry) {
  return {
    ...manifest,
    currentPublishedReleaseId: entry.id,
    releases: [...manifest.releases, entry],
  }
}

function buildComponentRef(id, version, sha256) {
  return {
    id,
    version,
    status: "published",
    artifactPath: `data/taxonomy/services/releases/${id}.json`,
    sha256,
  }
}

function main() {
  assertSourcePins()

  const structure = readJson(SOURCE_PINS.structure.path)
  const gigCandidate = readJson(SOURCE_PINS.gig.path)
  const briefCandidate = readJson(SOURCE_PINS.brief.path)
  const b2bVocabulary = readJson(SOURCE_PINS.b2bVocabulary.path)
  const availabilityCandidate = readJson(SOURCE_PINS.availability.path)

  const taxonomy = materializeTaxonomy(structure, b2bVocabulary)
  const categoryKeys = new Set(taxonomy.categories.map((category) => category.key))
  assertTaxonomyMaterialization(taxonomy, categoryKeys)

  const gig = projectGigRuntime(gigCandidate)
  const brief = projectBriefRuntime(briefCandidate)
  const availability = projectAvailabilityRuntime(availabilityCandidate)

  const taxonomyWrite = writeImmutableJson(
    join(RELEASES, `${PUBLISHED.taxonomy.id}.json`),
    taxonomy,
    { releaseId: PUBLISHED.taxonomy.id }
  )
  const gigWrite = writeImmutableJson(join(RELEASES, `${PUBLISHED.gig.id}.json`), gig, {
    releaseId: PUBLISHED.gig.id,
  })
  const briefWrite = writeImmutableJson(
    join(RELEASES, `${PUBLISHED.brief.id}.json`),
    brief,
    { releaseId: PUBLISHED.brief.id }
  )
  const availabilityWrite = writeImmutableJson(
    join(RELEASES, `${PUBLISHED.availability.id}.json`),
    availability,
    { releaseId: PUBLISHED.availability.id }
  )

  const componentRefs = {
    taxonomy: buildComponentRef(
      PUBLISHED.taxonomy.id,
      PUBLISHED.taxonomy.version,
      taxonomyWrite.sha256
    ),
    gigSchema: buildComponentRef(
      PUBLISHED.gig.id,
      PUBLISHED.gig.version,
      gigWrite.sha256
    ),
    briefSchema: buildComponentRef(
      PUBLISHED.brief.id,
      PUBLISHED.brief.version,
      briefWrite.sha256
    ),
    availability: buildComponentRef(
      PUBLISHED.availability.id,
      PUBLISHED.availability.version,
      availabilityWrite.sha256
    ),
  }

  const bundle = {
    release: {
      id: PUBLISHED.bundle.id,
      version: PUBLISHED.bundle.version,
      status: "published",
      domain: "services",
      generatedAt: GENERATED_AT,
      source: "R2 published exact-four Services runtime bundle from reviewed VNX1-E3 authorities.",
      activationRule:
        "Published bundle pins taxonomy, Gig schema, Client Brief schema, and launch availability for production published-only resolution.",
      componentSummary: {
        taxonomyReleaseId: PUBLISHED.taxonomy.id,
        gigSchemaReleaseId: PUBLISHED.gig.id,
        briefSchemaReleaseId: PUBLISHED.brief.id,
        availabilityReleaseId: PUBLISHED.availability.id,
      },
    },
    components: componentRefs,
  }

  const bundleWrite = writeImmutableJson(
    join(RELEASES, `${PUBLISHED.bundle.id}.json`),
    bundle,
    { releaseId: PUBLISHED.bundle.id }
  )

  const verifiedHashes = {
    [PUBLISHED.taxonomy.id]: taxonomyWrite.sha256,
    [PUBLISHED.gig.id]: gigWrite.sha256,
    [PUBLISHED.brief.id]: briefWrite.sha256,
    [PUBLISHED.availability.id]: availabilityWrite.sha256,
    [PUBLISHED.bundle.id]: bundleWrite.sha256,
  }

  const taxonomyManifest = appendPublishedManifestEntry(
    readJson(join(SERVICES, "service-taxonomy.release-manifest.json")),
    componentRefs.taxonomy
  )
  const gigManifest = appendPublishedManifestEntry(
    readJson(join(SERVICES, "service-gig-schema.release-manifest.json")),
    componentRefs.gigSchema
  )
  const briefManifest = appendPublishedManifestEntry(
    readJson(join(SERVICES, "service-brief-schema.release-manifest.json")),
    componentRefs.briefSchema
  )
  const availabilityManifest = appendPublishedManifestEntry(
    readJson(join(SERVICES, "service-launch-availability.release-manifest.json")),
    componentRefs.availability
  )
  const bundleManifest = {
    ...readJson(join(SERVICES, "service-release-bundle.release-manifest.json")),
    currentPublishedBundleId: PUBLISHED.bundle.id,
    bundles: [
      ...readJson(join(SERVICES, "service-release-bundle.release-manifest.json"))
        .bundles,
      {
        id: PUBLISHED.bundle.id,
        version: PUBLISHED.bundle.version,
        status: "published",
        artifactPath: `data/taxonomy/services/releases/${PUBLISHED.bundle.id}.json`,
        sha256: bundleWrite.sha256,
      },
    ],
  }

  writeManifestJsonAtomic(
    join(SERVICES, "service-taxonomy.release-manifest.json"),
    taxonomyManifest,
    verifiedHashesForManifest(taxonomyManifest, {
      [PUBLISHED.taxonomy.id]: taxonomyWrite.sha256,
    })
  )
  writeManifestJsonAtomic(
    join(SERVICES, "service-gig-schema.release-manifest.json"),
    gigManifest,
    verifiedHashesForManifest(gigManifest, {
      [PUBLISHED.gig.id]: gigWrite.sha256,
    })
  )
  writeManifestJsonAtomic(
    join(SERVICES, "service-brief-schema.release-manifest.json"),
    briefManifest,
    verifiedHashesForManifest(briefManifest, {
      [PUBLISHED.brief.id]: briefWrite.sha256,
    })
  )
  writeManifestJsonAtomic(
    join(SERVICES, "service-launch-availability.release-manifest.json"),
    availabilityManifest,
    verifiedHashesForManifest(availabilityManifest, {
      [PUBLISHED.availability.id]: availabilityWrite.sha256,
    })
  )
  writeManifestJsonAtomic(
    join(SERVICES, "service-release-bundle.release-manifest.json"),
    bundleManifest,
    verifiedHashesForManifest(bundleManifest, {
      [PUBLISHED.bundle.id]: bundleWrite.sha256,
    }),
    { selectionKey: "currentPublishedBundleId" }
  )

  console.log(
    JSON.stringify(
      {
        published: PUBLISHED,
        shas: verifiedHashes,
        taxonomy: {
          categoryCount: taxonomy.categories.length,
          leafCount: taxonomy.categories.filter((category) => category.isLeaf).length,
          skillCount: taxonomy.skills.length,
          emptyApplicability: taxonomy.skills.filter(
            (skill) => skill.categoryKeys.length === 0
          ).length,
        },
        availability: {
          enabled: availability.entries.filter((entry) => entry.proposedState === "ENABLED")
            .length,
          comingSoon: availability.entries.filter(
            (entry) => entry.proposedState === "COMING_SOON"
          ).length,
        },
        reviewPointers: {
          taxonomy: taxonomyManifest.currentReviewReleaseId,
          gig: gigManifest.currentReviewReleaseId,
          brief: briefManifest.currentReviewReleaseId,
          availability: availabilityManifest.currentReviewReleaseId,
          bundle: bundleManifest.currentReviewBundleId,
        },
        publishedPointers: {
          taxonomy: taxonomyManifest.currentPublishedReleaseId,
          gig: gigManifest.currentPublishedReleaseId,
          brief: briefManifest.currentPublishedReleaseId,
          availability: availabilityManifest.currentPublishedReleaseId,
          bundle: bundleManifest.currentPublishedBundleId,
        },
      },
      null,
      2
    )
  )
}

main()
