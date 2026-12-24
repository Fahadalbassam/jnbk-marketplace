import {
  PROVIDER_LIMIT_POLICY_VERSION,
  type ResourceCountProjection,
  type TrustedVerificationTier,
  type VerificationTierProjection,
} from "@/lib/domain/providers/types"

export type ProviderLimitVector = Readonly<{
  activeGigs: number
  privateDraftGigs: number
  publicPortfolioItems: number
  experienceEntries: number
  educationEntries: number
  credentialEntries: number
  skills: number
  languages: number
}>

export const STANDARD_PROVIDER_LIMITS: ProviderLimitVector = Object.freeze({
  activeGigs: 2,
  privateDraftGigs: 1,
  publicPortfolioItems: 1,
  experienceEntries: 5,
  educationEntries: 5,
  credentialEntries: 5,
  skills: 20,
  languages: 10,
})

export const VERIFIED_PROVIDER_LIMITS: ProviderLimitVector = Object.freeze({
  activeGigs: 5,
  privateDraftGigs: 4,
  publicPortfolioItems: 5,
  experienceEntries: 5,
  educationEntries: 5,
  credentialEntries: 5,
  skills: 20,
  languages: 10,
})

export type ProviderLimitKey = keyof ProviderLimitVector

export type ProviderLimitEvaluation = Readonly<{
  policyVersion: typeof PROVIDER_LIMIT_POLICY_VERSION
  limits: ProviderLimitVector
  tierSource: TrustedVerificationTier
}>

export function resolveEffectiveVerificationTier(
  projection: VerificationTierProjection | null | undefined
): TrustedVerificationTier {
  if (!projection || projection.tier === "unknown" || projection.tier === "malformed") {
    return "standard"
  }
  if (
    projection.tier === "expired" ||
    projection.tier === "revoked" ||
    projection.tier === "standard"
  ) {
    return "standard"
  }
  if (projection.tier === "jnbk_verified_active") {
    return "jnbk_verified_active"
  }
  return "standard"
}

export function evaluateProviderLimits(
  tierProjection: VerificationTierProjection | null | undefined
): ProviderLimitEvaluation {
  const tierSource = resolveEffectiveVerificationTier(tierProjection)
  const limits =
    tierSource === "jnbk_verified_active"
      ? VERIFIED_PROVIDER_LIMITS
      : STANDARD_PROVIDER_LIMITS

  return Object.freeze({
    policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
    limits,
    tierSource,
  })
}

export type ProviderLimitCheckResult = Readonly<{
  allowed: boolean
  limitKey: ProviderLimitKey
  current: number
  maximum: number
}>

export function checkProviderLimit(
  limitKey: ProviderLimitKey,
  counts: ResourceCountProjection,
  tierProjection: VerificationTierProjection | null | undefined
): ProviderLimitCheckResult {
  const { limits } = evaluateProviderLimits(tierProjection)
  const current = counts[limitKey]
  const maximum = limits[limitKey]
  return Object.freeze({
    allowed: current < maximum,
    limitKey,
    current,
    maximum,
  })
}
