import type { ProviderPublicProjection } from "@/lib/domain/providers/public-projection"
import { CREDENTIAL_PUBLIC_TRUST_LABEL } from "@/lib/domain/providers/types"

export type ProviderPublicCredentialDto = Readonly<{
  name: string
  issuer: string | null
  year: number | null
  trustLabel: typeof CREDENTIAL_PUBLIC_TRUST_LABEL
}>

export type ProviderPublicPortfolioItemDto = Readonly<{
  title: string
  description: string | null
}>

export type ProviderPublicDto = Readonly<{
  publicHandle: string
  displayName: string
  avatarUrl: string | null
  publicTitle: string
  publicSummary: string
  categoryCodes: readonly string[]
  serviceTypeCodes: readonly string[]
  deliveryMode: "remote" | "on_site" | "hybrid"
  regionCode: string | null
  city: string | null
  serviceAreaSummary: string | null
  skillIds: readonly string[]
  languages: readonly string[]
  workExperience: ProviderPublicProjection["workExperience"]
  education: ProviderPublicProjection["education"]
  credentials: readonly ProviderPublicCredentialDto[]
  portfolio: readonly ProviderPublicPortfolioItemDto[]
  availabilitySummary: string
  profileVersion: number
  verifiedBadgeActive: boolean
}>

const FORBIDDEN_PUBLIC_DTO_KEYS = [
  "_id",
  "providerProfileId",
  "providerId",
  "ownerUserId",
  "userId",
  "auth0Subject",
] as const

export function mapProviderPublicProjectionToDto(
  projection: ProviderPublicProjection
): ProviderPublicDto {
  return Object.freeze({
    publicHandle: projection.publicHandle,
    displayName: projection.displayName,
    avatarUrl: projection.avatarUrl,
    publicTitle: projection.publicTitle,
    publicSummary: projection.publicSummary,
    categoryCodes: projection.categoryCodes,
    serviceTypeCodes: projection.serviceTypeCodes,
    deliveryMode: projection.deliveryMode,
    regionCode: projection.regionCode,
    city: projection.city,
    serviceAreaSummary: projection.serviceAreaSummary,
    skillIds: projection.skillIds,
    languages: projection.languages,
    workExperience: projection.workExperience,
    education: projection.education,
    credentials: projection.credentials,
    portfolio: projection.portfolio,
    availabilitySummary: projection.availabilitySummary,
    profileVersion: projection.profileVersion,
    verifiedBadgeActive: projection.verifiedBadgeActive,
  })
}

export function assertProviderPublicDtoPrivacy(dto: ProviderPublicDto): void {
  const record = dto as unknown as Record<string, unknown>
  for (const key of FORBIDDEN_PUBLIC_DTO_KEYS) {
    if (key in record) {
      throw new TypeError(`Forbidden public provider DTO field: ${key}`)
    }
  }
}
