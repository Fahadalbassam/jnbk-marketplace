#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const EXPORTER_VERSION = "1.0.0"
export const MOBILE_TAXONOMY_SCHEMA_VERSION = "jnbk.mobile-taxonomy.fixture.v1"
export const MOBILE_TAXONOMY_CONTRACT_VERSION = "1.0.1"

export const SOURCE_DEFINITIONS = Object.freeze([
  Object.freeze({
    key: "shopTaxonomy",
    path: "data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json",
  }),
  Object.freeze({
    key: "serviceTaxonomy",
    path: "data/taxonomy/services/service-taxonomy.candidate.v0.1.json",
  }),
  Object.freeze({
    key: "serviceGigSchema",
    path: "data/taxonomy/services/service-gig-schema.candidate.v0.1.json",
  }),
  Object.freeze({
    key: "serviceBriefSchema",
    path: "data/taxonomy/services/service-brief-schema.candidate.v0.1.json",
  }),
])

export const EXPECTED_DOMAINS = Object.freeze({
  shop: Object.freeze({
    nodeCount: 134,
    rootCount: 5,
    groupCount: 28,
    selectableLeafCount: 101,
    maximumDepth: 2,
    rootKeys: Object.freeze([
      "electronics",
      "home-living",
      "fashion",
      "books-stationery",
      "sports-outdoors",
    ]),
  }),
  services: Object.freeze({
    nodeCount: 78,
    rootCount: 10,
    groupCount: 0,
    selectableLeafCount: 68,
    maximumDepth: 1,
    rootKeys: Object.freeze([
      "graphics-design",
      "digital-marketing",
      "writing-translation",
      "video-animation",
      "music-audio",
      "programming-tech",
      "data",
      "business",
      "lifestyle",
      "tutoring-education",
    ]),
  }),
})

const SHA256_PATTERN = /^[a-f0-9]{64}$/i
const SOURCE_COMMIT_PATTERN = /^[a-f0-9]{7,64}$/i
const FORBIDDEN_CATEGORY_KEYS = new Set([
  "skills",
  "metadataFields",
  "categorySpecs",
  "categoryBriefSpecs",
  "publishFields",
])

/**
 * @typedef {object} MobileTaxonomyExportOptions
 * @property {string} [sourceRoot]
 * @property {string} [sourceCommit]
 * @property {string} [generatedAt]
 * @property {Record<string, string> | string[]} [expectedSourceHashes]
 * @property {boolean} [includeSkills]
 */

export class MobileTaxonomyExportError extends Error {
  constructor(issues) {
    const normalizedIssues = Array.isArray(issues) ? issues : [issues]
    super(
      `Mobile taxonomy export failed:\n${normalizedIssues
        .map((issue) => `- [${issue.code}] ${issue.message}`)
        .join("\n")}`
    )
    this.name = "MobileTaxonomyExportError"
    this.issues = normalizedIssues
  }
}

function issue(code, message) {
  return { code, message }
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function normalizeRelativePath(value) {
  return value.replaceAll("\\", "/")
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

function compareNodes(left, right) {
  if (left.order !== right.order) return left.order - right.order
  return left.key.localeCompare(right.key, "en")
}

function hasSameValues(left, right) {
  return (
    Array.isArray(left) &&
    Array.isArray(right) &&
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  )
}

function resolveSourceFile(sourceRoot, sourcePath) {
  const root = resolve(sourceRoot)
  const target = resolve(root, sourcePath)
  const pathFromRoot = relative(root, target)
  if (
    pathFromRoot === "" ||
    pathFromRoot === ".." ||
    pathFromRoot.startsWith("../") ||
    pathFromRoot.startsWith("..\\") ||
    isAbsolute(pathFromRoot)
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "INVALID_SOURCE_PATH",
        `Source path escapes the source root: ${sourcePath}`
      )
    )
  }
  return target
}

function readJsonSource(sourceRoot, definition) {
  const filePath = resolveSourceFile(sourceRoot, definition.path)
  if (!existsSync(filePath)) {
    throw new MobileTaxonomyExportError(
      issue(
        "SOURCE_FILE_MISSING",
        `Required source file is missing: ${definition.path}`
      )
    )
  }

  const bytes = readFileSync(filePath)
  let data
  try {
    data = JSON.parse(bytes.toString("utf8"))
  } catch (error) {
    throw new MobileTaxonomyExportError(
      issue(
        "SOURCE_JSON_MALFORMED",
        `Required source file contains malformed JSON: ${definition.path} (${error.message})`
      )
    )
  }

  const release =
    isRecord(data) && isRecord(data.release) ? data.release : undefined
  return {
    key: definition.key,
    path: definition.path,
    data,
    sourceRecord: {
      path: definition.path,
      sha256: sha256(bytes),
      ...(release?.id ? { releaseId: release.id } : {}),
      ...(release?.version ? { releaseVersion: release.version } : {}),
      ...(release?.status ? { releaseStatus: release.status } : {}),
    },
  }
}

function sourceMapFromEntries(entries) {
  return Object.fromEntries(entries.map((entry) => [entry.key, entry]))
}

export function readMobileTaxonomySources(sourceRoot) {
  if (!sourceRoot) {
    throw new MobileTaxonomyExportError(
      issue("SOURCE_ROOT_REQUIRED", "A source repository root is required.")
    )
  }
  return sourceMapFromEntries(
    SOURCE_DEFINITIONS.map((definition) =>
      readJsonSource(sourceRoot, definition)
    )
  )
}

function parseExpectedHashEntries(expectedSourceHashes) {
  if (!expectedSourceHashes) return new Map()
  const values = Array.isArray(expectedSourceHashes)
    ? expectedSourceHashes
    : Object.entries(expectedSourceHashes).map(
        ([path, hash]) => `${path}=${hash}`
      )
  const expected = new Map()

  for (const value of values) {
    const separator = value.indexOf("=")
    const sourcePath =
      separator === -1 ? "" : normalizeRelativePath(value.slice(0, separator))
    const expectedHash =
      separator === -1 ? "" : value.slice(separator + 1).toLowerCase()
    if (!sourcePath || !SHA256_PATTERN.test(expectedHash)) {
      throw new MobileTaxonomyExportError(
        issue(
          "INVALID_EXPECTED_SOURCE_HASH",
          `Expected source hash must use path=64-character-sha256: ${value}`
        )
      )
    }
    if (expected.has(sourcePath)) {
      throw new MobileTaxonomyExportError(
        issue(
          "DUPLICATE_EXPECTED_SOURCE_HASH",
          `Duplicate expected source hash: ${sourcePath}`
        )
      )
    }
    expected.set(sourcePath, expectedHash)
  }
  return expected
}

export function verifyExpectedSourceHashes(
  sourceRecords,
  expectedSourceHashes
) {
  const expected = parseExpectedHashEntries(expectedSourceHashes)
  const actualByPath = new Map(
    sourceRecords.map((record) => [record.path, record.sha256])
  )
  const issues = []

  for (const [sourcePath, expectedHash] of expected) {
    const actualHash = actualByPath.get(sourcePath)
    if (!actualHash) {
      issues.push(
        issue(
          "UNKNOWN_EXPECTED_SOURCE_HASH_PATH",
          `Expected source hash refers to an unknown source path: ${sourcePath}`
        )
      )
    } else if (actualHash !== expectedHash) {
      issues.push(
        issue(
          "SOURCE_HASH_MISMATCH",
          `SHA-256 mismatch for ${sourcePath}: expected ${expectedHash}, received ${actualHash}`
        )
      )
    }
  }

  if (issues.length > 0) throw new MobileTaxonomyExportError(issues)
}

function normalizeGeneratedAt(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new MobileTaxonomyExportError(
      issue(
        "GENERATED_AT_REQUIRED",
        "A deterministic generated-at value is required."
      )
    )
  }
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) {
    throw new MobileTaxonomyExportError(
      issue("INVALID_GENERATED_AT", `Invalid generated-at timestamp: ${value}`)
    )
  }
  return date.toISOString()
}

function runGit(sourceRoot, args) {
  const result = spawnSync("git", ["-C", sourceRoot, ...args], {
    encoding: "utf8",
    windowsHide: true,
  })
  if (result.status !== 0) return undefined
  return result.stdout.trim()
}

function sourceGitRoot(sourceRoot) {
  const gitRoot = runGit(sourceRoot, ["rev-parse", "--show-toplevel"])
  if (!gitRoot) return undefined
  const normalizedSourceRoot = resolve(sourceRoot).toLowerCase()
  const normalizedGitRoot = resolve(gitRoot).toLowerCase()
  return normalizedSourceRoot === normalizedGitRoot ? gitRoot : undefined
}

function assertSourceCommitAvailable(gitRoot, sourceCommit) {
  if (runGit(gitRoot, ["cat-file", "-t", sourceCommit]) === "commit") return
  throw new MobileTaxonomyExportError(
    issue(
      "SOURCE_COMMIT_SOURCE_UNAVAILABLE",
      `Source commit ${sourceCommit} is unavailable in the source repository.`
    )
  )
}

function readGitObjects(gitRoot, objectSpecs) {
  const result = spawnSync(
    "git",
    ["-C", gitRoot, "cat-file", "--batch-check=%(objectname) %(objecttype)"],
    {
      input: `${objectSpecs.join("\n")}\n`,
      encoding: "utf8",
      windowsHide: true,
    }
  )
  if (result.status !== 0) return undefined
  const lines = result.stdout.trim().split(/\r?\n/)
  if (lines.length !== objectSpecs.length) return undefined
  return lines.map((line) => {
    const match = /^([a-f0-9]{40,64}) ([a-z]+)$/i.exec(line)
    return match ? { objectName: match[1], objectType: match[2] } : undefined
  })
}

export function verifySourcesMatchSourceCommit(
  sourceRoot,
  sourceCommit,
  sourceRecords
) {
  const gitRoot = sourceGitRoot(sourceRoot)
  if (!gitRoot) return
  const objects = readGitObjects(gitRoot, [
    sourceCommit,
    ...sourceRecords.map(
      (sourceRecord) => `${sourceCommit}:${sourceRecord.path}`
    ),
  ])
  if (!objects || objects[0]?.objectType !== "commit") {
    throw new MobileTaxonomyExportError(
      issue(
        "SOURCE_COMMIT_SOURCE_UNAVAILABLE",
        `Source commit ${sourceCommit} is unavailable in the source repository.`
      )
    )
  }
  const committedSources = objects.slice(1)
  if (committedSources.some((object) => object?.objectType !== "blob")) {
    throw new MobileTaxonomyExportError(
      issue(
        "SOURCE_COMMIT_SOURCE_UNAVAILABLE",
        `Source commit ${sourceCommit} does not contain every required taxonomy source path.`
      )
    )
  }

  const workingBlobOutput = runGit(gitRoot, [
    "hash-object",
    "--no-filters",
    "--",
    ...sourceRecords.map((sourceRecord) => sourceRecord.path),
  ])
  const workingBlobs = workingBlobOutput?.split(/\r?\n/)
  if (
    !workingBlobs ||
    workingBlobs.length !== sourceRecords.length ||
    workingBlobs.some((objectName) => !/^[a-f0-9]{40,64}$/i.test(objectName))
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "SOURCE_COMMIT_SOURCE_UNAVAILABLE",
        `Source commit ${sourceCommit} cannot be compared with required taxonomy sources.`
      )
    )
  }

  for (let index = 0; index < sourceRecords.length; index += 1) {
    if (
      committedSources[index].objectName.toLowerCase() !==
      workingBlobs[index].toLowerCase()
    ) {
      throw new MobileTaxonomyExportError(
        issue(
          "SOURCE_COMMIT_CONTENT_MISMATCH",
          `Working-tree taxonomy source bytes do not match source commit ${sourceCommit}.`
        )
      )
    }
  }
}

export function resolveProvenance({ sourceRoot, sourceCommit, generatedAt }) {
  const gitRoot = sourceGitRoot(sourceRoot)
  const repositoryHead = gitRoot
    ? runGit(gitRoot, ["rev-parse", "HEAD"])
    : undefined
  const resolvedSourceCommit = sourceCommit ?? repositoryHead
  if (
    !resolvedSourceCommit ||
    !SOURCE_COMMIT_PATTERN.test(resolvedSourceCommit)
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "SOURCE_COMMIT_REQUIRED",
        "Provide --source-commit when the source root is not a Git repository."
      )
    )
  }
  if (gitRoot) assertSourceCommitAvailable(gitRoot, resolvedSourceCommit)

  if (generatedAt) {
    return {
      sourceCommit: resolvedSourceCommit,
      generatedAt: normalizeGeneratedAt(generatedAt),
    }
  }

  if (process.env.SOURCE_DATE_EPOCH) {
    const epoch = Number(process.env.SOURCE_DATE_EPOCH)
    if (!Number.isInteger(epoch) || epoch < 0) {
      throw new MobileTaxonomyExportError(
        issue(
          "INVALID_SOURCE_DATE_EPOCH",
          "SOURCE_DATE_EPOCH must be a non-negative integer."
        )
      )
    }
    return {
      sourceCommit: resolvedSourceCommit,
      generatedAt: new Date(epoch * 1_000).toISOString(),
    }
  }

  const commitTimestamp =
    gitRoot &&
    runGit(gitRoot, ["show", "-s", "--format=%cI", resolvedSourceCommit])
  if (!commitTimestamp) {
    throw new MobileTaxonomyExportError(
      issue(
        "GENERATED_AT_REQUIRED",
        "Provide --generated-at or SOURCE_DATE_EPOCH when the source commit timestamp is unavailable."
      )
    )
  }
  return {
    sourceCommit: resolvedSourceCommit,
    generatedAt: normalizeGeneratedAt(commitTimestamp),
  }
}

function nodeOrder(category) {
  return category.sort ?? category.order
}

function labelsAreValid(category) {
  return (
    isRecord(category.labels) &&
    typeof category.labels.en === "string" &&
    category.labels.en.trim() !== "" &&
    typeof category.labels.ar === "string" &&
    category.labels.ar.trim() !== ""
  )
}

function expectedNodeType(category, childCount) {
  if (category.parentKey === null) return "root"
  return childCount > 0 ? "group" : "leaf"
}

function issueCount(issues, code, message) {
  issues.push(issue(code, message))
}

function categoryKeyIsValid(category) {
  return (
    isRecord(category) &&
    typeof category.key === "string" &&
    category.key.trim() !== ""
  )
}

function validateExpectedDomainTotals(domain, categories, rootNodes, issues) {
  const expected = EXPECTED_DOMAINS[domain]
  const groupCount = categories.filter(
    (category) => category.nodeType === "group"
  ).length
  const selectableLeafCount = categories.filter(
    (category) => category.selectable === true && category.isLeaf === true
  ).length
  const maximumDepth = Math.max(...categories.map((category) => category.depth))
  const actualRootKeys = rootNodes
    .map((category) => ({ key: category.key, order: nodeOrder(category) }))
    .sort(compareNodes)
    .map((category) => category.key)

  if (categories.length !== expected.nodeCount) {
    issueCount(
      issues,
      `${domain.toUpperCase()}_NODE_COUNT_MISMATCH`,
      `${domain} requires ${expected.nodeCount} nodes; received ${categories.length}.`
    )
  }
  if (rootNodes.length !== expected.rootCount) {
    issueCount(
      issues,
      `${domain.toUpperCase()}_ROOT_COUNT_MISMATCH`,
      `${domain} requires ${expected.rootCount} roots; received ${rootNodes.length}.`
    )
  }
  if (groupCount !== expected.groupCount) {
    issueCount(
      issues,
      `${domain.toUpperCase()}_GROUP_COUNT_MISMATCH`,
      `${domain} requires ${expected.groupCount} groups; received ${groupCount}.`
    )
  }
  if (selectableLeafCount !== expected.selectableLeafCount) {
    issueCount(
      issues,
      `${domain.toUpperCase()}_LEAF_COUNT_MISMATCH`,
      `${domain} requires ${expected.selectableLeafCount} selectable leaves; received ${selectableLeafCount}.`
    )
  }
  if (maximumDepth !== expected.maximumDepth) {
    issueCount(
      issues,
      `${domain.toUpperCase()}_MAXIMUM_DEPTH_MISMATCH`,
      `${domain} requires maximum depth ${expected.maximumDepth}; received ${maximumDepth}.`
    )
  }
  if (!hasSameValues(actualRootKeys, expected.rootKeys)) {
    issueCount(
      issues,
      `${domain.toUpperCase()}_ROOT_LIST_MISMATCH`,
      `${domain} roots must equal ${expected.rootKeys.join(", ")}.`
    )
  }
  if (domain === "shop") {
    if (actualRootKeys.includes("beauty-care")) {
      issueCount(
        issues,
        "BEAUTY_CARE_ROOT_FORBIDDEN",
        "beauty-care is superseded and must not appear in the Shop root contract."
      )
    }
    if (!actualRootKeys.includes("sports-outdoors")) {
      issueCount(
        issues,
        "SPORTS_OUTDOORS_ROOT_REQUIRED",
        "sports-outdoors is required in the Shop root contract."
      )
    }
  }
}

export function validateCanonicalDomain(domain, source) {
  const issues = []
  if (!isRecord(source) || !Array.isArray(source.categories)) {
    return [
      issue(
        `${domain.toUpperCase()}_CATEGORIES_INVALID`,
        `${domain} taxonomy must contain a categories array.`
      ),
    ]
  }

  const categories = source.categories
  const byKey = new Map()
  for (const category of categories) {
    if (!categoryKeyIsValid(category)) {
      issueCount(
        issues,
        "CATEGORY_KEY_INVALID",
        `${domain} taxonomy contains a category without a stable key.`
      )
      continue
    }
    if (byKey.has(category.key)) {
      issueCount(
        issues,
        "DUPLICATE_CATEGORY_KEY",
        `${domain} taxonomy repeats category key ${category.key}.`
      )
      continue
    }
    byKey.set(category.key, category)
  }

  const childrenByParent = new Map([...byKey.keys()].map((key) => [key, []]))
  const rootNodes = []
  for (const category of byKey.values()) {
    if (hasOwn(category, "domain") && category.domain !== domain) {
      issueCount(
        issues,
        "CATEGORY_DOMAIN_MISMATCH",
        `${category.key} declares domain ${category.domain}; expected ${domain}.`
      )
    }
    if (!Number.isInteger(nodeOrder(category))) {
      issueCount(
        issues,
        "CATEGORY_ORDER_INVALID",
        `${category.key} must provide an integer sort/order value.`
      )
    }
    if (!labelsAreValid(category)) {
      issueCount(
        issues,
        "CATEGORY_LABELS_INVALID",
        `${category.key} must provide non-empty English and Arabic labels.`
      )
    }
    for (const forbiddenKey of FORBIDDEN_CATEGORY_KEYS) {
      if (hasOwn(category, forbiddenKey)) {
        issueCount(
          issues,
          "CATEGORY_SCHEMA_MIXED",
          `${category.key} must not mix ${forbiddenKey} into a category node.`
        )
      }
    }

    if (category.parentKey === null) {
      rootNodes.push(category)
      if (category.depth !== 0) {
        issueCount(
          issues,
          "CATEGORY_DEPTH_INVALID",
          `${category.key} is a root and must have depth 0.`
        )
      }
      continue
    }
    if (typeof category.parentKey !== "string" || category.parentKey === "") {
      issueCount(
        issues,
        "CATEGORY_PARENT_INVALID",
        `${category.key} must have null or a stable parent key.`
      )
      continue
    }
    const parent = byKey.get(category.parentKey)
    if (!parent) {
      issueCount(
        issues,
        "MISSING_PARENT",
        `${category.key} refers to missing parent ${category.parentKey}.`
      )
      continue
    }
    if (hasOwn(parent, "domain") && parent.domain !== domain) {
      issueCount(
        issues,
        "INVALID_PARENT_DOMAIN",
        `${category.key} refers to a parent outside the ${domain} domain.`
      )
    }
    childrenByParent.get(parent.key).push(category.key)
    if (category.depth !== parent.depth + 1) {
      issueCount(
        issues,
        "CATEGORY_DEPTH_INVALID",
        `${category.key} must have depth ${parent.depth + 1}.`
      )
    }
  }

  const cycleState = new Map()
  const visit = (category) => {
    const state = cycleState.get(category.key)
    if (state === "visiting") {
      issueCount(
        issues,
        "CATEGORY_CYCLE",
        `${domain} taxonomy contains a cycle at ${category.key}.`
      )
      return
    }
    if (state === "visited") return
    cycleState.set(category.key, "visiting")
    if (typeof category.parentKey === "string") {
      const parent = byKey.get(category.parentKey)
      if (parent) visit(parent)
    }
    cycleState.set(category.key, "visited")
  }
  for (const category of byKey.values()) visit(category)

  for (const category of byKey.values()) {
    const childCount = childrenByParent.get(category.key).length
    const nodeType = expectedNodeType(category, childCount)
    if (category.nodeType !== nodeType) {
      issueCount(
        issues,
        "CATEGORY_NODE_TYPE_INVALID",
        `${category.key} must use nodeType ${nodeType}.`
      )
    }
    const shouldBeSelectable = nodeType === "leaf"
    if (category.selectable !== shouldBeSelectable) {
      issueCount(
        issues,
        "CATEGORY_SELECTABLE_INVALID",
        `${category.key} selectable state must be ${shouldBeSelectable}.`
      )
    }
    if (category.isLeaf !== shouldBeSelectable) {
      issueCount(
        issues,
        "CATEGORY_LEAF_STATE_INVALID",
        `${category.key} isLeaf state must be ${shouldBeSelectable}.`
      )
    }
  }

  validateExpectedDomainTotals(domain, categories, rootNodes, issues)

  if (
    domain === "shop" &&
    !hasSameValues(source.roots, EXPECTED_DOMAINS.shop.rootKeys)
  ) {
    issueCount(
      issues,
      "SHOP_SOURCE_ROOT_LIST_MISMATCH",
      "Shop source roots must match the current Shop root contract."
    )
  }

  return issues
}

function validateServiceSkills(source) {
  const issues = []
  if (!Array.isArray(source.skills)) {
    return [
      issue(
        "SERVICE_SKILLS_INVALID",
        "Services taxonomy must contain a skills array."
      ),
    ]
  }
  const categoryKeys = new Set(
    source.categories.map((category) => category.key)
  )
  const skillIds = new Set()
  for (const skill of source.skills) {
    if (!isRecord(skill) || typeof skill.id !== "string" || skill.id === "") {
      issueCount(
        issues,
        "SERVICE_SKILL_ID_INVALID",
        "Every Service skill must have a stable ID."
      )
      continue
    }
    if (skillIds.has(skill.id)) {
      issueCount(
        issues,
        "DUPLICATE_SERVICE_SKILL_ID",
        `Services taxonomy repeats skill ID ${skill.id}.`
      )
    }
    skillIds.add(skill.id)
    if (!Array.isArray(skill.categoryKeys)) {
      issueCount(
        issues,
        "SERVICE_SKILL_CATEGORY_KEYS_INVALID",
        `${skill.id} must provide a categoryKeys array.`
      )
      continue
    }
    for (const categoryKey of skill.categoryKeys) {
      if (!categoryKeys.has(categoryKey)) {
        issueCount(
          issues,
          "SERVICE_SKILL_CATEGORY_UNKNOWN",
          `${skill.id} refers to unknown category ${categoryKey}.`
        )
      }
    }
  }
  if (source.skills.length !== 700) {
    issueCount(
      issues,
      "SERVICE_SKILL_COUNT_MISMATCH",
      `Services requires 700 skills; received ${source.skills.length}.`
    )
  }
  return issues
}

export function assertCanonicalSourcesValid(sources) {
  const issues = [
    ...validateCanonicalDomain("shop", sources.shopTaxonomy.data),
    ...validateCanonicalDomain("services", sources.serviceTaxonomy.data),
    ...validateServiceSkills(sources.serviceTaxonomy.data),
  ]
  if (
    !isRecord(sources.serviceGigSchema.data) ||
    !isRecord(sources.serviceGigSchema.data.release)
  ) {
    issues.push(
      issue(
        "SERVICE_GIG_SCHEMA_INVALID",
        "Service gig schema must provide release provenance."
      )
    )
  }
  if (
    !isRecord(sources.serviceBriefSchema.data) ||
    !isRecord(sources.serviceBriefSchema.data.release)
  ) {
    issues.push(
      issue(
        "SERVICE_BRIEF_SCHEMA_INVALID",
        "Service brief schema must provide release provenance."
      )
    )
  }
  if (issues.length > 0) throw new MobileTaxonomyExportError(issues)
}

function buildBreadcrumb(category, categoryByKey) {
  const breadcrumb = []
  const seen = new Set()
  let current = category
  while (current) {
    if (seen.has(current.key)) {
      throw new MobileTaxonomyExportError(
        issue(
          "CATEGORY_CYCLE",
          `Cannot build breadcrumb through cycle at ${current.key}.`
        )
      )
    }
    seen.add(current.key)
    breadcrumb.unshift(current.key)
    current =
      current.parentKey === null
        ? undefined
        : categoryByKey.get(current.parentKey)
  }
  return breadcrumb
}

function buildDomainFixture(domain, source) {
  const categories = source.categories
  const categoryByKey = new Map(
    categories.map((category) => [category.key, category])
  )
  const childrenByParent = new Map(
    categories.map((category) => [category.key, []])
  )
  for (const category of categories) {
    if (category.parentKey !== null)
      childrenByParent.get(category.parentKey).push(category)
  }
  for (const children of childrenByParent.values())
    children.sort((left, right) => {
      const leftNode = { key: left.key, order: nodeOrder(left) }
      const rightNode = { key: right.key, order: nodeOrder(right) }
      return compareNodes(leftNode, rightNode)
    })

  const nodes = categories
    .map((category) => {
      const children = childrenByParent.get(category.key)
      return {
        key: category.key,
        domain,
        parentKey: category.parentKey,
        depth: category.depth,
        nodeType: category.nodeType,
        selectable: category.selectable,
        isLeaf: category.isLeaf,
        order: nodeOrder(category),
        labels: {
          en: category.labels.en,
          ar: category.labels.ar,
        },
        childCount: children.length,
        childKeys: children.map((child) => child.key),
        breadcrumbKeys: buildBreadcrumb(category, categoryByKey),
      }
    })
    .sort(compareNodes)
  const roots = nodes
    .filter((node) => node.parentKey === null)
    .map((node) => node.key)
  return { roots, nodes }
}

function normalizeSkill(skill) {
  return {
    id: skill.id,
    slug: skill.slug,
    labels: {
      en: skill.labels.en,
      ar: skill.labels.ar,
    },
    aliases: {
      en: [...(skill.aliases?.en ?? [])].sort((left, right) =>
        left.localeCompare(right, "en")
      ),
      ar: [...(skill.aliases?.ar ?? [])].sort((left, right) =>
        left.localeCompare(right, "ar")
      ),
    },
    type: skill.type,
    weight: skill.weight,
    isActive: skill.isActive,
    categoryKeys: [...skill.categoryKeys].sort((left, right) =>
      left.localeCompare(right, "en")
    ),
    related: [...(skill.related ?? [])].sort((left, right) =>
      left.localeCompare(right, "en")
    ),
    status: skill.status,
  }
}

function verificationFor(domainFixture) {
  const nodes = domainFixture.nodes
  return {
    nodeCount: nodes.length,
    rootCount: domainFixture.roots.length,
    groupCount: nodes.filter((node) => node.nodeType === "group").length,
    selectableLeafCount: nodes.filter(
      (node) => node.selectable === true && node.isLeaf === true
    ).length,
    maximumDepth: Math.max(...nodes.map((node) => node.depth)),
    rootKeys: [...domainFixture.roots],
  }
}

function validateFixtureDomain(domain, domainFixture, verification) {
  const issues = []
  if (
    !isRecord(domainFixture) ||
    !Array.isArray(domainFixture.roots) ||
    !Array.isArray(domainFixture.nodes)
  ) {
    return [
      issue(
        `${domain.toUpperCase()}_FIXTURE_INVALID`,
        `${domain} fixture must expose roots and nodes arrays.`
      ),
    ]
  }
  const nodes = domainFixture.nodes
  const nodeByKey = new Map()
  for (const node of nodes) {
    if (!isRecord(node) || typeof node.key !== "string" || node.key === "") {
      issueCount(
        issues,
        "FIXTURE_NODE_KEY_INVALID",
        `${domain} fixture contains a node without a key.`
      )
      continue
    }
    if (nodeByKey.has(node.key)) {
      issueCount(
        issues,
        "FIXTURE_DUPLICATE_KEY",
        `${domain} fixture repeats node key ${node.key}.`
      )
      continue
    }
    nodeByKey.set(node.key, node)
  }

  const parentChildCounts = new Map(
    [...nodeByKey.keys()].map((key) => [key, 0])
  )
  const parentChildKeys = new Map([...nodeByKey.keys()].map((key) => [key, []]))
  for (const node of nodeByKey.values()) {
    if (node.domain !== domain) {
      issueCount(
        issues,
        "FIXTURE_NODE_DOMAIN_INVALID",
        `${node.key} must use domain ${domain}.`
      )
    }
    if (
      !isRecord(node.labels) ||
      typeof node.labels.en !== "string" ||
      node.labels.en.trim() === "" ||
      typeof node.labels.ar !== "string" ||
      node.labels.ar.trim() === ""
    ) {
      issueCount(
        issues,
        "FIXTURE_LABELS_INVALID",
        `${node.key} must retain English and Arabic labels.`
      )
    }
    if (!Number.isInteger(node.order)) {
      issueCount(
        issues,
        "FIXTURE_ORDER_INVALID",
        `${node.key} must retain an integer order.`
      )
    }
    for (const forbiddenKey of FORBIDDEN_CATEGORY_KEYS) {
      if (hasOwn(node, forbiddenKey)) {
        issueCount(
          issues,
          "FIXTURE_CATEGORY_SCHEMA_MIXED",
          `${node.key} must not contain ${forbiddenKey}.`
        )
      }
    }
    if (node.parentKey === null) {
      if (node.depth !== 0) {
        issueCount(
          issues,
          "FIXTURE_DEPTH_INVALID",
          `${node.key} root must have depth 0.`
        )
      }
      continue
    }
    const parent = nodeByKey.get(node.parentKey)
    if (!parent) {
      issueCount(
        issues,
        "FIXTURE_MISSING_PARENT",
        `${node.key} refers to missing parent ${node.parentKey}.`
      )
      continue
    }
    if (parent.domain !== domain) {
      issueCount(
        issues,
        "FIXTURE_INVALID_PARENT_DOMAIN",
        `${node.key} parent must remain in domain ${domain}.`
      )
    }
    parentChildCounts.set(
      node.parentKey,
      parentChildCounts.get(node.parentKey) + 1
    )
    parentChildKeys.get(node.parentKey).push(node.key)
    if (node.depth !== parent.depth + 1) {
      issueCount(
        issues,
        "FIXTURE_DEPTH_INVALID",
        `${node.key} depth must follow its parent.`
      )
    }
  }

  const visitState = new Map()
  const visit = (node) => {
    const state = visitState.get(node.key)
    if (state === "visiting") {
      issueCount(
        issues,
        "FIXTURE_CYCLE",
        `${domain} fixture contains a cycle at ${node.key}.`
      )
      return
    }
    if (state === "visited") return
    visitState.set(node.key, "visiting")
    if (node.parentKey !== null) {
      const parent = nodeByKey.get(node.parentKey)
      if (parent) visit(parent)
    }
    visitState.set(node.key, "visited")
  }
  for (const node of nodeByKey.values()) visit(node)

  for (const node of nodeByKey.values()) {
    const expectedChildKeys = parentChildKeys
      .get(node.key)
      .map((key) => nodeByKey.get(key))
      .sort(compareNodes)
      .map((child) => child.key)
    if (
      !Array.isArray(node.childKeys) ||
      new Set(node.childKeys).size !== node.childKeys.length
    ) {
      issueCount(
        issues,
        "FIXTURE_DUPLICATE_CHILD",
        `${node.key} must not repeat child keys.`
      )
    }
    if (!hasSameValues(node.childKeys, expectedChildKeys)) {
      issueCount(
        issues,
        "FIXTURE_CHILD_KEYS_INVALID",
        `${node.key} childKeys do not match children.`
      )
    }
    if (node.childCount !== expectedChildKeys.length) {
      issueCount(
        issues,
        "FIXTURE_CHILD_COUNT_INVALID",
        `${node.key} childCount does not match childKeys.`
      )
    }
    const expectedType =
      node.parentKey === null
        ? "root"
        : expectedChildKeys.length > 0
          ? "group"
          : "leaf"
    if (node.nodeType !== expectedType) {
      issueCount(
        issues,
        "FIXTURE_NODE_TYPE_INVALID",
        `${node.key} nodeType must be ${expectedType}.`
      )
    }
    const expectedSelectable = expectedType === "leaf"
    if (
      node.selectable !== expectedSelectable ||
      node.isLeaf !== expectedSelectable
    ) {
      issueCount(
        issues,
        "FIXTURE_SELECTION_STATE_INVALID",
        `${node.key} selectable and isLeaf must be ${expectedSelectable}.`
      )
    }
    const breadcrumb = []
    const seen = new Set()
    let current = node
    while (current) {
      if (seen.has(current.key)) break
      seen.add(current.key)
      breadcrumb.unshift(current.key)
      current =
        current.parentKey === null
          ? undefined
          : nodeByKey.get(current.parentKey)
    }
    if (!hasSameValues(node.breadcrumbKeys, breadcrumb)) {
      issueCount(
        issues,
        "FIXTURE_BREADCRUMB_INVALID",
        `${node.key} breadcrumbKeys are invalid.`
      )
    }
  }

  const actualRootKeys = nodes
    .filter((node) => node.parentKey === null)
    .sort(compareNodes)
    .map((node) => node.key)
  if (!hasSameValues(domainFixture.roots, actualRootKeys)) {
    issueCount(
      issues,
      "FIXTURE_ROOT_LIST_INVALID",
      `${domain} roots do not match root nodes.`
    )
  }
  const expected = EXPECTED_DOMAINS[domain]
  const counts = verificationFor(domainFixture)
  for (const [field, expectedValue] of Object.entries(expected)) {
    const verificationField = field === "rootKeys" ? "rootKeys" : field
    const actualValue = counts[verificationField]
    if (
      (Array.isArray(expectedValue) &&
        !hasSameValues(actualValue, expectedValue)) ||
      (!Array.isArray(expectedValue) && actualValue !== expectedValue)
    ) {
      issueCount(
        issues,
        `${domain.toUpperCase()}_FIXTURE_CONTRACT_MISMATCH`,
        `${domain} fixture does not satisfy its required ${field}.`
      )
    }
  }
  if (
    !isRecord(verification) ||
    JSON.stringify(verification) !== JSON.stringify(counts)
  ) {
    issueCount(
      issues,
      `${domain.toUpperCase()}_VERIFICATION_MISMATCH`,
      `${domain} verification does not match category nodes.`
    )
  }
  if (domain === "shop") {
    if (actualRootKeys.includes("beauty-care")) {
      issueCount(
        issues,
        "BEAUTY_CARE_ROOT_FORBIDDEN",
        "Fixture must reject beauty-care."
      )
    }
    if (!actualRootKeys.includes("sports-outdoors")) {
      issueCount(
        issues,
        "SPORTS_OUTDOORS_ROOT_REQUIRED",
        "Fixture must include sports-outdoors."
      )
    }
  }
  return issues
}

export function validateMobileTaxonomyFixture(fixture) {
  const issues = []
  if (!isRecord(fixture)) {
    return [issue("FIXTURE_INVALID", "Fixture must be a JSON object.")]
  }
  const requiredFields = [
    "schemaVersion",
    "contractVersion",
    "status",
    "candidateOnly",
    "sourceCommit",
    "generatedAt",
    "exporterVersion",
    "sources",
    "shop",
    "services",
    "verification",
  ]
  for (const field of requiredFields) {
    if (!hasOwn(fixture, field)) {
      issueCount(
        issues,
        "FIXTURE_REQUIRED_FIELD_MISSING",
        `Fixture is missing ${field}.`
      )
    }
  }
  if (fixture.schemaVersion !== MOBILE_TAXONOMY_SCHEMA_VERSION) {
    issueCount(
      issues,
      "FIXTURE_SCHEMA_VERSION_INVALID",
      "Fixture schemaVersion is invalid."
    )
  }
  if (fixture.contractVersion !== MOBILE_TAXONOMY_CONTRACT_VERSION) {
    issueCount(
      issues,
      "FIXTURE_CONTRACT_VERSION_INVALID",
      "Fixture contractVersion is invalid."
    )
  }
  if (fixture.status !== "candidate" || fixture.candidateOnly !== true) {
    issueCount(
      issues,
      "FIXTURE_CANDIDATE_BOUNDARY_INVALID",
      "Fixture must remain candidate-only."
    )
  }
  if (!SOURCE_COMMIT_PATTERN.test(fixture.sourceCommit ?? "")) {
    issueCount(
      issues,
      "FIXTURE_SOURCE_COMMIT_INVALID",
      "Fixture sourceCommit must be a SHA."
    )
  }
  try {
    normalizeGeneratedAt(fixture.generatedAt)
  } catch (error) {
    issues.push(...error.issues)
  }
  if (
    !Array.isArray(fixture.sources) ||
    fixture.sources.length !== SOURCE_DEFINITIONS.length
  ) {
    issueCount(
      issues,
      "FIXTURE_SOURCES_INVALID",
      "Fixture must provide all source provenance records."
    )
  } else {
    for (const sourceRecord of fixture.sources) {
      if (
        !isRecord(sourceRecord) ||
        typeof sourceRecord.path !== "string" ||
        !SHA256_PATTERN.test(sourceRecord.sha256 ?? "")
      ) {
        issueCount(
          issues,
          "FIXTURE_SOURCE_RECORD_INVALID",
          "Fixture source records must include path and SHA-256."
        )
      }
    }
  }
  issues.push(
    ...validateFixtureDomain("shop", fixture.shop, fixture.verification?.shop)
  )
  issues.push(
    ...validateFixtureDomain(
      "services",
      fixture.services,
      fixture.verification?.services
    )
  )

  if (hasOwn(fixture, "analysis")) {
    if (
      !isRecord(fixture.analysis) ||
      !Array.isArray(fixture.analysis.serviceSkills)
    ) {
      issueCount(
        issues,
        "FIXTURE_SKILLS_ANALYSIS_INVALID",
        "Skills must be isolated in analysis.serviceSkills."
      )
    }
  }
  return issues
}

export function assertMobileTaxonomyFixtureValid(fixture) {
  const issues = validateMobileTaxonomyFixture(fixture)
  if (issues.length > 0) throw new MobileTaxonomyExportError(issues)
}

export function serializeMobileTaxonomyFixture(fixture) {
  assertMobileTaxonomyFixtureValid(fixture)
  return `${JSON.stringify(fixture, null, 2)}\n`
}

/** @param {MobileTaxonomyExportOptions} [options] */
export function buildMobileTaxonomyFixture({
  sourceRoot,
  sourceCommit,
  generatedAt,
  expectedSourceHashes,
  includeSkills = false,
} = {}) {
  const sources = readMobileTaxonomySources(sourceRoot)
  const sourceRecords = SOURCE_DEFINITIONS.map(
    (definition) => sources[definition.key].sourceRecord
  )
  verifyExpectedSourceHashes(sourceRecords, expectedSourceHashes)
  const provenance = resolveProvenance({
    sourceRoot,
    sourceCommit,
    generatedAt,
  })
  verifySourcesMatchSourceCommit(
    sourceRoot,
    provenance.sourceCommit,
    sourceRecords
  )
  assertCanonicalSourcesValid(sources)
  const shop = buildDomainFixture("shop", sources.shopTaxonomy.data)
  const services = buildDomainFixture("services", sources.serviceTaxonomy.data)
  const fixture = {
    schemaVersion: MOBILE_TAXONOMY_SCHEMA_VERSION,
    contractVersion: MOBILE_TAXONOMY_CONTRACT_VERSION,
    status: "candidate",
    candidateOnly: true,
    sourceCommit: provenance.sourceCommit,
    generatedAt: provenance.generatedAt,
    exporterVersion: EXPORTER_VERSION,
    sources: sourceRecords,
    shop,
    services,
    ...(includeSkills
      ? {
          analysis: {
            serviceSkills: sources.serviceTaxonomy.data.skills
              .map(normalizeSkill)
              .sort((left, right) => left.id.localeCompare(right.id, "en")),
          },
        }
      : {}),
    verification: {
      shop: verificationFor(shop),
      services: verificationFor(services),
    },
  }
  assertMobileTaxonomyFixtureValid(fixture)
  return fixture
}

/** @param {MobileTaxonomyExportOptions} [options] */
export function buildDeterministicMobileTaxonomyFixture(options = {}) {
  const fixture = buildMobileTaxonomyFixture(options)
  const serialized = serializeMobileTaxonomyFixture(fixture)
  const rerunSerialized = serializeMobileTaxonomyFixture(
    buildMobileTaxonomyFixture(options)
  )
  if (serialized !== rerunSerialized) {
    throw new MobileTaxonomyExportError(
      issue(
        "NON_DETERMINISTIC_OUTPUT",
        "Two exports with identical inputs produced different JSON output."
      )
    )
  }
  return { fixture, serialized }
}

export const VNX1_D_MOBILE_EXPORTER_VERSION = "1.0.0"

const VNX1_D_MOBILE_RELEASE = Object.freeze({
  id: "service-taxonomy-vnext-mobile-development-candidate-2026-08-10",
  domain: "services",
  version: "0.1.0-candidate.1",
  status: "candidate",
  generatedAt: "2026-08-10",
  timezone: "Asia/Riyadh",
  contractStatus: "development-candidate",
  effectiveSelectable: false,
  ownerApproved: false,
  runtimeActive: false,
  publishReady: false,
})

const VNX1_D_MOBILE_AUTHORITY_IDENTITIES = Object.freeze({
  taxonomyComponent: Object.freeze({
    id: "service-taxonomy-vnext-composition-candidate-2026-08-10",
    version: "0.2.0-candidate.1",
    artifactPath:
      "data/taxonomy/services/releases/service-taxonomy-vnext-composition-candidate-2026-08-10.json",
  }),
  gigSchemaCandidate: Object.freeze({
    id: "service-gig-schema-vnext-candidate-2026-08-10",
    version: "0.2.0-candidate.1",
    artifactPath:
      "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
  }),
  briefSchemaCandidate: Object.freeze({
    id: "service-brief-schema-vnext-candidate-2026-08-10",
    version: "0.2.0-candidate.1",
    artifactPath:
      "data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json",
  }),
  availabilityCandidate: Object.freeze({
    id: "service-launch-availability-vnext-candidate-2026-08-10",
    version: "0.2.0-candidate.1",
    artifactPath:
      "data/taxonomy/services/releases/service-launch-availability-vnext-candidate-2026-08-10.json",
  }),
  facetAuthority: Object.freeze({
    id: "service-public-facets-vnext-candidate-2026-08-10",
    version: "0.1.0-candidate.1",
    artifactPath:
      "data/taxonomy/services/curation/service-public-facets-vnext-candidate-2026-08-10.json",
  }),
})

function assertVnx1DExactKeys(value, expectedKeys, context) {
  if (!isRecord(value)) {
    throw new MobileTaxonomyExportError(
      issue("VNX1_D_PUBLIC_DTO_SHAPE", `${context} must be an object.`)
    )
  }
  const actualKeys = Object.keys(value)
  if (
    actualKeys.length !== expectedKeys.length ||
    actualKeys.some((key, index) => key !== expectedKeys[index])
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `${context} must contain only exact public keys: ${expectedKeys.join(", ")}.`
      )
    )
  }
}

function projectVnx1DLocalizedCandidate(value, context) {
  assertVnx1DExactKeys(value, ["en", "ar", "nativeReviewRequired"], context)
  if (
    typeof value.en !== "string" ||
    !value.en.trim() ||
    typeof value.ar !== "string" ||
    !value.ar.trim() ||
    typeof value.nativeReviewRequired !== "boolean"
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `${context} has invalid localized values.`
      )
    )
  }
  return {
    en: value.en,
    ar: value.ar,
    nativeReviewRequired: value.nativeReviewRequired,
  }
}

function projectVnx1DFacetDefinition(value, index) {
  const context = `facetDefinitions[${index}]`
  assertVnx1DExactKeys(
    value,
    [
      "id",
      "publicKey",
      "labels",
      "dataType",
      "allowedValues",
      "numericRule",
      "applicableLeafKeys",
      "sourceAuthority",
      "candidateFilterEligible",
      "filterable",
      "sortable",
      "runtimeFilterable",
      "runtimeSortable",
      "cardinality",
      "maxSelections",
      "publicDtoProjection",
      "nativeReviewRequired",
      "ownerApproved",
      "provenance",
    ],
    context
  )
  if (!Array.isArray(value.allowedValues)) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `${context}.allowedValues must be an array.`
      )
    )
  }
  const allowedValues = value.allowedValues.map((candidate, valueIndex) => {
    const valueContext = `${context}.allowedValues[${valueIndex}]`
    const valueKeys = Object.keys(candidate ?? {})
    const expectedKeys = hasOwn(candidate ?? {}, "labels")
      ? ["id", "labels"]
      : ["id"]
    assertVnx1DExactKeys(candidate, expectedKeys, valueContext)
    if (
      typeof candidate.id !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(candidate.id)
    ) {
      throw new MobileTaxonomyExportError(
        issue(
          "VNX1_D_PUBLIC_DTO_SHAPE",
          `${valueContext}.id must be non-blank.`
        )
      )
    }
    return valueKeys.length === 2
      ? {
          id: candidate.id,
          labels: projectVnx1DLocalizedCandidate(
            candidate.labels,
            `${valueContext}.labels`
          ),
        }
      : { id: candidate.id }
  })
  const numericRule =
    value.numericRule === null
      ? null
      : (() => {
          assertVnx1DExactKeys(
            value.numericRule,
            ["min", "max", "integerOnly"],
            `${context}.numericRule`
          )
          if (
            !Number.isInteger(value.numericRule.min) ||
            !Number.isInteger(value.numericRule.max) ||
            value.numericRule.integerOnly !== true
          ) {
            throw new MobileTaxonomyExportError(
              issue(
                "VNX1_D_PUBLIC_DTO_SHAPE",
                `${context}.numericRule must be an integer-only bound.`
              )
            )
          }
          return {
            min: value.numericRule.min,
            max: value.numericRule.max,
            integerOnly: true,
          }
        })()
  assertVnx1DExactKeys(
    value.sourceAuthority,
    ["kind", "id", "fieldOrRegistry"],
    `${context}.sourceAuthority`
  )
  if (
    typeof value.id !== "string" ||
    !value.id.trim() ||
    typeof value.publicKey !== "string" ||
    !value.publicKey.trim() ||
    !["ENUM", "MULTI_ENUM", "BOOLEAN", "BOUNDED_INTEGER"].includes(
      value.dataType
    ) ||
    !["SINGLE", "MULTI"].includes(value.cardinality) ||
    !["STABLE_ID_ONLY", "BOOLEAN_ONLY", "BOUNDED_INTEGER_ONLY"].includes(
      value.publicDtoProjection
    ) ||
    !Number.isInteger(value.maxSelections) ||
    value.maxSelections < 1 ||
    value.candidateFilterEligible !== true ||
    value.filterable !== false ||
    value.sortable !== false ||
    value.runtimeFilterable !== false ||
    value.runtimeSortable !== false ||
    typeof value.nativeReviewRequired !== "boolean" ||
    value.ownerApproved !== false
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_POSTURE",
        `${context} must remain an inert candidate-only facet definition.`
      )
    )
  }
  if (
    typeof value.sourceAuthority.kind !== "string" ||
    typeof value.sourceAuthority.id !== "string" ||
    !value.sourceAuthority.id.trim() ||
    typeof value.sourceAuthority.fieldOrRegistry !== "string" ||
    !value.sourceAuthority.fieldOrRegistry.trim()
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `${context}.sourceAuthority has invalid values.`
      )
    )
  }
  for (const [key, candidate] of [
    ["applicableLeafKeys", value.applicableLeafKeys],
    ["provenance", value.provenance],
  ]) {
    if (
      !Array.isArray(candidate) ||
      candidate.some((item) => typeof item !== "string")
    ) {
      throw new MobileTaxonomyExportError(
        issue(
          "VNX1_D_PUBLIC_DTO_SHAPE",
          `${context}.${key} must be a string array.`
        )
      )
    }
  }
  return {
    id: value.id,
    publicKey: value.publicKey,
    labels: projectVnx1DLocalizedCandidate(value.labels, `${context}.labels`),
    dataType: value.dataType,
    allowedValues,
    numericRule,
    applicableLeafKeys: [...value.applicableLeafKeys],
    sourceAuthority: {
      kind: value.sourceAuthority.kind,
      id: value.sourceAuthority.id,
      fieldOrRegistry: value.sourceAuthority.fieldOrRegistry,
    },
    candidateFilterEligible: value.candidateFilterEligible,
    filterable: value.filterable,
    sortable: value.sortable,
    runtimeFilterable: value.runtimeFilterable,
    runtimeSortable: value.runtimeSortable,
    cardinality: value.cardinality,
    maxSelections: value.maxSelections,
    publicDtoProjection: value.publicDtoProjection,
    nativeReviewRequired: value.nativeReviewRequired,
    ownerApproved: value.ownerApproved,
    provenance: [...value.provenance],
  }
}

function projectVnx1DPackageContract(value, context) {
  if (!isRecord(value) || typeof value.kind !== "string") {
    throw new MobileTaxonomyExportError(
      issue("VNX1_D_PUBLIC_DTO_SHAPE", `${context} must be a package contract.`)
    )
  }
  if (value.kind === "FIXED") {
    assertVnx1DExactKeys(value, ["kind", "tierCount"], context)
    return { kind: value.kind, tierCount: value.tierCount }
  }
  if (value.kind === "FIXED_UNIT") {
    assertVnx1DExactKeys(
      value,
      ["kind", "tierCount", "unitKey", "minQuantity", "maxQuantity"],
      context
    )
    return {
      kind: value.kind,
      tierCount: value.tierCount,
      unitKey: value.unitKey,
      minQuantity: value.minQuantity,
      maxQuantity: value.maxQuantity,
    }
  }
  if (value.kind === "TIERED") {
    assertVnx1DExactKeys(
      value,
      [
        "kind",
        "minTiers",
        "maxTiers",
        "requiredTierKeys",
        "optionalTierKeys",
        "allowTierGaps",
      ],
      context
    )
    if (
      !Array.isArray(value.requiredTierKeys) ||
      !Array.isArray(value.optionalTierKeys)
    ) {
      throw new MobileTaxonomyExportError(
        issue("VNX1_D_PUBLIC_DTO_SHAPE", `${context} tier keys must be arrays.`)
      )
    }
    return {
      kind: value.kind,
      minTiers: value.minTiers,
      maxTiers: value.maxTiers,
      requiredTierKeys: [...value.requiredTierKeys],
      optionalTierKeys: [...value.optionalTierKeys],
      allowTierGaps: value.allowTierGaps,
    }
  }
  throw new MobileTaxonomyExportError(
    issue("VNX1_D_PUBLIC_DTO_SHAPE", `${context} has an unknown package kind.`)
  )
}

function projectVnx1DServiceType(value, context) {
  if (isRecord(value) && value.required === false) {
    assertVnx1DExactKeys(value, ["required"], context)
    return null
  }
  assertVnx1DExactKeys(
    value,
    ["required", "groupKey", "allowedValues"],
    context
  )
  if (!Array.isArray(value.allowedValues)) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `${context}.allowedValues must be an array.`
      )
    )
  }
  const stableIdPattern = /^[a-z][a-z0-9-]*$/
  if (
    value.required !== true ||
    typeof value.groupKey !== "string" ||
    !stableIdPattern.test(value.groupKey) ||
    value.allowedValues.length === 0 ||
    value.allowedValues.some(
      (item) => typeof item !== "string" || !stableIdPattern.test(item)
    ) ||
    new Set(value.allowedValues).size !== value.allowedValues.length
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `${context} must contain unique stable service-type IDs.`
      )
    )
  }
  return {
    groupKey: value.groupKey,
    allowedValueIds: [...value.allowedValues],
  }
}

function projectVnx1DLeafFacetBindings(
  facetAuthority,
  leafKey,
  publicFacetDefinitionsById
) {
  const ids = facetAuthority.leafFacetBindings[leafKey]
  const rawValues = facetAuthority.leafValueBindings[leafKey]
  if (
    !Array.isArray(ids) ||
    ids.some(
      (id) => typeof id !== "string" || !publicFacetDefinitionsById.has(id)
    ) ||
    new Set(ids).size !== ids.length ||
    !isRecord(rawValues)
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `Facet bindings for ${leafKey} must use exact public definition IDs.`
      )
    )
  }
  const valueKeys = Object.keys(rawValues)
  if (
    valueKeys.length !== ids.length ||
    valueKeys.some((key, index) => key !== ids[index])
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `Facet value bindings for ${leafKey} must match its exact facet IDs.`
      )
    )
  }
  const values = {}
  for (const id of ids) {
    const definition = publicFacetDefinitionsById.get(id)
    if (!definition.applicableLeafKeys.includes(leafKey)) {
      throw new MobileTaxonomyExportError(
        issue(
          "VNX1_D_PUBLIC_DTO_SHAPE",
          `Facet ${id} is not applicable to ${leafKey}.`
        )
      )
    }
    const binding = rawValues[id]
    if (
      !Array.isArray(binding) ||
      binding.some((item) => typeof item !== "string")
    ) {
      throw new MobileTaxonomyExportError(
        issue(
          "VNX1_D_PUBLIC_DTO_SHAPE",
          `Facet values for ${leafKey}/${id} must be a string array.`
        )
      )
    }
    const allowedValueIds = new Set(
      definition.allowedValues.map((candidate) => candidate.id)
    )
    if (
      new Set(binding).size !== binding.length ||
      (definition.dataType === "BOUNDED_INTEGER"
        ? binding.length !== 0
        : binding.some((item) => !allowedValueIds.has(item)))
    ) {
      throw new MobileTaxonomyExportError(
        issue(
          "VNX1_D_PUBLIC_DTO_SHAPE",
          `Facet values for ${leafKey}/${id} must be unique authority values.`
        )
      )
    }
    values[id] = [...binding]
  }
  return { ids: [...ids], values }
}

function projectVnx1DSupportedDeliveryModes(value, context) {
  const allowed = new Set(["REMOTE", "ON_SITE", "HYBRID"])
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || !allowed.has(item)) ||
    new Set(value).size !== value.length
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_PUBLIC_DTO_SHAPE",
        `${context} must contain unique public delivery-mode IDs.`
      )
    )
  }
  return [...value]
}

function assertVnx1DReleaseAndAuthorities(release, authorities) {
  const releaseKeys = Object.keys(VNX1_D_MOBILE_RELEASE)
  assertVnx1DExactKeys(release, releaseKeys, "release")
  if (releaseKeys.some((key) => release[key] !== VNX1_D_MOBILE_RELEASE[key])) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_RELEASE_POSTURE",
        "Mobile release must remain an inert development candidate."
      )
    )
  }
  const authorityKeys = Object.keys(VNX1_D_MOBILE_AUTHORITY_IDENTITIES)
  assertVnx1DExactKeys(authorities, authorityKeys, "authorities")
  for (const key of authorityKeys) {
    const pin = authorities[key]
    const expected = VNX1_D_MOBILE_AUTHORITY_IDENTITIES[key]
    assertVnx1DExactKeys(
      pin,
      ["id", "version", "artifactPath", "sha256"],
      `authorities.${key}`
    )
    if (
      pin.id !== expected.id ||
      pin.version !== expected.version ||
      pin.artifactPath !== expected.artifactPath ||
      typeof pin.sha256 !== "string" ||
      !SHA256_PATTERN.test(pin.sha256)
    ) {
      throw new MobileTaxonomyExportError(
        issue("VNX1_D_AUTHORITY_PIN", `Mobile authority pin drift at ${key}.`)
      )
    }
  }
}

/**
 * Builds the inert Services vNext development-candidate projection used by
 * later mobile fixture work. This is additive to the historical Shop/Services
 * fixture exporter above and deliberately has no CLI or runtime registration.
 */
export function buildVnx1DDevelopmentCandidateMobileExport(input) {
  assertVnx1DReleaseAndAuthorities(input.release, input.authorities)
  if (!Array.isArray(input.facetAuthority.definitions)) {
    throw new MobileTaxonomyExportError(
      issue("VNX1_D_PUBLIC_DTO_SHAPE", "Facet definitions must be an array.")
    )
  }
  const facetDefinitions = input.facetAuthority.definitions.map(
    projectVnx1DFacetDefinition
  )
  const publicFacetDefinitionsById = new Map(
    facetDefinitions.map((definition) => [definition.id, definition])
  )
  if (publicFacetDefinitionsById.size !== facetDefinitions.length) {
    throw new MobileTaxonomyExportError(
      issue("VNX1_D_PUBLIC_DTO_SHAPE", "Facet definition IDs must be unique.")
    )
  }
  const categories = input.structure.categories
  if (!Array.isArray(categories)) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_CATEGORY_GRAPH",
        "Services vNext categories must be an array."
      )
    )
  }
  const availabilityByLeaf = new Map(
    input.availability.entries.map((entry) => [entry.leafKey, entry])
  )
  const categoryKeys = categories.map((category) => category?.key)
  if (
    categoryKeys.some((key) => typeof key !== "string" || !key.trim()) ||
    new Set(categoryKeys).size !== categoryKeys.length
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_CATEGORY_GRAPH",
        "Services vNext category keys must be unique and non-blank."
      )
    )
  }
  const categoryByKey = new Map(
    categories.map((category) => [category.key, category])
  )

  const ancestryFor = (category) => {
    const ancestry = []
    const seen = new Set()
    let cursor = category
    while (cursor) {
      if (seen.has(cursor.key)) {
        throw new MobileTaxonomyExportError(
          issue(
            "VNX1_D_CATEGORY_CYCLE",
            `Services vNext category cycle at ${cursor.key}.`
          )
        )
      }
      seen.add(cursor.key)
      ancestry.unshift(cursor.key)
      if (cursor.parentKey === null) break
      if (typeof cursor.parentKey !== "string" || !cursor.parentKey.trim()) {
        throw new MobileTaxonomyExportError(
          issue(
            "VNX1_D_CATEGORY_GRAPH",
            `Services vNext category ${cursor.key} has an invalid parent key.`
          )
        )
      }
      const parent = categoryByKey.get(cursor.parentKey)
      if (!parent) {
        throw new MobileTaxonomyExportError(
          issue(
            "VNX1_D_CATEGORY_GRAPH",
            `Services vNext category ${cursor.key} references missing parent ${cursor.parentKey}.`
          )
        )
      }
      cursor = parent
    }
    if (category.depth !== ancestry.length - 1) {
      throw new MobileTaxonomyExportError(
        issue(
          "VNX1_D_CATEGORY_GRAPH",
          `Services vNext category ${category.key} has inconsistent depth.`
        )
      )
    }
    return ancestry
  }

  const nodes = categories.map((category) => {
    const availability = availabilityByLeaf.get(category.key)
    const gigSpec = input.gig.categorySpecs[category.key]
    const isLeaf = category.nodeType === "leaf" && category.selectable === true
    if (isLeaf && (!availability || !gigSpec)) {
      throw new MobileTaxonomyExportError(
        issue(
          "VNX1_D_LEAF_AUTHORITY_MISSING",
          `Missing availability or Gig authority for ${category.key}.`
        )
      )
    }
    if (
      isLeaf &&
      (![
        "ENABLED",
        "ENABLED_SELF_DECLARED",
        "COMING_SOON",
        "DISABLED",
        "PROHIBITED",
      ].includes(availability.candidateRecommendedState) ||
        typeof availability.candidateSelectable !== "boolean" ||
        typeof availability.safetyReviewRequired !== "boolean" ||
        typeof availability.credentialEvidenceReviewRequired !== "boolean" ||
        typeof availability.arabicEditorialReviewRequired !== "boolean" ||
        !Array.isArray(availability.dependencies?.b2bDeferredSourceIds) ||
        availability.dependencies.b2bDeferredSourceIds.some(
          (item) => typeof item !== "string"
        ) ||
        !["packages", "fixed", "fixed-unit"].includes(
          gigSpec.pricingModeDefault
        ))
    ) {
      throw new MobileTaxonomyExportError(
        issue(
          "VNX1_D_PUBLIC_DTO_SHAPE",
          `Leaf posture for ${category.key} must use exact public enums and booleans.`
        )
      )
    }
    const facetBindings = isLeaf
      ? projectVnx1DLeafFacetBindings(
          input.facetAuthority,
          category.key,
          publicFacetDefinitionsById
        )
      : { ids: [], values: {} }
    const serviceType = isLeaf
      ? projectVnx1DServiceType(
          gigSpec.serviceType,
          `categorySpecs.${category.key}.serviceType`
        )
      : null
    return {
      key: category.key,
      slug: category.slug,
      parentKey: category.parentKey,
      ancestryKeys: ancestryFor(category),
      depth: category.depth,
      nodeKind: category.nodeType,
      candidateStatus: category.status,
      labels: {
        en: category.labels.en,
        ar: category.labels.ar,
        nativeReviewRequired: category.nativeReviewRequired === true,
      },
      candidateSelectable: isLeaf ? availability.candidateSelectable : false,
      runtimeActive: false,
      effectiveSelectable: false,
      recommendedAvailabilityState: isLeaf
        ? availability.candidateRecommendedState
        : null,
      unresolvedPublicGateSummary: isLeaf
        ? {
            ownerReviewRequired: true,
            safetyReviewRequired: availability.safetyReviewRequired,
            credentialEvidenceReviewRequired:
              availability.credentialEvidenceReviewRequired,
            arabicEditorialReviewRequired:
              availability.arabicEditorialReviewRequired,
            b2bDependencyReviewRequired:
              availability.dependencies.b2bDeferredSourceIds.length > 0,
          }
        : null,
      pricingMode: isLeaf ? gigSpec.pricingModeDefault : null,
      packageContractSummary: isLeaf
        ? projectVnx1DPackageContract(
            input.gig.packageContracts[category.key],
            `packageContracts.${category.key}`
          )
        : null,
      serviceType,
      supportedDeliveryModes: isLeaf
        ? projectVnx1DSupportedDeliveryModes(
            availability.supportedDeliveryModes,
            `availability.${category.key}.supportedDeliveryModes`
          )
        : [],
      publicFacetIds: facetBindings.ids,
      publicFacetValues: facetBindings.values,
    }
  })

  const rootCount = nodes.filter((node) => node.nodeKind === "root").length
  const groupCount = nodes.filter((node) => node.nodeKind === "group").length
  const leafCount = nodes.filter((node) => node.nodeKind === "leaf").length
  if (
    nodes.length !== 198 ||
    rootCount !== 14 ||
    groupCount !== 48 ||
    leafCount !== 136
  ) {
    throw new MobileTaxonomyExportError(
      issue(
        "VNX1_D_TOTALS_MISMATCH",
        `Expected 198/14/48/136, received ${nodes.length}/${rootCount}/${groupCount}/${leafCount}.`
      )
    )
  }

  const fixture = {
    schema: "jnbk.services-vnext-mobile-development-candidate/v1",
    release: input.release,
    authorities: input.authorities,
    localization: {
      supportedLocales: ["en", "ar"],
      arabicDirection: "rtl",
      englishDirection: "ltr",
      stableIdsDirectionNeutral: true,
    },
    nodes,
    facetDefinitions,
    summary: {
      nodeCount: nodes.length,
      rootCount,
      groupCount,
      selectableLeafCount: leafCount,
      candidateSelectableLeafCount: nodes.filter(
        (node) => node.nodeKind === "leaf" && node.candidateSelectable
      ).length,
      runtimeActiveNodeCount: 0,
      effectiveSelectableLeafCount: 0,
      publicFacetDefinitionCount: input.facetAuthority.definitions.length,
      privateFacetCount: input.facetAuthority.privateFacetCandidates.length,
      rejectedFacetCount: input.facetAuthority.rejectedFacetCandidates.length,
      publicSafe: true,
      runtimeActive: false,
      ownerApproved: false,
      publishReady: false,
      exporterVersion: VNX1_D_MOBILE_EXPORTER_VERSION,
    },
  }
  const forbiddenNormalizedKeys = new Set([
    "clientbriefanswer",
    "clientbriefanswers",
    "privatebriefanswer",
    "privatebriefanswers",
    "privateevidencerequirement",
    "privateevidencerequirements",
    "rawcredentialfile",
    "rawcredentialfiles",
    "credentialdocument",
    "credentialdocuments",
    "owneronlypolicynotes",
    "ownernote",
    "ownernotes",
    "adminnote",
    "adminnotes",
    "phonenumber",
    "emailaddress",
    "contact",
    "contactdata",
    "payment",
    "paymentdata",
    "refund",
    "refunddata",
    "settlement",
    "settlementdata",
    "rawuploadid",
    "rawuploadids",
    "rawr2key",
    "rawr2keys",
    "rawstorage",
    "rawstoragereference",
    "signedurl",
    "signedurls",
    "secret",
    "secrets",
    "exactaddress",
    "preciseaddress",
  ])
  const scanPrivateKeys = (value, context) => {
    if (Array.isArray(value)) {
      value.forEach((item, index) =>
        scanPrivateKeys(item, `${context}[${index}]`)
      )
      return
    }
    if (!value || typeof value !== "object") return
    for (const [key, child] of Object.entries(value)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "")
      if (forbiddenNormalizedKeys.has(normalized)) {
        throw new MobileTaxonomyExportError(
          issue(
            "VNX1_D_PRIVATE_DATA",
            `Private mobile field leaked: ${context}.${key}.`
          )
        )
      }
      scanPrivateKeys(child, `${context}.${key}`)
    }
  }
  scanPrivateKeys(fixture, "fixture")
  return fixture
}

export function parseCliArgs(argv) {
  const options = {
    includeSkills: false,
    expectedSourceHashes: [],
  }
  const valueOptions = new Map([
    ["--source", "sourceRoot"],
    ["--output", "outputPath"],
    ["--source-commit", "sourceCommit"],
    ["--generated-at", "generatedAt"],
  ])
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === "--include-skills") {
      options.includeSkills = true
      continue
    }
    if (argument === "--expected-source-hash") {
      const value = argv[index + 1]
      if (!value || value.startsWith("--")) {
        throw new MobileTaxonomyExportError(
          issue(
            "CLI_ARGUMENT_MISSING",
            "--expected-source-hash requires path=sha256."
          )
        )
      }
      options.expectedSourceHashes.push(value)
      index += 1
      continue
    }
    const optionName = valueOptions.get(argument)
    if (!optionName) {
      throw new MobileTaxonomyExportError(
        issue(
          "CLI_ARGUMENT_UNKNOWN",
          `Unknown command-line option: ${argument}`
        )
      )
    }
    const value = argv[index + 1]
    if (!value || value.startsWith("--")) {
      throw new MobileTaxonomyExportError(
        issue("CLI_ARGUMENT_MISSING", `${argument} requires a value.`)
      )
    }
    if (options[optionName]) {
      throw new MobileTaxonomyExportError(
        issue(
          "CLI_ARGUMENT_DUPLICATE",
          `${argument} may be supplied only once.`
        )
      )
    }
    options[optionName] = value
    index += 1
  }
  if (!options.sourceRoot) {
    throw new MobileTaxonomyExportError(
      issue("CLI_SOURCE_REQUIRED", "--source is required.")
    )
  }
  if (!options.outputPath) {
    throw new MobileTaxonomyExportError(
      issue("CLI_OUTPUT_REQUIRED", "--output is required.")
    )
  }
  return options
}

export function runCli(argv = process.argv.slice(2)) {
  const options = parseCliArgs(argv)
  const { fixture, serialized } =
    buildDeterministicMobileTaxonomyFixture(options)
  const outputPath = resolve(options.outputPath)
  mkdirSync(dirname(outputPath), { recursive: true })
  writeFileSync(outputPath, serialized, "utf8")
  return {
    outputPath,
    sha256: sha256(Buffer.from(serialized, "utf8")),
    fixture,
  }
}

function formatCliError(error) {
  if (error instanceof MobileTaxonomyExportError) return error.message
  return error instanceof Error ? (error.stack ?? error.message) : String(error)
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : undefined
const currentPath = fileURLToPath(import.meta.url)
if (invokedPath === currentPath) {
  try {
    const result = runCli()
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          output: relative(process.cwd(), result.outputPath).replaceAll(
            "\\",
            "/"
          ),
          sha256: result.sha256,
          sourceCommit: result.fixture.sourceCommit,
          generatedAt: result.fixture.generatedAt,
          includeSkills: Object.hasOwn(result.fixture, "analysis"),
        },
        null,
        2
      )}\n`
    )
  } catch (error) {
    process.stderr.write(`${formatCliError(error)}\n`)
    process.exitCode = 1
  }
}
