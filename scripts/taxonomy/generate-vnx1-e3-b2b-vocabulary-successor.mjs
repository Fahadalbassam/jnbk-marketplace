#!/usr/bin/env node
/**
 * VNX1-E3 — Close the 21 empty-applicability skills and fix the LinkedIn
 * Arabic label collision on top of the newest sealed B2B semantic
 * vocabulary candidate. Publishes a new immutable successor candidate;
 * never mutates the predecessor bytes.
 *
 * Predecessor: service-vocabularies-vnext-semantic-candidate-2026-08-09-2
 *   sha256: fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e
 *   (verified against manifest service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2)
 *
 * SFX (skill.sound-effects, alias "SFX") and the color-grading dual-canonical
 * retirement (semanticRelationshipRetirements[0]) are carried forward
 * unchanged -- this generator does not touch them.
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")

const PREDECESSOR_ID = "service-vocabularies-vnext-semantic-candidate-2026-08-09-2"
const PREDECESSOR_SHA =
  "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e"
const SUCCESSOR_ID = "service-vocabularies-vnext-semantic-candidate-2026-08-17"
const SUCCESSOR_VERSION = "0.2.1-candidate.3"
const GENERATED_AT = "2026-08-17"

// Owner-approved VNX1-E3 skill applicability mappings. Each entry is
// evidenced against service-taxonomy-vnext-structure-candidate-2026-08-06-2
// (198 categories / 136 leaves). See docs/release-reviews handoff for the
// full evidence table.
const SKILL_APPLICABILITY = {
  "skill.ai-model-integration": [
    "data",
    "data.generative-ai-applications",
    "data.model-integration",
  ],
  "skill.api-design": [
    "programming-tech",
    "programming-tech.backend-api-development",
    "programming-tech.full-stack-development",
  ],
  "skill.arabic-copywriting": [
    "writing-translation",
    "writing-translation.copywriting",
    "writing-translation.localization",
  ],
  "skill.automation-design": [
    "data.ai-agents-automation",
    "programming-tech",
    "programming-tech.automation-integrations",
  ],
  "skill.backend-development": [
    "programming-tech",
    "programming-tech.backend-api-development",
    "programming-tech.full-stack-development",
  ],
  "skill.brand-strategy": [
    "digital-marketing.marketing-strategy",
    "graphics-design",
    "graphics-design.brand-identity-guidelines",
  ],
  "skill.cloud-architecture": [
    "programming-tech",
    "programming-tech.cloud-architecture",
    "programming-tech.devops-platform-engineering",
  ],
  "skill.code-review": [
    "programming-tech",
    "programming-tech.code-review",
    "programming-tech.qa-testing",
  ],
  "skill.conversion-optimization": [
    "digital-marketing",
    "digital-marketing.analytics-tracking",
    "digital-marketing.conversion-optimization",
  ],
  "skill.customer-experience": [
    "admin-customer-support.customer-support",
    "business",
    "business.customer-experience-consulting",
  ],
  "skill.data-engineering": [
    "data",
    "data.data-engineering",
    "data.data-platforms",
  ],
  "skill.database-design": [
    "programming-tech",
    "programming-tech.database-development",
    "programming-tech.software-architecture",
  ],
  "skill.financial-modeling": [
    "finance-accounting",
    "finance-accounting.financial-analysis",
    "finance-accounting.financial-modeling",
  ],
  "skill.frontend-development": [
    "programming-tech",
    "programming-tech.frontend-development",
    "programming-tech.full-stack-development",
  ],
  "skill.full-stack-development": [
    "programming-tech",
    "programming-tech.backend-api-development",
    "programming-tech.frontend-development",
    "programming-tech.full-stack-development",
  ],
  "skill.marketing-analytics": [
    "data.business-intelligence",
    "digital-marketing",
    "digital-marketing.analytics-tracking",
  ],
  "skill.mobile-architecture": [
    "programming-tech",
    "programming-tech.mobile-app-development",
    "programming-tech.software-architecture",
  ],
  "skill.motion-design": [
    "video-animation",
    "video-animation.animation-vfx",
    "video-animation.motion-graphics",
  ],
  "skill.operations-strategy": [
    "business",
    "business.operations-consulting",
    "business.strategy-operations",
  ],
  "skill.product-management": [
    "business",
    "business.product-management",
    "business.project-management",
  ],
  "skill.seo": [
    "digital-marketing",
    "digital-marketing.content-marketing",
    "digital-marketing.seo",
  ],
}

const LINKEDIN_LABEL_FIX = {
  "skill.linkedin-profile-optimization": "تحسين ملف لينكدإن الشخصي",
  "deliverable.linkedin-profile": "ملف لينكدإن الشخصي",
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function main() {
  const predecessorPath = join(CURATION_DIR, `${PREDECESSOR_ID}.json`)
  if (!existsSync(predecessorPath)) {
    throw new Error(`predecessor artifact missing: ${predecessorPath}`)
  }
  const actualSha = sha256File(predecessorPath)
  if (actualSha !== PREDECESSOR_SHA) {
    throw new Error(
      `predecessor sha mismatch: expected ${PREDECESSOR_SHA}, found ${actualSha}. Refusing to build on unverified lineage.`
    )
  }

  const predecessor = JSON.parse(readFileSync(predecessorPath, "utf8"))
  const skillsIn = predecessor.registries.skills
  const appliedApplicability = new Set()
  const appliedLabels = new Set()

  const skillsOut = skillsIn.map((skill) => {
    let next = skill
    if (Object.prototype.hasOwnProperty.call(SKILL_APPLICABILITY, skill.id)) {
      if (skill.applicableCategoryKeys.length !== 0) {
        throw new Error(
          `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: ${skill.id} was expected empty but already has applicableCategoryKeys`
        )
      }
      appliedApplicability.add(skill.id)
      next = { ...next, applicableCategoryKeys: SKILL_APPLICABILITY[skill.id] }
    }
    if (Object.prototype.hasOwnProperty.call(LINKEDIN_LABEL_FIX, skill.id)) {
      appliedLabels.add(skill.id)
      next = {
        ...next,
        labels: { ...next.labels, ar: LINKEDIN_LABEL_FIX[skill.id] },
      }
    }
    return next
  })

  const missingApplicability = Object.keys(SKILL_APPLICABILITY).filter(
    (id) => !appliedApplicability.has(id)
  )
  if (missingApplicability.length > 0) {
    throw new Error(
      `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: skill id(s) not found or already resolved: ${missingApplicability.join(", ")}`
    )
  }

  const remainingEmpty = skillsOut.filter(
    (s) => Array.isArray(s.applicableCategoryKeys) && s.applicableCategoryKeys.length === 0
  )
  if (remainingEmpty.length !== 0) {
    throw new Error(
      `SKILL_EMPTY_APPLICABILITY != 0 after mapping: ${remainingEmpty.map((s) => s.id).join(", ")}`
    )
  }

  const deliverablesIn = predecessor.registries.deliverables
  const deliverablesOut = deliverablesIn.map((deliverable) => {
    if (Object.prototype.hasOwnProperty.call(LINKEDIN_LABEL_FIX, deliverable.id)) {
      appliedLabels.add(deliverable.id)
      return {
        ...deliverable,
        labels: { ...deliverable.labels, ar: LINKEDIN_LABEL_FIX[deliverable.id] },
      }
    }
    return deliverable
  })

  const missingLabels = Object.keys(LINKEDIN_LABEL_FIX).filter(
    (id) => !appliedLabels.has(id)
  )
  if (missingLabels.length > 0) {
    throw new Error(
      `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: LinkedIn label target(s) not found: ${missingLabels.join(", ")}`
    )
  }

  // Confirm the LinkedIn Arabic collision is actually resolved (no two
  // distinct registry entries share the same Arabic label anymore for
  // these two ids).
  const linkedinSkillAr = skillsOut.find(
    (s) => s.id === "skill.linkedin-profile-optimization"
  ).labels.ar
  const linkedinDeliverableAr = deliverablesOut.find(
    (d) => d.id === "deliverable.linkedin-profile"
  ).labels.ar
  if (linkedinSkillAr === linkedinDeliverableAr) {
    throw new Error(
      "VNX1_E3_SKILL_MAPPING_AMBIGUOUS: LinkedIn Arabic collision still present after fix"
    )
  }

  // SFX and color-grading must be carried forward byte-identical.
  const sfxIn = JSON.stringify(
    skillsIn.find((s) => s.id === "skill.sound-effects")
  )
  const sfxOut = JSON.stringify(
    skillsOut.find((s) => s.id === "skill.sound-effects")
  )
  if (sfxIn !== sfxOut) {
    throw new Error("VNX1_E3_SKILL_MAPPING_AMBIGUOUS: SFX merged-alias entry was unexpectedly modified")
  }
  const cgIn = JSON.stringify(skillsIn.find((s) => s.id === "skill.color-grading"))
  const cgOut = JSON.stringify(skillsOut.find((s) => s.id === "skill.color-grading"))
  if (cgIn !== cgOut) {
    throw new Error("VNX1_E3_SKILL_MAPPING_AMBIGUOUS: color-grading entry was unexpectedly modified")
  }

  const registriesOut = {
    ...predecessor.registries,
    skills: skillsOut,
    deliverables: deliverablesOut,
  }

  const successor = {
    ...predecessor,
    release: {
      ...predecessor.release,
      id: SUCCESSOR_ID,
      version: SUCCESSOR_VERSION,
      generatedAt: GENERATED_AT,
      semanticSkillCurationStatus: "complete",
    },
    registries: registriesOut,
    vnx1E3Corrections: {
      sourceReleaseId: PREDECESSOR_ID,
      sourceSha256: PREDECESSOR_SHA,
      appliedAt: GENERATED_AT,
      skillApplicabilityResolvedCount: appliedApplicability.size,
      skillEmptyApplicabilityRemaining: 0,
      linkedinArabicCollisionResolved: true,
      sfxMergedAliasPreserved: true,
      colorGradingRetirementPreserved: true,
    },
  }

  const outPath = join(CURATION_DIR, `${SUCCESSOR_ID}.json`)
  mkdirSync(CURATION_DIR, { recursive: true })
  const write = writeImmutableJson(outPath, successor, {
    releaseId: SUCCESSOR_ID,
  })

  console.log(
    JSON.stringify(
      {
        predecessor: { id: PREDECESSOR_ID, sha256: PREDECESSOR_SHA },
        successor: { id: SUCCESSOR_ID, ...write },
        skillApplicabilityResolvedCount: appliedApplicability.size,
        skillEmptyApplicabilityRemaining: 0,
        linkedinArabicCollisionResolved: true,
        linkedinSkillAr,
        linkedinDeliverableAr,
      },
      null,
      2
    )
  )
}

main()
