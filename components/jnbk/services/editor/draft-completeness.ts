import type { ServiceEditorStep } from "@/components/jnbk/services/service-editor-copy"
import { checkServiceAmount, packageReferenceKind } from "@/components/jnbk/services/editor/service-money"
import type { ServiceGigDraftContent } from "@/lib/domain/services/gigs/types"
import type { ServiceAuthoringCategorySpec } from "@/lib/services/gigs/authoring-catalog-types"

/**
 * Step completion derived from saved server truth.
 *
 * The rail never invents progress: a step is complete only when the content
 * already stored on the draft satisfies it. `optional` marks a step a provider
 * can legitimately leave empty, so it is not shown as an outstanding task.
 */
export type StepCompletion = "complete" | "incomplete" | "optional"

function hasText(value: string): boolean {
  return value.trim().length > 0
}

function metadataSatisfied(
  content: ServiceGigDraftContent,
  spec: ServiceAuthoringCategorySpec | null
): boolean {
  if (spec === null) return false
  return spec.metadata
    .filter((definition) => definition.required)
    .every((definition) => {
      const value = content.metadataValues[definition.key]
      if (!value) return false
      if (value.kind === "text") return hasText(value.value)
      if (value.kind === "integer") return hasText(value.value)
      if (value.kind === "multi") return value.optionKeys.length > 0
      return true
    })
}

function serviceTypeSatisfied(
  content: ServiceGigDraftContent,
  spec: ServiceAuthoringCategorySpec | null
): boolean {
  if (spec === null) return false
  if (!spec.serviceType.required) return true
  return content.serviceType !== null
}

export function isOverviewComplete(
  content: ServiceGigDraftContent,
  spec: ServiceAuthoringCategorySpec | null
): boolean {
  return (
    hasText(content.title) &&
    content.categoryKey !== null &&
    spec !== null &&
    serviceTypeSatisfied(content, spec) &&
    metadataSatisfied(content, spec)
  )
}

export function isScopeComplete(content: ServiceGigDraftContent): boolean {
  if (content.packages.length === 0) return false
  const kind = packageReferenceKind(content.packageMode)
  return content.packages.every((item) => {
    if (!hasText(item.title)) return false
    if (!Number.isSafeInteger(item.deliveryDays)) return false
    if (item.deliveryDays < 0 || item.deliveryDays > 365) return false
    return checkServiceAmount(item.price.amount, kind).ok
  })
}

export function isDescriptionComplete(
  content: ServiceGigDraftContent
): boolean {
  return hasText(content.description)
}

/** Completion for every step the editor actually renders. */
export function evaluateStepCompletion(
  content: ServiceGigDraftContent,
  spec: ServiceAuthoringCategorySpec | null
): Readonly<Record<ServiceEditorStep, StepCompletion>> {
  return Object.freeze({
    overview: isOverviewComplete(content, spec) ? "complete" : "incomplete",
    scope: isScopeComplete(content) ? "complete" : "incomplete",
    "add-ons": "optional" as const,
    description: isDescriptionComplete(content) ? "complete" : "incomplete",
    review: "optional" as const,
  })
}

/** First step that still needs work, used when resuming a draft. */
export function firstIncompleteStep(
  completion: Readonly<Record<ServiceEditorStep, StepCompletion>>
): ServiceEditorStep {
  if (completion.overview !== "complete") return "overview"
  if (completion.scope !== "complete") return "scope"
  if (completion.description !== "complete") return "description"
  return "review"
}
