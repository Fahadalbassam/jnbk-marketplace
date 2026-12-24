import type { Dictionary } from "@/lib/i18n/dictionary"

/**
 * Localized copy the Service editor needs.
 *
 * The editor owns well over a hundred strings, so the narrowing is expressed
 * as a key pattern rather than a hand-maintained tuple: every `servicesEditor*`
 * dictionary entry belongs to this surface and nothing else does. That keeps
 * the projection just as narrow as an explicit list while staying correct when
 * a key is added, and it never hands the editor unrelated account copy.
 */
export type ServiceEditorCopyKey = Extract<
  keyof Dictionary,
  `servicesEditor${string}`
>

export type ServiceEditorCopy = Readonly<Pick<Dictionary, ServiceEditorCopyKey>>

const COPY_KEY_PREFIX = "servicesEditor"

function isCopyKey(key: string): key is ServiceEditorCopyKey {
  return key.startsWith(COPY_KEY_PREFIX)
}

/** Selects exactly the editor copy from a resolved dictionary. */
export function selectServiceEditorCopy(
  dictionary: Dictionary
): ServiceEditorCopy {
  const entries: [string, string][] = []
  for (const [key, value] of Object.entries(dictionary)) {
    if (isCopyKey(key)) entries.push([key, value])
  }
  return Object.freeze(Object.fromEntries(entries)) as ServiceEditorCopy
}

/** Wizard steps, in order. Only steps with real server authority are listed. */
export const SERVICE_EDITOR_STEPS = [
  "overview",
  "scope",
  "add-ons",
  "description",
  "review",
] as const

export type ServiceEditorStep = (typeof SERVICE_EDITOR_STEPS)[number]

export function isServiceEditorStep(
  value: string
): value is ServiceEditorStep {
  return (SERVICE_EDITOR_STEPS as readonly string[]).includes(value)
}

export function serviceEditorStepLabel(
  copy: ServiceEditorCopy,
  step: ServiceEditorStep
): string {
  switch (step) {
    case "overview":
      return copy.servicesEditorStepOverview
    case "scope":
      return copy.servicesEditorStepScope
    case "add-ons":
      return copy.servicesEditorStepAddOns
    case "description":
      return copy.servicesEditorStepDescription
    case "review":
      return copy.servicesEditorStepReview
  }
}
