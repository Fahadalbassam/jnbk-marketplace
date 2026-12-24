import {
  issue,
  type ServiceGigIssueCode,
  type ServiceGigValidationIssue,
} from "@/lib/domain/services/gigs/issues"
import { validateAndNormalizeMetadata } from "@/lib/domain/services/gigs/metadata-validation"
import type { PricingPolicy, PricingScope } from "@/lib/domain/services/gigs/money"
import { validateAndNormalizeCommercialContent } from "@/lib/domain/services/gigs/package-validation"
import {
  validateBuyerRequirementTemplate,
  validateCategoryAndSkills,
  validateServiceType,
} from "@/lib/domain/services/gigs/selection-validation"
import type {
  ResolvedServiceGigValidationContext,
  ServiceGigDraftContent,
} from "@/lib/domain/services/gigs/types"

/**
 * Governed-identifier validation for a **private draft**.
 *
 * This is not a second validator. It runs the same exported domain authorities
 * that publication-facing validation runs — `validateCategoryAndSkills`,
 * `validateAndNormalizeMetadata`, `validateServiceType`,
 * `validateAndNormalizeCommercialContent`, `validateBuyerRequirementTemplate`
 * — and then applies one extra decision those authorities deliberately do not
 * make: which issues may legitimately remain open while a draft is still being
 * written.
 *
 * The private draft contract allows a partial draft. It does not allow an
 * invalid one. So a missing title, a missing category or an unpriced draft is
 * accepted, while any governed identifier that *is* present must belong to the
 * draft's frozen release and selected category.
 */

/**
 * Issues that mean "not finished yet" rather than "not allowed".
 *
 * Every other code in `ServiceGigIssueCode` blocks a draft save. Listing the
 * tolerated codes rather than the blocking ones keeps the default closed: a
 * new issue code added to the domain blocks a save until it is classified
 * here deliberately.
 */
const DRAFT_COMPLETENESS_CODES: ReadonlySet<ServiceGigIssueCode> = new Set([
  "CATEGORY_REQUIRED",
  "SKILL_REQUIRED",
  "METADATA_REQUIRED",
  "SERVICE_TYPE_REQUIRED",
  "TEXT_TOO_SHORT",
])

export type DraftGovernedValidationResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; issues: readonly ServiceGigValidationIssue[] }>

/**
 * Paths where "mandatory but not supplied yet" is reported using the same
 * issue code as "present but invalid".
 *
 * `BUYER_REQUIREMENT_INVALID` and `PACKAGE_FEATURE_INVALID` each carry both
 * meanings. Only the not-supplied-yet meaning is a completeness issue, so the
 * exact paths the domain emits for it are re-derived here from the same inputs
 * rather than inferred from the shape of the path string.
 */
function completenessPathsFor(
  content: ServiceGigDraftContent,
  context: ResolvedServiceGigValidationContext | null
): ReadonlySet<string> {
  if (context === null) return new Set()
  const paths = new Set<string>()

  const selected = new Set(content.buyerRequirementTemplate.selectedKeys)
  for (const definition of context.buyerRequirements) {
    if (definition.required && !selected.has(definition.key)) {
      paths.add(`buyerRequirementTemplate.selectedKeys.${definition.key}`)
    }
  }

  content.packages.forEach((item, index) => {
    for (const definition of context.packageFeatures) {
      if (definition.required && item.featureValues[definition.key] === undefined) {
        paths.add(`packages.${index}.featureValues.${definition.key}`)
      }
    }
  })

  return paths
}

function blocking(
  issues: readonly ServiceGigValidationIssue[],
  packageCount: number,
  completenessPaths: ReadonlySet<string>
): readonly ServiceGigValidationIssue[] {
  return issues.filter((candidate) => {
    if (candidate.code === "PACKAGE_COUNT_INVALID") {
      // An unpriced draft is incomplete. A draft that carries the wrong
      // number of packages for its mode is invalid.
      return packageCount !== 0
    }
    if (
      (candidate.code === "BUYER_REQUIREMENT_INVALID" ||
        candidate.code === "PACKAGE_FEATURE_INVALID") &&
      completenessPaths.has(candidate.path)
    ) {
      return false
    }
    return !DRAFT_COMPLETENESS_CODES.has(candidate.code)
  })
}

function collect(
  target: ServiceGigValidationIssue[],
  result: Readonly<{ ok: boolean; issues?: readonly ServiceGigValidationIssue[] }>
): void {
  if (!result.ok && result.issues) target.push(...result.issues)
}

/**
 * Category-scoped content that cannot exist before a category is chosen.
 * Without a category there is no governed catalogue to validate it against,
 * so it is rejected rather than stored unvalidated.
 */
function validateWithoutCategory(
  content: ServiceGigDraftContent
): DraftGovernedValidationResult {
  const issues: ServiceGigValidationIssue[] = []

  if (content.selectedSkillIds.length > 0) {
    issues.push(issue("SKILL_INCOMPATIBLE", "selectedSkillIds"))
  }
  if (content.serviceType !== null) {
    issues.push(issue("SERVICE_TYPE_FORBIDDEN", "serviceType"))
  }
  if (Object.keys(content.metadataValues).length > 0) {
    issues.push(issue("METADATA_UNKNOWN", "metadataValues"))
  }
  if (content.extras.length > 0) {
    issues.push(issue("EXTRA_INVALID", "extras"))
  }
  content.packages.forEach((item, index) => {
    if (Object.keys(item.featureValues).length > 0) {
      issues.push(
        issue("PACKAGE_FEATURE_INVALID", `packages.${index}.featureValues`)
      )
    }
  })

  return issues.length > 0
    ? Object.freeze({ ok: false, issues: Object.freeze(issues) })
    : Object.freeze({ ok: true })
}

/**
 * Validates every governed identifier present in a merged draft.
 *
 * `context` must be resolved server-side from the draft's frozen releases.
 * A `null` context means the stored category could not be resolved to a
 * published selectable leaf, which is itself a failure — the caller passes
 * `null` only in that case, never as a way to skip validation.
 */
export function validateGovernedDraftContent(
  content: ServiceGigDraftContent,
  context: ResolvedServiceGigValidationContext | null,
  options: Readonly<{
    pricingPolicy: PricingPolicy | null
    pricingScope?: PricingScope
    /**
     * Whether the commercial block is part of this write.
     *
     * A patch that does not carry `packages` or `extras` leaves both exactly
     * as stored, and stored commercial content was already validated when it
     * was written. Re-validating it here would require a pricing policy to be
     * available for an unrelated save, which the committed draft contract
     * explicitly allows to proceed without one.
     */
    validateCommercialContent: boolean
  }>
): DraftGovernedValidationResult {
  if (content.categoryKey === null) {
    return validateWithoutCategory(content)
  }

  if (context === null) {
    return Object.freeze({
      ok: false,
      issues: Object.freeze([issue("CATEGORY_INVALID", "categoryKey")]),
    })
  }

  const issues: ServiceGigValidationIssue[] = []

  collect(
    issues,
    validateCategoryAndSkills(
      content.categoryKey,
      content.selectedSkillIds,
      context
    )
  )
  collect(
    issues,
    validateAndNormalizeMetadata(
      content.metadataValues,
      context.metadataDefinitions
    )
  )
  collect(issues, validateServiceType(content.serviceType, context))
  collect(
    issues,
    validateBuyerRequirementTemplate(content.buyerRequirementTemplate, context)
  )

  if (
    options.validateCommercialContent &&
    (content.packages.length > 0 || content.extras.length > 0)
  ) {
    collect(
      issues,
      validateAndNormalizeCommercialContent(
        content.packageMode,
        content.packages,
        content.extras,
        context,
        context.pricingPolicyVersion === null ? null : options.pricingPolicy,
        options.pricingScope
      )
    )
  }

  const blockingIssues = blocking(
    issues,
    content.packages.length,
    completenessPathsFor(content, context)
  )
  return blockingIssues.length > 0
    ? Object.freeze({ ok: false, issues: Object.freeze(blockingIssues) })
    : Object.freeze({ ok: true })
}
