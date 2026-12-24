/**
 * Runtime imports here land in the public provider page's governed static import
 * closure, so this module stays free of taxonomy authority and of the
 * taxonomy-aware readiness evaluator. The owner-side projection that needs both
 * lives in `lib/providers/onboarding/private-projection.ts`.
 */
import type { evaluateProviderReadiness } from "@/lib/domain/providers/provider-readiness"
import type { evaluateProviderLimits } from "@/lib/domain/providers/provider-limits"
import {
  isAccountStateEligibleForPublicProjection,
  isProfileContentCompleteForPublication,
  parseProviderPublicHandle,
} from "@/lib/domain/providers/provider-profile"
import {
  CREDENTIAL_PUBLIC_TRUST_LABEL,
  type AccountStateProjection,
  type EducationEntry,
  type OwnedProviderProfile,
  type ProviderProfileContent,
  type ProviderPublicHandle,
  type ProviderServiceTypeScope,
  type RestrictionProjection,
  type ResourceCountProjection,
  type VerificationTierProjection,
  type WorkExperienceEntry,
} from "@/lib/domain/providers/types"
import { toSafeProfileDisplayName } from "@/lib/profile/display-name"

export type PublicDisplayProjection = Readonly<{
  displayName: string
  avatarUrl: string | null
}>

export type PublicCredentialProjection = Readonly<{
  name: string
  issuer: string | null
  year: number | null
  trustLabel: typeof CREDENTIAL_PUBLIC_TRUST_LABEL
}>

export type PublicWorkExperienceProjection = Readonly<{
  title: string
  organization: string
  startYear: number
  endYear?: number
}>

export type PublicEducationProjection = Readonly<{
  institution: string
  degree?: string
  year?: number
}>

export type ProviderPublicProjectionInput = Readonly<{
  accountState: AccountStateProjection
  profile: OwnedProviderProfile
  display: PublicDisplayProjection
  verificationTier: VerificationTierProjection | null
  restrictions: RestrictionProjection
}>

export type ProviderPublicProjection = Readonly<{
  publicHandle: string
  displayName: string
  avatarUrl: string | null
  publicTitle: string
  publicSummary: string
  categoryCodes: readonly string[]
  serviceTypeCodes: readonly string[]
  deliveryMode: NonNullable<ProviderProfileContent["deliveryMode"]>
  regionCode: string | null
  city: string | null
  serviceAreaSummary: string | null
  skillIds: readonly string[]
  languages: readonly string[]
  workExperience: readonly PublicWorkExperienceProjection[]
  education: readonly PublicEducationProjection[]
  credentials: readonly PublicCredentialProjection[]
  portfolio: readonly Readonly<{
    title: string
    description: string | null
  }>[]
  availabilitySummary: string
  profileVersion: number
  verifiedBadgeActive: boolean
}>

export type ProviderPrivateOwnerProjection = Readonly<{
  providerProfileId: string
  state: OwnedProviderProfile["state"]
  publicVisibility: boolean
  readiness: ReturnType<typeof evaluateProviderReadiness>
  phoneVerified: boolean
  agreementsAccepted: boolean
  resourceCounts: ResourceCountProjection
  limits: ReturnType<typeof evaluateProviderLimits>
  restrictionStatus: Readonly<{
    providerActivityBlocked: boolean
    publicationBlocked: boolean
    publicProfileBlocked: boolean
  }>
  content: ProviderProfileContent
  version: number
}>

const PUBLIC_PROJECTION_ALLOWED_ROOT_KEYS = new Set([
  "publicHandle",
  "displayName",
  "avatarUrl",
  "publicTitle",
  "publicSummary",
  "categoryCodes",
  "serviceTypeCodes",
  "deliveryMode",
  "regionCode",
  "city",
  "serviceAreaSummary",
  "skillIds",
  "languages",
  "workExperience",
  "education",
  "credentials",
  "portfolio",
  "availabilitySummary",
  "profileVersion",
  "verifiedBadgeActive",
])

const FORBIDDEN_PUBLIC_KEYS = new Set([
  "_id",
  "providerId",
  "providerProfileId",
  "userId",
  "ownerUserId",
  "email",
  "phone",
  "iban",
  "auth0Subject",
  "roleAssignments",
  "capabilityGrants",
  "readinessEvidence",
  "agreementRecords",
  "riskScore",
  "uploadKeys",
  "internalRestrictionEvidence",
  "rawFile",
  "storageKey",
])

function projectWorkExperience(
  entries: readonly WorkExperienceEntry[]
): readonly PublicWorkExperienceProjection[] {
  return Object.freeze(
    entries.map((entry) =>
      Object.freeze({
        title: entry.title,
        organization: entry.organization,
        startYear: entry.startYear,
        ...(entry.endYear !== undefined ? { endYear: entry.endYear } : {}),
      })
    )
  )
}

function projectEducation(
  entries: readonly EducationEntry[]
): readonly PublicEducationProjection[] {
  return Object.freeze(
    entries.map((entry) =>
      Object.freeze({
        institution: entry.institution,
        ...(entry.degree !== undefined ? { degree: entry.degree } : {}),
        ...(entry.year !== undefined ? { year: entry.year } : {}),
      })
    )
  )
}

function resolveCanonicalPublicHandle(
  handle: string | null
): ProviderPublicHandle | null {
  if (!handle) return null
  try {
    return parseProviderPublicHandle(handle)
  } catch {
    return null
  }
}

function hasNonBlankText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0
}

export function canProjectProviderPublicly(
  input: ProviderPublicProjectionInput
): boolean {
  if (!isAccountStateEligibleForPublicProjection(input.accountState)) {
    return false
  }
  if (input.profile.state !== "active") return false
  if (!input.profile.publicVisibility) return false
  if (input.restrictions.publicProfileBlocked) return false
  if (!toSafeProfileDisplayName(input.display.displayName)) return false
  if (!resolveCanonicalPublicHandle(input.profile.publicHandle)) return false
  if (!isProfileContentCompleteForPublication(input.profile.content)) return false

  const { content } = input.profile
  if (!hasNonBlankText(content.publicTitle) || !hasNonBlankText(content.publicSummary)) {
    return false
  }
  if (!content.deliveryMode) return false
  if (!hasNonBlankText(content.availabilitySummary)) return false
  if (content.categoryCodes.length < 1) return false

  return true
}

/**
 * The public surface keeps its existing flat shape: canonical value keys only,
 * deduplicated and deterministically ordered. Group ownership stays private
 * because publishing it would widen the public contract.
 */
function projectPublicServiceTypeCodes(
  scopes: readonly ProviderServiceTypeScope[]
): readonly string[] {
  const codes = new Set<string>()
  for (const scope of scopes) {
    for (const valueKey of scope.valueKeys) {
      codes.add(valueKey)
    }
  }
  return Object.freeze(
    [...codes].sort((left, right) => (left === right ? 0 : left < right ? -1 : 1))
  )
}

export function projectProviderPublicProfile(
  input: ProviderPublicProjectionInput
): ProviderPublicProjection | null {
  if (!canProjectProviderPublicly(input)) {
    return null
  }

  const { profile, display, verificationTier } = input
  const displayName = toSafeProfileDisplayName(display.displayName)
  if (!displayName) return null
  const handle = resolveCanonicalPublicHandle(profile.publicHandle)
  if (!handle) return null

  const { content } = profile
  const deliveryMode = content.deliveryMode
  const publicTitle = content.publicTitle?.trim()
  const publicSummary = content.publicSummary?.trim()
  const availabilitySummary = content.availabilitySummary?.trim()
  if (
    !deliveryMode ||
    !publicTitle ||
    !publicSummary ||
    !availabilitySummary
  ) {
    return null
  }

  const publicPortfolio = Object.freeze(
    content.portfolio
      .filter((item) => item.showcasePublicly)
      .map((item) =>
        Object.freeze({
          title: item.title,
          description: item.description ?? null,
        })
      )
  )

  const credentials = Object.freeze(
    content.credentials.map((entry) =>
      Object.freeze({
        name: entry.name,
        issuer: entry.issuer ?? null,
        year: entry.year ?? null,
        trustLabel: CREDENTIAL_PUBLIC_TRUST_LABEL,
      })
    )
  )

  const tier = verificationTier?.tier ?? "standard"
  const verifiedBadgeActive = tier === "jnbk_verified_active"

  return Object.freeze({
    publicHandle: handle,
    displayName,
    avatarUrl: display.avatarUrl,
    publicTitle,
    publicSummary,
    categoryCodes: Object.freeze([...content.categoryCodes]),
    serviceTypeCodes: projectPublicServiceTypeCodes(content.serviceTypeScopes),
    deliveryMode,
    regionCode: content.regionCode,
    city: content.city,
    serviceAreaSummary: content.serviceAreaSummary,
    skillIds: Object.freeze(content.skills.map((skill) => skill.skillId)),
    languages: Object.freeze(content.languages.map((language) => language.code)),
    workExperience: projectWorkExperience(content.workExperience),
    education: projectEducation(content.education),
    credentials,
    portfolio: publicPortfolio,
    availabilitySummary,
    profileVersion: profile.version,
    verifiedBadgeActive,
  })
}

export function assertPublicProjectionAllowlist(
  value: Record<string, unknown>
): void {
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_PUBLIC_KEYS.has(key)) {
      throw new TypeError(`Forbidden public projection field: ${key}`)
    }
    if (!PUBLIC_PROJECTION_ALLOWED_ROOT_KEYS.has(key)) {
      throw new TypeError(`Unexpected public projection field: ${key}`)
    }
  }
}
