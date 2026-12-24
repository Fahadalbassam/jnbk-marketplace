import type { PublicProviderProfile } from "@/features/discovery-browse/types"
import {
  mapProviderPublicProjectionToDto,
  type ProviderPublicDto,
} from "@/lib/contracts/providers/public-projection"
import {
  projectProviderPublicProfile,
  type ProviderPublicProjectionInput,
} from "@/lib/domain/providers/public-projection"
import { toProfileDisplayNameInputValue } from "@/lib/profile/display-name"

export type PublicMarketplaceWorkExperienceV1 = Readonly<{
  title: string
  organization: string
  startYear: number
  endYear: number | null
}>

export type PublicMarketplaceEducationV1 = Readonly<{
  institution: string
  degree: string | null
  year: number | null
}>

export type PublicMarketplaceCredentialV1 = Readonly<{
  name: string
  issuer: string | null
  year: number | null
  providerSubmitted: true
}>

export type PublicMarketplacePortfolioItemV1 = Readonly<{
  title: string
  description: string | null
}>

export type PublicMarketplaceProfileViewV1 = Readonly<{
  displayName: string
  avatarUrl: string | null
  publicHandle: string | null
  headline: string | null
  about: string
  categories: readonly string[]
  skills: readonly string[]
  languages: readonly string[]
  location: string | null
  deliveryMode: "remote" | "on_site" | "hybrid" | null
  availabilitySummary: string | null
  verifiedBadgeActive: boolean
  workExperience: readonly PublicMarketplaceWorkExperienceV1[]
  education: readonly PublicMarketplaceEducationV1[]
  credentials: readonly PublicMarketplaceCredentialV1[]
  portfolio: readonly PublicMarketplacePortfolioItemV1[]
}>

export type BaseProfilePreviewInputV1 = Readonly<{
  displayName: string
  avatarUrl: string | null
  bio: string
}>

function freezeStrings(values: readonly string[]): readonly string[] {
  return Object.freeze([...values])
}

export function projectBaseProfilePreview(
  profile: BaseProfilePreviewInputV1
): PublicMarketplaceProfileViewV1 {
  return Object.freeze({
    displayName: toProfileDisplayNameInputValue(profile.displayName),
    avatarUrl: profile.avatarUrl,
    publicHandle: null,
    headline: null,
    about: profile.bio,
    categories: Object.freeze([]),
    skills: Object.freeze([]),
    languages: Object.freeze([]),
    location: null,
    deliveryMode: null,
    availabilitySummary: null,
    verifiedBadgeActive: false,
    workExperience: Object.freeze([]),
    education: Object.freeze([]),
    credentials: Object.freeze([]),
    portfolio: Object.freeze([]),
  })
}

/**
 * `skillLabels` must be resolved from the published Services taxonomy by the
 * caller, positionally aligned with `provider.skillIds`. Canonical skill ids are
 * never rendered as human-readable labels.
 */
export function projectProviderPublicDtoToMarketplaceProfile(
  provider: ProviderPublicDto,
  skillLabels: readonly string[]
): PublicMarketplaceProfileViewV1 {
  if (skillLabels.length !== provider.skillIds.length) {
    throw new TypeError("Provider skill labels must align with published skill ids")
  }
  return Object.freeze({
    displayName: toProfileDisplayNameInputValue(provider.displayName),
    avatarUrl: provider.avatarUrl,
    publicHandle: provider.publicHandle,
    headline: provider.publicTitle,
    about: provider.publicSummary,
    categories: freezeStrings(provider.categoryCodes),
    skills: freezeStrings(skillLabels),
    languages: freezeStrings(provider.languages),
    location:
      [provider.city, provider.regionCode].filter(Boolean).join(", ") ||
      provider.serviceAreaSummary,
    deliveryMode: provider.deliveryMode,
    availabilitySummary: provider.availabilitySummary,
    verifiedBadgeActive: provider.verifiedBadgeActive,
    workExperience: Object.freeze(
      provider.workExperience.map((entry) =>
        Object.freeze({
          title: entry.title,
          organization: entry.organization,
          startYear: entry.startYear,
          endYear: entry.endYear ?? null,
        })
      )
    ),
    education: Object.freeze(
      provider.education.map((entry) =>
        Object.freeze({
          institution: entry.institution,
          degree: entry.degree ?? null,
          year: entry.year ?? null,
        })
      )
    ),
    credentials: Object.freeze(
      provider.credentials.map((entry) =>
        Object.freeze({
          name: entry.name,
          issuer: entry.issuer,
          year: entry.year,
          providerSubmitted: true as const,
        })
      )
    ),
    portfolio: Object.freeze(
      provider.portfolio.map((entry) =>
        Object.freeze({
          title: entry.title,
          description: entry.description,
        })
      )
    ),
  })
}

export function projectEligibleProviderPublication(
  input: ProviderPublicProjectionInput,
  skillLabels: readonly string[]
): PublicMarketplaceProfileViewV1 | null {
  const projection = projectProviderPublicProfile(input)
  if (!projection) return null
  return projectProviderPublicDtoToMarketplaceProfile(
    mapProviderPublicProjectionToDto(projection),
    skillLabels
  )
}

/**
 * Development/test browse fixtures are public discovery records, not the
 * production provider publication authority. This adapter exists only so the
 * current visible contract uses the same renderer while production continues
 * to fail closed through the browse adapter.
 */
export function projectBrowseFixtureToMarketplaceProfile(
  provider: PublicProviderProfile
): PublicMarketplaceProfileViewV1 {
  return Object.freeze({
    displayName: provider.displayName,
    avatarUrl: null,
    publicHandle: provider.providerId,
    headline: provider.headline,
    about: provider.bio,
    categories: freezeStrings(provider.categoryLabels),
    skills: freezeStrings(provider.skillLabels),
    languages: freezeStrings(provider.languages),
    location: provider.location ?? null,
    deliveryMode: null,
    availabilitySummary: null,
    verifiedBadgeActive: false,
    workExperience: Object.freeze([]),
    education: Object.freeze([]),
    credentials: Object.freeze([]),
    portfolio: Object.freeze([]),
  })
}

const FORBIDDEN_RENDER_MODEL_KEYS = Object.freeze([
  "_id",
  "providerProfileId",
  "providerId",
  "ownerUserId",
  "userId",
  "auth0Subject",
  "email",
  "phone",
  "iban",
  "profileVersion",
] as const)

export function assertPublicMarketplaceProfilePrivacy(
  profile: PublicMarketplaceProfileViewV1
): void {
  const serialized = JSON.stringify(profile)
  for (const key of FORBIDDEN_RENDER_MODEL_KEYS) {
    if (new RegExp(`\\"${key}\\"\\s*:`).test(serialized)) {
      throw new TypeError(`Forbidden public marketplace profile field: ${key}`)
    }
  }
}
