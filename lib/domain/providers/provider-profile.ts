import type {
  AccountStateProjection,
  DeliveryMode,
  OwnedProviderProfile,
  ProviderProfileContent,
  ProviderProfileId,
  ProviderProfileState,
  ProviderPublicHandle,
  ProviderType,
} from "@/lib/domain/providers/types"

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/u
const HANDLE_MAX_LENGTH = 64

export function parseProviderProfileId(value: unknown): ProviderProfileId {
  if (typeof value !== "string" || !UUID_V4_PATTERN.test(value)) {
    throw new TypeError("Invalid provider profile id")
  }
  return value as ProviderProfileId
}

export function parseProviderPublicHandle(
  value: unknown
): ProviderPublicHandle {
  if (typeof value !== "string") {
    throw new TypeError("Invalid provider public handle")
  }
  const normalized = value.trim().toLowerCase()
  if (
    normalized.length < 1 ||
    normalized.length > HANDLE_MAX_LENGTH ||
    !HANDLE_PATTERN.test(normalized)
  ) {
    throw new TypeError("Invalid provider public handle")
  }
  return normalized as ProviderPublicHandle
}

export function normalizeProviderPublicHandle(
  value: string | null | undefined
): ProviderPublicHandle | null {
  if (value === null || value === undefined) {
    return null
  }
  return parseProviderPublicHandle(value)
}

export function isClosedProviderProfileState(
  state: ProviderProfileState
): boolean {
  return state === "archived"
}

export function isProviderWorkspaceEligibleState(
  state: ProviderProfileState
): boolean {
  return state === "draft" || state === "active"
}

export function isProviderPublicationEligibleState(
  state: ProviderProfileState
): boolean {
  return state === "active"
}

const ALLOWED_STATE_TRANSITIONS: Readonly<
  Record<ProviderProfileState, readonly ProviderProfileState[]>
> = Object.freeze({
  draft: ["active", "archived"],
  active: ["restricted", "archived"],
  restricted: ["active", "archived"],
  archived: [],
})

export function canTransitionProviderProfileState(
  from: ProviderProfileState,
  to: ProviderProfileState
): boolean {
  return ALLOWED_STATE_TRANSITIONS[from].includes(to)
}

export function createEmptyProviderProfileContent(): ProviderProfileContent {
  return Object.freeze({
    providerType: null,
    categoryCodes: [],
    serviceTypeScopes: [],
    deliveryMode: null,
    regionCode: null,
    city: null,
    serviceAreaSummary: null,
    publicTitle: null,
    publicSummary: null,
    skills: [],
    languages: [],
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    availabilitySummary: null,
  })
}

/**
 * Taxonomy-free content gate. Publication renders an already-activated profile,
 * so it must not re-resolve the published Gig service-type contract: the public
 * provider page's static import closure is governed and may not carry the Gig
 * release registry. `isProfileContentCompleteForActivation` adds the
 * category-aware service-type rule on top of this gate.
 */
export function isProfileContentCompleteForPublication(
  content: ProviderProfileContent
): boolean {
  if (!content.providerType) return false
  if (content.categoryCodes.length < 1) return false
  if (!content.deliveryMode) return false
  if (!content.publicTitle || !content.publicSummary) return false
  if (content.skills.length < 1) return false
  if (content.languages.length < 1) return false
  if (!content.availabilitySummary) return false

  const requiresLocation =
    content.deliveryMode === "on_site" || content.deliveryMode === "hybrid"
  if (requiresLocation && (!content.regionCode || !content.city)) {
    return false
  }

  return true
}

export function isAccountStateEligibleForPublicProjection(
  accountState: AccountStateProjection
): boolean {
  return accountState === "enabled"
}

export function normalizeProviderType(value: unknown): ProviderType | null {
  if (value === "individual" || value === "business") return value
  return null
}

export function normalizeDeliveryMode(value: unknown): DeliveryMode | null {
  if (value === "remote" || value === "on_site" || value === "hybrid") {
    return value
  }
  return null
}

export function assertOwnedProviderProfile(
  profile: OwnedProviderProfile | null | undefined,
  ownerUserId: string
): profile is OwnedProviderProfile {
  return profile !== null && profile !== undefined && profile.ownerUserId === ownerUserId
}
