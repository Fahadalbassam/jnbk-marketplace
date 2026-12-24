import type {
  ServiceGigDraftState,
  ServiceGigReadinessState,
  ServiceGigVisibilityState,
} from "@/lib/domain/services/gigs/lifecycle"
import type { Dictionary } from "@/lib/i18n/dictionary"

/**
 * Localized lifecycle labels shared by the Services table and the editor.
 *
 * Draft and readiness states are server enums. They are never rendered raw:
 * every value the owner DTO can carry has an explicit label here, and an
 * unmapped value falls back to the generic incomplete label rather than
 * leaking an identifier into the interface.
 */
export type ServiceStateCopyKey = Extract<
  keyof Dictionary,
  `servicesState${string}`
>

export type ServiceStateCopy = Readonly<Pick<Dictionary, ServiceStateCopyKey>>

const STATE_KEY_PREFIX = "servicesState"

export function selectServiceStateCopy(
  dictionary: Dictionary
): ServiceStateCopy {
  const entries: [string, string][] = []
  for (const [key, value] of Object.entries(dictionary)) {
    if (key.startsWith(STATE_KEY_PREFIX)) entries.push([key, value])
  }
  return Object.freeze(Object.fromEntries(entries)) as ServiceStateCopy
}

export function draftStateLabel(
  copy: ServiceStateCopy,
  state: ServiceGigDraftState
): string {
  switch (state) {
    case "DRAFT":
      return copy.servicesStateDraft
    case "SUBMITTED":
      return copy.servicesStateSubmitted
    case "REJECTED":
      return copy.servicesStateRejected
    case "ARCHIVED":
      return copy.servicesStateArchived
    default:
      return copy.servicesStateDraft
  }
}

export function readinessStateLabel(
  copy: ServiceStateCopy,
  state: ServiceGigReadinessState
): string {
  switch (state) {
    case "READY":
      return copy.servicesStateReady
    case "STALE":
      return copy.servicesStateStale
    case "INCOMPLETE":
      return copy.servicesStateIncomplete
    default:
      return copy.servicesStateIncomplete
  }
}

export function visibilityStateLabel(
  copy: ServiceStateCopy,
  state: ServiceGigVisibilityState
): string {
  switch (state) {
    case "UNPUBLISHED":
      return copy.servicesStateUnpublished
    case "ACTIVE":
      return copy.servicesStateActive
    case "PAUSED":
      return copy.servicesStatePaused
    case "ARCHIVED":
      return copy.servicesStateVisibilityArchived
    default:
      return copy.servicesStateUnpublished
  }
}
