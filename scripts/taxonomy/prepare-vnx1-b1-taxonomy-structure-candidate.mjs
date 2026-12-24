#!/usr/bin/env node
/**
 * VNX1-B1 / B1.1 — Promote vNext structure proposal to immutable taxonomy candidates.
 * Generator-only read of proposals; runtime must not import data/taxonomy/proposals/**.
 */
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import {
  writeImmutableJson,
  writeManifestJsonAtomic,
} from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const SERVICES = join(ROOT, "data/taxonomy/services")
const RELEASES = join(SERVICES, "releases")

const LEGACY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"
const CANDIDATE1_RELEASE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06"
const CANDIDATE2_RELEASE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const CANDIDATE2_VERSION = "0.2.0-candidate.2"
const GENERATED_AT = "2026-08-06"

const LEGACY_SHA =
  "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14"
const CANDIDATE1_SHA =
  "38c817d522d04d45b5c05a59b7afa75532375352c6dd5ff0323f68d0bc55ad53"

const ARABIC_LABEL_COLLISIONS = [
  {
    arLabel: "تحسين لينكدإن",
    skillIds: ["skill_linkedin-profile", "skill_linkedin-optimization"],
  },
  {
    arLabel: "مؤثرات صوتية",
    skillIds: ["skill_sfx", "skill_sound-effects"],
  },
]

const SPLIT_BRIDGE_NOTE =
  "Final category applicability requires VNX1-B2 semantic vocabulary curation."

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function keyToSlug(key) {
  return key.split(".").join("/")
}

function buildCategories(proposal) {
  const rootsOrder = new Map(proposal.roots.map((key, index) => [key, index + 1]))
  const siblings = new Map()

  for (const node of proposal.nodes) {
    const parent = node.parentKey ?? "__root__"
    if (!siblings.has(parent)) {
      siblings.set(parent, [])
    }
    siblings.get(parent).push(node.key)
  }
  for (const keys of siblings.values()) {
    keys.sort((a, b) => a.localeCompare(b))
  }
  const siblingOrder = new Map()
  for (const [, keys] of siblings.entries()) {
    keys.forEach((key, index) => {
      siblingOrder.set(key, index + 1)
    })
  }

  const categories = proposal.nodes.map((node) => {
    const isLeaf = node.nodeType === "leaf"
    const category = {
      key: node.key,
      parentKey: node.parentKey,
      level: node.depth,
      slug: keyToSlug(node.key),
      labels: node.labels,
      order:
        node.parentKey === null
          ? rootsOrder.get(node.key) ?? 0
          : siblingOrder.get(node.key) ?? 0,
      isActive: true,
      depth: node.depth,
      nodeType: node.nodeType,
      isLeaf,
      selectable: node.selectable,
      status: "candidate",
      source: {
        kind: "vnext-structure-proposal",
        proposalSchema: proposal.schemaVersion,
        generatedAt: GENERATED_AT,
        labelReviewStatus: "proposal-not-owner-approved",
      },
    }

    if (node.launchGate !== undefined) {
      category.launchGate = node.launchGate
    }
    if (node.nativeReviewRequired !== undefined) {
      category.nativeReviewRequired = node.nativeReviewRequired
    }

    return category
  })

  categories.sort((a, b) => a.key.localeCompare(b.key))
  return categories
}

function buildCategoryByKey(categories) {
  return new Map(categories.map((category) => [category.key, category]))
}

function legacyAliasesForMapping(entry) {
  if (entry.action === "KEEP") {
    return []
  }
  if (
    entry.action === "RENAME" &&
    entry.toKeys.length === 1 &&
    entry.toKeys[0] === entry.fromKey
  ) {
    return []
  }
  return [entry.fromKey]
}

function buildCategoryMigration(proposal, targetReleaseId) {
  const mappings = [...proposal.currentToVnextMappings]
    .sort((a, b) => a.fromKey.localeCompare(b.fromKey))
    .map((entry) => ({
      fromKey: entry.fromKey,
      action: entry.action,
      toKeys: [...entry.toKeys].sort((a, b) => a.localeCompare(b)),
      legacyAliases: legacyAliasesForMapping(entry),
      reviewRequired: entry.action === "SPLIT",
      sourceParentKey: entry.sourceParentKey ?? null,
      rationale: entry.rationale,
      aliasPolicy: entry.aliasPolicy,
    }))

  return {
    sourceReleaseId: LEGACY_RELEASE_ID,
    targetReleaseId,
    mappings,
    summary: {
      ...proposal.mappingSummary,
      leafSourceCount: 68,
      leafMappedCount: 68,
      unmappedCount: 0,
    },
  }
}

function ancestorChain(key, categoryByKey) {
  const chain = []
  let current = categoryByKey.get(key)
  while (current) {
    chain.push(current.key)
    current =
      current.parentKey === null
        ? undefined
        : categoryByKey.get(current.parentKey)
  }
  return chain.reverse()
}

function remapCategoryKeys(categoryKeys, migrationByFromKey, categoryByKey) {
  const result = new Set()

  for (const legacyKey of categoryKeys) {
    const mapping = migrationByFromKey.get(legacyKey)
    if (!mapping) {
      throw new Error(`Missing migration mapping for skill category key ${legacyKey}`)
    }

    for (const targetKey of mapping.toKeys) {
      for (const ancestor of ancestorChain(targetKey, categoryByKey)) {
        result.add(ancestor)
      }
    }
  }

  return [...result].sort((a, b) => a.localeCompare(b))
}

function bridgeSkills(legacySkills, migrationByFromKey, categoryByKey) {
  const splitFromKeys = [...migrationByFromKey.values()]
    .filter((mapping) => mapping.action === "SPLIT")
    .map((mapping) => mapping.fromKey)
  const splitFromKeySet = new Set(splitFromKeys)
  const splitBridgeReviews = []

  const skills = legacySkills.map((skill) => {
    const splitCategoryKeys = []
    for (const legacyKey of skill.categoryKeys) {
      if (splitFromKeySet.has(legacyKey)) {
        const mapping = migrationByFromKey.get(legacyKey)
        splitCategoryKeys.push({
          fromKey: legacyKey,
          toKeys: [...mapping.toKeys].sort((a, b) => a.localeCompare(b)),
        })
      }
    }

    if (splitCategoryKeys.length > 0) {
      splitBridgeReviews.push({
        skillId: skill.id,
        splitCategoryKeys,
        reviewRequired: true,
        note: SPLIT_BRIDGE_NOTE,
      })
    }

    const categoryKeys = remapCategoryKeys(
      skill.categoryKeys,
      migrationByFromKey,
      categoryByKey
    )

    return {
      id: skill.id,
      slug: skill.slug,
      labels: skill.labels,
      aliases: skill.aliases,
      type: skill.type,
      weight: skill.weight,
      isActive: skill.isActive,
      status: skill.status,
      categoryKeys,
      related: skill.related,
    }
  })

  skills.sort((a, b) => a.id.localeCompare(b.id))
  splitBridgeReviews.sort((a, b) => a.skillId.localeCompare(b.skillId))

  return { skills, splitBridgeReviews }
}

function buildArtifact(proposal, legacy, releaseId, version) {
  const categories = buildCategories(proposal)
  const categoryByKey = buildCategoryByKey(categories)
  const categoryMigration = buildCategoryMigration(proposal, releaseId)

  const migrationByFromKey = new Map(
    categoryMigration.mappings.map((mapping) => [mapping.fromKey, mapping])
  )

  const { skills, splitBridgeReviews } = bridgeSkills(
    legacy.skills,
    migrationByFromKey,
    categoryByKey
  )

  return {
    release: {
      id: releaseId,
      domain: "services",
      version,
      status: "candidate",
      generatedAt: GENERATED_AT,
      sourceReleaseId: LEGACY_RELEASE_ID,
      activationRule:
        "Candidate vNext structure is available only to explicit review/development access modes.",
      structureOnly: true,
      semanticSkillCurationStatus: "incomplete",
    },
    categories,
    skills,
    categoryMigration,
    semanticSkillCurationStatus: "incomplete",
    skillBridgeReview: {
      bridgeCount: skills.length,
      sourceSkillCount: legacy.skills.length,
      splitBridgeReviews,
      arabicLabelCollisions: ARABIC_LABEL_COLLISIONS,
      semanticCurationStatus: "incomplete",
      note: "VNX1-B1 bridges legacy category keys only; semantic skill/tool/platform registry curation is VNX1-B2.",
    },
  }
}

function assertCounts(artifact) {
  const roots = artifact.categories.filter((c) => c.nodeType === "root")
  const groups = artifact.categories.filter((c) => c.nodeType === "group")
  const leaves = artifact.categories.filter((c) => c.nodeType === "leaf")
  const maxDepth = Math.max(...artifact.categories.map((c) => c.depth))

  const expected = {
    total: 198,
    roots: 14,
    groups: 48,
    leaves: 136,
    maxDepth: 2,
    mappings: 78,
    skills: 700,
  }

  const actual = {
    total: artifact.categories.length,
    roots: roots.length,
    groups: groups.length,
    leaves: leaves.length,
    maxDepth,
    mappings: artifact.categoryMigration.mappings.length,
    skills: artifact.skills.length,
  }

  for (const [key, value] of Object.entries(expected)) {
    if (actual[key] !== value) {
      throw new Error(
        `Count mismatch for ${key}: expected ${value}, got ${actual[key]}`
      )
    }
  }
}

function assertSkillCategoryRefs(artifact) {
  const keys = new Set(artifact.categories.map((category) => category.key))
  for (const skill of artifact.skills) {
    for (const categoryKey of skill.categoryKeys) {
      if (!keys.has(categoryKey)) {
        throw new Error(
          `Skill ${skill.id} references unknown category ${categoryKey}`
        )
      }
    }
  }
}

function assertKeyChangingRenameAliases(artifact) {
  for (const mapping of artifact.categoryMigration.mappings) {
    if (
      mapping.action === "RENAME" &&
      (mapping.toKeys.length !== 1 || mapping.toKeys[0] !== mapping.fromKey)
    ) {
      if (!mapping.legacyAliases.includes(mapping.fromKey)) {
        throw new Error(
          `Key-changing RENAME ${mapping.fromKey} missing legacy alias`
        )
      }
    }
  }
}

mkdirSync(RELEASES, { recursive: true })

const proposal = JSON.parse(
  readFileSync(
    join(ROOT, "data/taxonomy/proposals/services-taxonomy-vnext.proposal.json"),
    "utf8"
  )
)
const legacy = JSON.parse(
  readFileSync(join(RELEASES, `${LEGACY_RELEASE_ID}.json`), "utf8")
)

const candidate1Path = join(RELEASES, `${CANDIDATE1_RELEASE_ID}.json`)
const candidate1Sha = sha256File(candidate1Path)
if (candidate1Sha !== CANDIDATE1_SHA) {
  throw new Error(`Candidate.1 SHA drift: ${candidate1Sha}`)
}

const artifact = buildArtifact(
  proposal,
  legacy,
  CANDIDATE2_RELEASE_ID,
  CANDIDATE2_VERSION
)
assertCounts(artifact)
assertSkillCategoryRefs(artifact)
assertKeyChangingRenameAliases(artifact)

const artifactPath = join(RELEASES, `${CANDIDATE2_RELEASE_ID}.json`)
const artifactWritten = writeImmutableJson(artifactPath, artifact, {
  releaseId: CANDIDATE2_RELEASE_ID,
})

const legacyPath = join(RELEASES, `${LEGACY_RELEASE_ID}.json`)
const legacySha = sha256File(legacyPath)
if (legacySha !== LEGACY_SHA) {
  throw new Error(`Legacy taxonomy SHA drift: ${legacySha}`)
}

const manifestPath = join(SERVICES, "service-taxonomy.release-manifest.json")
const existingManifest = JSON.parse(readFileSync(manifestPath, "utf8"))

const legacyEntry = existingManifest.releases.find(
  (entry) => entry.id === LEGACY_RELEASE_ID
)
if (!legacyEntry || legacyEntry.sha256 !== LEGACY_SHA) {
  throw new Error("Legacy manifest entry missing or SHA drift")
}

const candidate1Entry = existingManifest.releases.find(
  (entry) => entry.id === CANDIDATE1_RELEASE_ID
)
if (!candidate1Entry || candidate1Entry.sha256 !== CANDIDATE1_SHA) {
  throw new Error("Candidate.1 manifest entry missing or SHA drift")
}

const candidate2Entry = {
  id: CANDIDATE2_RELEASE_ID,
  version: CANDIDATE2_VERSION,
  status: "candidate",
  artifactPath: `data/taxonomy/services/releases/${CANDIDATE2_RELEASE_ID}.json`,
  sha256: artifactWritten.sha256,
}

const hasCandidate2 = existingManifest.releases.some(
  (entry) => entry.id === CANDIDATE2_RELEASE_ID
)
const nextManifest = {
  ...existingManifest,
  currentReviewReleaseId: LEGACY_RELEASE_ID,
  releases: hasCandidate2
    ? existingManifest.releases.map((entry) =>
        entry.id === CANDIDATE2_RELEASE_ID ? candidate2Entry : entry
      )
    : [...existingManifest.releases, candidate2Entry],
}

const manifestWritten = writeManifestJsonAtomic(
  manifestPath,
  nextManifest,
  {
    [LEGACY_RELEASE_ID]: legacySha,
    [CANDIDATE1_RELEASE_ID]: CANDIDATE1_SHA,
    [CANDIDATE2_RELEASE_ID]: artifactWritten.sha256,
  }
)

console.log(
  JSON.stringify(
    {
      releaseId: CANDIDATE2_RELEASE_ID,
      version: CANDIDATE2_VERSION,
      artifactPath,
      artifactSha256: artifactWritten.sha256,
      artifactBytes: artifactWritten.bytes,
      manifestSha256: manifestWritten.sha256,
      candidate1Sha256: CANDIDATE1_SHA,
      counts: {
        categories: artifact.categories.length,
        roots: artifact.categories.filter((c) => c.nodeType === "root").length,
        groups: artifact.categories.filter((c) => c.nodeType === "group").length,
        leaves: artifact.categories.filter((c) => c.nodeType === "leaf").length,
        mappings: artifact.categoryMigration.mappings.length,
        skills: artifact.skills.length,
        splitBridgeReviews: artifact.skillBridgeReview.splitBridgeReviews.length,
      },
      wroteArtifact: artifactWritten.wrote,
      wroteManifest: manifestWritten.wrote,
    },
    null,
    2
  )
)
