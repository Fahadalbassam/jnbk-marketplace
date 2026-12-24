import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  issue,
  validationFailure,
  validationSuccess,
  type ServiceGigValidationIssue,
  type ServiceGigValidationResult,
} from "@/lib/domain/services/gigs/issues"
import {
  compareUnicodeCodePoints,
  normalizeCanonicalIdentifier,
} from "@/lib/domain/services/gigs/normalization"
import type {
  BuyerRequirementTemplate,
  ResolvedServiceGigValidationContext,
  ServiceTypeSelection,
} from "@/lib/domain/services/gigs/types"

export function validateCategoryAndSkills(
  categoryKey: string | null,
  skillIds: readonly string[],
  context: ResolvedServiceGigValidationContext
): ServiceGigValidationResult<
  Readonly<{ categoryKey: string; selectedSkillIds: readonly string[] }>
> {
  const issues: ServiceGigValidationIssue[] = []
  let normalizedCategory = ""
  if (categoryKey === null) {
    issues.push(issue("CATEGORY_REQUIRED", "categoryKey"))
  } else {
    try {
      normalizedCategory = normalizeCanonicalIdentifier(categoryKey)
      if (normalizedCategory !== context.category.key) {
        issues.push(issue("CATEGORY_MISMATCH", "categoryKey"))
      }
      if (!context.category.active || !context.category.selectable) {
        issues.push(issue("CATEGORY_INVALID", "categoryKey"))
      }
    } catch {
      issues.push(issue("CATEGORY_INVALID", "categoryKey"))
    }
  }

  if (skillIds.length < 1)
    issues.push(issue("SKILL_REQUIRED", "selectedSkillIds"))
  if (skillIds.length > 20)
    issues.push(issue("SKILL_INVALID", "selectedSkillIds"))
  if (new Set(skillIds).size !== skillIds.length) {
    issues.push(issue("SKILL_DUPLICATE", "selectedSkillIds"))
  }

  const byId = new Map(context.skills.map((skill) => [skill.id, skill]))
  const normalizedSkills: string[] = []
  for (let index = 0; index < skillIds.length; index += 1) {
    const path = `selectedSkillIds.${index}`
    let skillId: string
    try {
      skillId = normalizeCanonicalIdentifier(skillIds[index])
    } catch {
      issues.push(issue("SKILL_INVALID", path))
      continue
    }
    const definition = byId.get(skillId)
    if (!definition || !definition.active) {
      issues.push(issue("SKILL_INVALID", path))
      continue
    }
    if (!definition.categoryKeys.includes(context.category.key)) {
      issues.push(issue("SKILL_INCOMPATIBLE", path))
      continue
    }
    normalizedSkills.push(skillId)
  }

  if (issues.length > 0) return validationFailure(issues)
  normalizedSkills.sort(compareUnicodeCodePoints)
  return validationSuccess(
    cloneAndDeepFreeze({
      categoryKey: normalizedCategory,
      selectedSkillIds: normalizedSkills,
    })
  )
}

export function validateServiceType(
  selection: ServiceTypeSelection | null,
  context: ResolvedServiceGigValidationContext
): ServiceGigValidationResult<ServiceTypeSelection | null> {
  if (!context.serviceType.required) {
    return selection === null
      ? validationSuccess(null)
      : validationFailure([issue("SERVICE_TYPE_FORBIDDEN", "serviceType")])
  }
  if (selection === null || context.serviceType.groupKey === undefined) {
    return validationFailure([issue("SERVICE_TYPE_REQUIRED", "serviceType")])
  }
  try {
    const groupKey = normalizeCanonicalIdentifier(selection.groupKey)
    const valueKey = normalizeCanonicalIdentifier(selection.valueKey)
    if (
      groupKey !== context.serviceType.groupKey ||
      !context.serviceType.allowedValues.includes(valueKey)
    ) {
      return validationFailure([issue("SERVICE_TYPE_INVALID", "serviceType")])
    }
    return validationSuccess(Object.freeze({ groupKey, valueKey }))
  } catch {
    return validationFailure([issue("SERVICE_TYPE_INVALID", "serviceType")])
  }
}

export function validateBuyerRequirementTemplate(
  template: BuyerRequirementTemplate,
  context: ResolvedServiceGigValidationContext
): ServiceGigValidationResult<BuyerRequirementTemplate> {
  const issues: ServiceGigValidationIssue[] = []
  if (
    new Set(template.definitionKeys).size !== template.definitionKeys.length
  ) {
    issues.push(
      issue(
        "BUYER_REQUIREMENT_DUPLICATE",
        "buyerRequirementTemplate.definitionKeys"
      )
    )
  }
  if (new Set(template.selectedKeys).size !== template.selectedKeys.length) {
    issues.push(
      issue(
        "BUYER_REQUIREMENT_DUPLICATE",
        "buyerRequirementTemplate.selectedKeys"
      )
    )
  }

  const definitionsByKey = new Map(
    context.buyerRequirements.map((definition) => [definition.key, definition])
  )
  const definitionKeys: string[] = []
  const selectedKeys: string[] = []
  for (const [field, source, target] of [
    ["definitionKeys", template.definitionKeys, definitionKeys],
    ["selectedKeys", template.selectedKeys, selectedKeys],
  ] as const) {
    source.forEach((value, index) => {
      try {
        const key = normalizeCanonicalIdentifier(value)
        if (!definitionsByKey.has(key)) {
          issues.push(
            issue(
              "BUYER_REQUIREMENT_INVALID",
              `buyerRequirementTemplate.${field}.${index}`
            )
          )
        } else {
          target.push(key)
        }
      } catch {
        issues.push(
          issue(
            "BUYER_REQUIREMENT_INVALID",
            `buyerRequirementTemplate.${field}.${index}`
          )
        )
      }
    })
  }

  const definitionSet = new Set(definitionKeys)
  if (selectedKeys.some((key) => !definitionSet.has(key))) {
    issues.push(
      issue(
        "BUYER_REQUIREMENT_INVALID",
        "buyerRequirementTemplate.selectedKeys"
      )
    )
  }
  for (const definition of context.buyerRequirements) {
    if (definition.required && !selectedKeys.includes(definition.key)) {
      issues.push(
        issue(
          "BUYER_REQUIREMENT_INVALID",
          `buyerRequirementTemplate.selectedKeys.${definition.key}`
        )
      )
    }
  }
  if (definitionKeys.length > 0 && context.briefSchemaRelease === null) {
    issues.push(issue("BRIEF_CONTEXT_UNAVAILABLE", "buyerRequirementTemplate"))
  }

  if (issues.length > 0) return validationFailure(issues)
  definitionKeys.sort(compareUnicodeCodePoints)
  selectedKeys.sort(compareUnicodeCodePoints)
  return validationSuccess(cloneAndDeepFreeze({ definitionKeys, selectedKeys }))
}
