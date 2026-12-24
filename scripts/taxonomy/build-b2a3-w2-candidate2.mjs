#!/usr/bin/env node
/** Build the immutable W2 business/marketing semantic-correction successor. */
import { readFileSync } from "node:fs"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const CURATION = "data/taxonomy/services/curation/"
const CANDIDATE_1_ID =
  "service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08"
const CANDIDATE_2_ID = `${CANDIDATE_1_ID}-2`
const REGISTRY_2_ID =
  "b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08-2"
const REVIEW_REFERENCE =
  "docs/release-reviews/2026-08-08_service-business-marketing-vocabulary-wave2-candidate2-review.md"

const candidate1 = JSON.parse(
  readFileSync(`${CURATION}${CANDIDATE_1_ID}.json`, "utf8")
)
const baseVocabulary = JSON.parse(
  readFileSync(
    `${CURATION}service-vocabularies-vnext-curation-candidate-2026-08-06-2.json`,
    "utf8"
  )
)
const technicalCandidate = JSON.parse(
  readFileSync(
    `${CURATION}service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json`,
    "utf8"
  )
)

const clone = (value) => JSON.parse(JSON.stringify(value))

const RELATIONSHIPS = [
  ["agile-project-management", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.agile-project-practice", "skill.project-management"], ["skill_agile"], "Agile remains a selectable project-practice capability and is explicitly composed with project management."],
  ["scrum-project-management", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.scrum-project-practice", "skill.project-management"], ["skill_scrum"], "Scrum remains a selectable project-practice capability and is explicitly composed with project management."],
  ["kanban-project-management", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.kanban-project-practice", "skill.project-management"], ["skill_kanban"], "Kanban remains a selectable project-practice capability and is explicitly composed with project management."],
  ["google-search-ads-platform", "CAPABILITY_AND_PLATFORM", ["skill.search-advertising", "platform.google-ads"], ["skill_google-search-ads"], "Google Search Ads is search-advertising capability with frozen Google Ads platform context."],
  ["google-display-ads-platform", "CAPABILITY_AND_PLATFORM", ["skill.display-advertising", "platform.google-ads"], ["skill_google-display-ads"], "Google Display Ads is display-advertising capability with frozen Google Ads platform context."],
  ["google-shopping-ads-platform", "CAPABILITY_AND_PLATFORM", ["skill.shopping-advertising", "platform.google-shopping"], ["skill_google-shopping-ads"], "Google Shopping Ads is shopping-advertising capability with frozen Google Shopping platform context."],
  ["performance-max-google-ads", "CAPABILITY_AND_PLATFORM", ["skill.performance-marketing", "platform.google-ads"], ["skill_performance-max"], "Performance Max is performance-marketing capability with frozen Google Ads platform context."],
  ["linkedin-recruiting-platform", "CAPABILITY_AND_PLATFORM", ["skill.recruiting", "platform.linkedin"], ["skill_linkedin-recruiting"], "LinkedIn Recruiting is recruiting capability with frozen LinkedIn platform context."],
  ["conversion-api-meta-platform", "CAPABILITY_AND_PLATFORM", ["skill.conversion-measurement", "platform.meta-ads"], ["skill_conversion-api"], "Conversion API is a conversion-measurement implementation method in frozen Meta Ads platform context; it is not a canonical synonym."],
  ["meta-pixel-platform", "CAPABILITY_AND_PLATFORM", ["skill.conversion-measurement", "platform.meta-ads"], ["skill_meta-pixel"], "Meta Pixel is conversion measurement in frozen Meta Ads platform context; the branded pixel is not a synonym for the capability."],
  ["snap-pixel-platform", "CAPABILITY_AND_PLATFORM", ["skill.conversion-measurement", "platform.snapchat-ads"], ["skill_snap-pixel"], "Snap Pixel is conversion measurement in frozen Snapchat Ads platform context; the branded pixel is not a synonym for the capability."],
  ["tiktok-pixel-platform", "CAPABILITY_AND_PLATFORM", ["skill.conversion-measurement", "platform.tiktok-ads"], ["skill_tiktok-pixel"], "TikTok Pixel is conversion measurement in frozen TikTok Ads platform context; the branded pixel is not a synonym for the capability."],
  ["pixel-implementation-measurement", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.pixel-implementation", "skill.conversion-measurement"], ["skill_pixel-setup"], "Pixel Setup is an implementation capability composed with conversion measurement, not an alias of measurement."],
  ["utm-tracking-measurement", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.utm-tracking", "skill.conversion-measurement"], ["skill_utm-tracking"], "UTM tracking is a measurement method capability composed with conversion measurement, not a literal synonym."],
  ["local-seo-context", "CAPABILITY_AND_SPECIALIZATION", ["skill.local-seo", "specialization.seo"], ["skill_local-seo"], "Local SEO remains a distinct provider capability within the broader SEO specialization."],
  ["on-page-seo-context", "CAPABILITY_AND_SPECIALIZATION", ["skill.on-page-seo", "specialization.seo"], ["skill_on-page-seo"], "On-Page SEO remains a distinct provider capability within the broader SEO specialization."],
  ["core-web-vitals-technical-seo", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.core-web-vitals-optimization", "skill.technical-seo"], ["skill_core-web-vitals"], "Core Web Vitals optimization remains an applied capability in technical-SEO context rather than an alias of technical SEO."],
  ["schema-markup-technical-seo", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.schema-markup-implementation", "skill.technical-seo"], ["skill_schema-markup"], "Schema markup implementation remains an applied capability in technical-SEO context rather than an alias of technical SEO."],
  ["market-research-report-output", "CAPABILITY_AND_DELIVERABLE", ["skill.market-research", "deliverable.market-research-report"], ["skill_market-research"], "Market research is the provider capability; the existing report deliverable is a related output, not the migration identity."],
].map(([relationshipId, relationshipType, memberIds, sourceDecisionIds, reason]) => ({
  relationshipId,
  relationshipType,
  memberIds,
  sourceDecisionIds,
  reason,
}))

const relationshipBySource = new Map()
for (const relationship of RELATIONSHIPS) {
  for (const sourceId of relationship.sourceDecisionIds) {
    const ids = relationshipBySource.get(sourceId) ?? []
    ids.push(relationship.relationshipId)
    relationshipBySource.set(sourceId, ids)
  }
}

const DECISION_PATCHES = {
  "skill_competitor-research": ["MAP", "skill.competitor-analysis", "skills", "capability", "COMPETITOR_RESEARCH_CAPABILITY_MAP", "Competitor Research maps to the broader competitor-analysis capability without asserting that research and analysis are literal synonyms."],
  "skill_cv-screening": ["MAP", "skill.candidate-screening", "skills", "capability", "CV_SCREENING_CAPABILITY_MAP", "CV Screening maps to the broader candidate-screening capability without asserting that CV review and all candidate screening are literal synonyms."],
  skill_onboarding: ["MAP", "skill.employee-onboarding", "skills", "capability", "EMPLOYEE_ONBOARDING_CAPABILITY", "Onboarding is an employee/HR onboarding capability under the source's people-and-talent authority; it is not client onboarding."],
  "skill_conversion-api": ["MAP", "skill.conversion-measurement", "skills", "capability", "CONVERSION_API_MEASUREMENT_METHOD", "Conversion API maps to the broad conversion-measurement capability with explicit Meta Ads implementation context; it is not a literal alias."],
  "skill_conversion-tracking": ["MAP", "skill.conversion-measurement", "skills", "capability", "CONVERSION_TRACKING_CAPABILITY", "Conversion Tracking maps to the broad conversion-measurement capability but is not asserted as a literal synonym."],
  "skill_meta-pixel": ["MAP", "skill.conversion-measurement", "skills", "capability", "META_PIXEL_PLATFORM_CONTEXT", "Meta Pixel maps to conversion measurement with explicit frozen Meta Ads platform context; the branded pixel identity is preserved relationally."],
  "skill_snap-pixel": ["MAP", "skill.conversion-measurement", "skills", "capability", "SNAP_PIXEL_PLATFORM_CONTEXT", "Snap Pixel maps to conversion measurement with explicit frozen Snapchat Ads platform context; the branded pixel identity is preserved relationally."],
  "skill_tiktok-pixel": ["MAP", "skill.conversion-measurement", "skills", "capability", "TIKTOK_PIXEL_PLATFORM_CONTEXT", "TikTok Pixel maps to conversion measurement with explicit frozen TikTok Ads platform context; the branded pixel identity is preserved relationally."],
  "skill_pixel-setup": ["MAP", "skill.pixel-implementation", "skills", "capability", "PIXEL_IMPLEMENTATION_CAPABILITY", "Pixel Setup is a conversion-pixel implementation capability, explicitly related to conversion measurement rather than merged as a synonym."],
  "skill_utm-tracking": ["MAP", "skill.utm-tracking", "skills", "capability", "UTM_TRACKING_METHOD_CAPABILITY", "UTM Tracking is a distinct campaign-measurement method capability, explicitly related to conversion measurement rather than merged as a synonym."],
  "skill_local-seo": ["MAP", "skill.local-seo", "skills", "capability", "LOCAL_SEO_CAPABILITY", "Local SEO is a distinct marketplace capability composed with the broader SEO specialization."],
  "skill_on-page-seo": ["MAP", "skill.on-page-seo", "skills", "capability", "ON_PAGE_SEO_CAPABILITY", "On-Page SEO is a distinct marketplace capability composed with the broader SEO specialization."],
  "skill_core-web-vitals": ["MAP", "skill.core-web-vitals-optimization", "skills", "capability", "CORE_WEB_VITALS_OPTIMIZATION_CAPABILITY", "Core Web Vitals names an applied optimization capability in technical-SEO context, not an exact alias of technical SEO."],
  "skill_schema-markup": ["MAP", "skill.schema-markup-implementation", "skills", "capability", "SCHEMA_MARKUP_IMPLEMENTATION_CAPABILITY", "Schema Markup names an implementation capability in technical-SEO context, not an exact alias of technical SEO."],
  "skill_market-research": ["MAP", "skill.market-research", "skills", "capability", "MARKET_RESEARCH_CAPABILITY", "Market Research names the research activity/capability; the existing report remains a related output deliverable."],
  "skill_linkedin-recruiting": ["MAP", "skill.recruiting", "skills", "capability", "LINKEDIN_RECRUITING_PLATFORM_CONTEXT", "LinkedIn Recruiting is recruiting capability with LinkedIn platform context, not a duplicate branded capability."],
}

const canonicalAddDefinitions = {
  "skill.employee-onboarding": ["Employee Onboarding", "تهيئة الموظفين"],
  "skill.conversion-measurement": ["Conversion Measurement", "قياس التحويلات"],
  "skill.pixel-implementation": ["Conversion Pixel Implementation", "تنفيذ بكسل التحويل"],
  "skill.utm-tracking": ["UTM Tracking", "تتبع UTM"],
  "skill.local-seo": ["Local SEO", "سيو محلي"],
  "skill.on-page-seo": ["On-Page SEO", "سيو داخلي"],
  "skill.core-web-vitals-optimization": ["Core Web Vitals Optimization", "تحسين مؤشرات أداء الويب الأساسية"],
  "skill.schema-markup-implementation": ["Schema Markup Implementation", "تنفيذ ترميز Schema"],
  "skill.market-research": ["Market Research", "أبحاث السوق"],
  "skill.technical-seo": ["Technical SEO", "تحسين محركات البحث التقني"],
}

function requirementFor(relationship) {
  return {
    relationshipId: relationship.relationshipId,
    relationshipType: relationship.relationshipType,
    memberIds: relationship.memberIds,
  }
}

function patchDecision(decision) {
  const patch = DECISION_PATCHES[decision.sourceSkillId]
  const relationshipIds = relationshipBySource.get(decision.sourceSkillId) ?? []
  const relationshipRequirements = relationshipIds.map((id) =>
    requirementFor(RELATIONSHIPS.find((item) => item.relationshipId === id))
  )
  if (!patch && relationshipRequirements.length === 0) return decision
  if (!patch) {
    return {
      ...decision,
      relationshipRequirements,
      rationale: `${decision.rationale} The corrected successor also records the source's project-method or branded-channel context through an executable relationship.`,
      evidenceReference: REVIEW_REFERENCE,
    }
  }
  const [proposedAction, targetId, registry, semanticRole, reasonCode, rationale] = patch
  return {
    ...decision,
    proposedAction,
    targetIds: [targetId],
    targetRegistry: registry,
    targetLayers: [{ targetId, registry, semanticRole }],
    reasonCode,
    rationale,
    evidenceReference: REVIEW_REFERENCE,
    relationshipRequirements,
    notes: `W2 candidate.2 semantic correction (${reasonCode}); Arabic wording remains native-review-gated.`,
  }
}

function unionCategoryKeys(sourceDecisionIds, decisionById) {
  return [...new Set(sourceDecisionIds.flatMap((id) => decisionById.get(id).categoryApplicability))].sort()
}

function buildTargetOperations(candidate2) {
  const decisionById = new Map(candidate2.sourceDecisions.map((item) => [item.sourceSkillId, item]))
  const contributorsByTarget = new Map()
  for (const decision of candidate2.sourceDecisions) {
    if (decision.decisionStatus !== "RESOLVED_CANDIDATE") continue
    for (const targetId of decision.targetIds) {
      const ids = contributorsByTarget.get(targetId) ?? []
      ids.push(decision.sourceSkillId)
      contributorsByTarget.set(targetId, ids)
    }
  }
  const baseOperationByTarget = new Map(candidate1.targetOperations.map((item) => [item.targetId, item]))
  const existingBaseTargets = new Set(
    Object.values(baseVocabulary.registries)
      .filter(Array.isArray)
      .flatMap((items) => items.map((item) => item.id))
  )
  for (const operation of technicalCandidate.targetOperations) {
    if (operation.operation === "ADD") existingBaseTargets.add(operation.targetId)
    if (operation.operation === "DEPRECATE") existingBaseTargets.delete(operation.targetId)
  }
  const operations = []
  for (const [targetId, sourceDecisionIds] of contributorsByTarget) {
    const original = baseOperationByTarget.get(targetId)
    if (!original && existingBaseTargets.has(targetId)) continue
    if (!original && !canonicalAddDefinitions[targetId]) {
      throw new Error(`Missing ADD definition for ${targetId}`)
    }
    const operation = original ? clone(original) : {
      operation: "ADD",
      targetId,
      registry: decisionById.get(sourceDecisionIds[0]).targetRegistry,
      aliases: { en: [], ar: [] },
      nativeReviewRequired: true,
      provenance: clone(decisionById.get(sourceDecisionIds[0]).provenance),
    }
    operation.sourceDecisionIds = [...sourceDecisionIds].sort()
    operation.applicableCategoryKeys = unionCategoryKeys(operation.sourceDecisionIds, decisionById)
    if (canonicalAddDefinitions[targetId]) {
      const [en, ar] = canonicalAddDefinitions[targetId]
      operation.labels = { en, ar }
      operation.aliases = { en: [], ar: [] }
      operation.reason = `${en} is the explicit canonical target identity; labels are defined independently of contributor ordering.`
    }
    operations.push(operation)
  }
  return operations.sort((left, right) => left.targetId.localeCompare(right.targetId))
}

function recalculateSummary(candidate) {
  const actionNames = ["RETAIN_AS_CAPABILITY", "MAP", "MERGE", "SPLIT", "DEPRECATE", "REVIEW_REQUIRED"]
  const confidenceNames = ["DETERMINISTIC", "HIGH", "MEDIUM", "LOW", "EDITORIAL_REVIEW_REQUIRED"]
  const actionCounts = Object.fromEntries(actionNames.map((name) => [name, 0]))
  const confidenceCounts = Object.fromEntries(confidenceNames.map((name) => [name, 0]))
  for (const item of candidate.sourceDecisions) {
    actionCounts[item.proposedAction] += 1
    confidenceCounts[item.confidence] += 1
  }
  return {
    sourceSkillCount: candidate.sourceDecisions.length,
    resolvedCandidateCount: candidate.sourceDecisions.filter((item) => item.decisionStatus === "RESOLVED_CANDIDATE").length,
    deferredEditorialCount: candidate.unresolvedEditorialQueue.length,
    actionCounts,
    confidenceCounts,
    targetAddCount: candidate.targetOperations.filter((item) => item.operation === "ADD").length,
    targetAmendCount: candidate.targetOperations.filter((item) => item.operation === "AMEND").length,
    targetDeprecateCount: candidate.targetOperations.filter((item) => item.operation === "DEPRECATE").length,
    relationshipOperationCount: candidate.relationshipOperations.length,
    arabicNativeReviewCount: candidate.sourceDecisions.filter((item) => item.nativeReviewRequired).length,
    editorialQueueCount: candidate.unresolvedEditorialQueue.length,
    publishReadyCount: 0,
  }
}

const candidate2 = clone(candidate1)
candidate2.release = {
  ...candidate1.release,
  id: CANDIDATE_2_ID,
  version: "0.1.0-candidate.2",
}
candidate2.decisionRegistryId = REGISTRY_2_ID
candidate2.predecessorCandidateId = CANDIDATE_1_ID
candidate2.sourceDecisions = candidate1.sourceDecisions.map(patchDecision)
candidate2.relationshipOperations = RELATIONSHIPS
candidate2.targetOperations = buildTargetOperations(candidate2)
candidate2.unresolvedEditorialQueue = []
candidate2.summary = recalculateSummary(candidate2)

const registry2 = {
  schema: candidate1.schema.replace("service-vocabulary-topic-wave-curation", "b2a3-wave2-business-marketing-explicit-decision-registry"),
  id: REGISTRY_2_ID,
  candidateId: CANDIDATE_2_ID,
  generatedAt: candidate2.release.generatedAt,
  timezone: candidate2.release.timezone,
  ownerApproved: false,
  runtimeActive: false,
  publishReady: false,
  authority: clone(candidate2.authority),
  scope: clone(candidate2.scope),
  decisions: clone(candidate2.sourceDecisions),
  summary: clone(candidate2.summary),
}

const candidateResult = writeImmutableJson(`${CURATION}${CANDIDATE_2_ID}.json`, candidate2, { releaseId: CANDIDATE_2_ID })
const registryResult = writeImmutableJson(`${CURATION}${REGISTRY_2_ID}.json`, registry2, { releaseId: REGISTRY_2_ID })

console.log(JSON.stringify({ candidate: candidateResult, registry: registryResult, summary: candidate2.summary }, null, 2))
