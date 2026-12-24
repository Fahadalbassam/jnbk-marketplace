export type ProviderProfileId = string & { readonly __brand: "ProviderProfileId" }
export type ProviderPublicHandle = string & {
  readonly __brand: "ProviderPublicHandle"
}

export const PROVIDER_CAPABILITY_CODES = [
  "services.provider",
  "service.publish",
] as const

export type ProviderCapabilityCode = (typeof PROVIDER_CAPABILITY_CODES)[number]

export type ProviderProfileState =
  | "draft"
  | "active"
  | "restricted"
  | "archived"

export type ProviderType = "individual" | "business"

export type DeliveryMode = "remote" | "on_site" | "hybrid"

export type ProviderOnboardingStep =
  | "introduction"
  | "individual_business"
  | "category_service_type"
  | "delivery_location"
  | "public_title_summary"
  | "skills_languages"
  | "work_experience"
  | "education"
  | "credentials"
  | "portfolio"
  | "availability"
  | "first_private_gig_draft"
  | "phone_verification"
  | "terms_declarations"
  | "server_readiness"

export type ProviderReadinessReasonCode =
  | "ACCOUNT_NOT_ENABLED"
  | "PROFILE_NOT_FOUND"
  | "PROFILE_OWNERSHIP_MISMATCH"
  | "PROFILE_ARCHIVED"
  | "PROFILE_RESTRICTED"
  | "PROFILE_STATE_DENIED"
  | "PROFILE_NOT_ACTIVE"
  | "PHONE_NOT_VERIFIED"
  | "AGREEMENTS_INCOMPLETE"
  | "PROFILE_INCOMPLETE"
  | "FIRST_DRAFT_MISSING"
  | "PUBLICATION_RESTRICTED"
  | "PUBLIC_PROFILE_RESTRICTED"
  | "CAPABILITY_UNREGISTERED"

export type ProviderReadinessReason = Readonly<{
  code: ProviderReadinessReasonCode
}>

/**
 * Canonical published Services taxonomy skill id. Localized labels are resolved
 * from the published taxonomy at read time and are never persisted.
 */
export type ProviderSkill = Readonly<{
  skillId: string
}>

/**
 * Canonical published service-type selection for one selected provider category.
 *
 * Values are group-scoped, and the same value key can exist in more than one
 * group, so category and group ownership are both retained. Only canonical keys
 * are persisted; localized labels and release identity are resolved at read time.
 */
export type ProviderServiceTypeScope = Readonly<{
  categoryKey: string
  groupKey: string
  valueKeys: readonly string[]
}>

export type ProviderLanguage = Readonly<{
  code: string
}>

export type WorkExperienceEntry = Readonly<{
  title: string
  organization: string
  startYear: number
  endYear?: number
}>

export type EducationEntry = Readonly<{
  institution: string
  degree?: string
  year?: number
}>

export type CredentialEntry = Readonly<{
  name: string
  issuer?: string
  year?: number
}>

export type PortfolioItem = Readonly<{
  title: string
  description?: string
  showcasePublicly: boolean
}>

export type ProviderProfileContent = Readonly<{
  providerType: ProviderType | null
  categoryCodes: readonly string[]
  serviceTypeScopes: readonly ProviderServiceTypeScope[]
  deliveryMode: DeliveryMode | null
  regionCode: string | null
  city: string | null
  serviceAreaSummary: string | null
  publicTitle: string | null
  publicSummary: string | null
  skills: readonly ProviderSkill[]
  languages: readonly ProviderLanguage[]
  workExperience: readonly WorkExperienceEntry[]
  education: readonly EducationEntry[]
  credentials: readonly CredentialEntry[]
  portfolio: readonly PortfolioItem[]
  availabilitySummary: string | null
}>

export type OwnedProviderProfile = Readonly<{
  providerProfileId: ProviderProfileId
  ownerUserId: string
  state: ProviderProfileState
  publicHandle: ProviderPublicHandle | null
  publicVisibility: boolean
  content: ProviderProfileContent
  version: number
}>

export type AccountStateProjection =
  | "pending"
  | "enabled"
  | "restricted"
  | "suspended"
  | "deletion_pending"
  | "deleted"

export type PhoneVerificationProjection = Readonly<{
  verified: boolean
}>

export type AgreementAcceptanceProjection = Readonly<{
  allRequiredAccepted: boolean
  missingAgreementCodes?: readonly string[]
  currentStatus?:
    "CURRENT_ACCEPTED" | "CURRENT_NOT_ACCEPTED" | "NO_CURRENT_AGREEMENT"
}>

export type RestrictionProjection = Readonly<{
  providerActivityBlocked: boolean
  publicationBlocked: boolean
  publicProfileBlocked: boolean
}>

export type TrustedVerificationTier =
  | "standard"
  | "jnbk_verified_active"
  | "unknown"
  | "expired"
  | "revoked"
  | "malformed"

export type VerificationTierProjection = Readonly<{
  tier: TrustedVerificationTier
}>

export type ResourceCountProjection = Readonly<{
  activeGigs: number
  privateDraftGigs: number
  publicPortfolioItems: number
  experienceEntries: number
  educationEntries: number
  credentialEntries: number
  skills: number
  languages: number
}>

declare const providerActivationProofBrand: unique symbol

/**
 * Opaque command-local activation proof. Only `buildProviderActivationReadinessProof`
 * may construct a trusted value; object literals and deserialized JSON cannot
 * satisfy this type without an explicit unsafe cast, and unsafe casts still fail
 * the private WeakSet runtime authority in `provider-readiness.ts`.
 */
export type ProviderActivationReadinessProof = Readonly<{
  readonly [providerActivationProofBrand]: true
  providerProfileId: ProviderProfileId
  ownerUserId: string
  expectedProfileVersion: number
  evaluatorVersion: typeof PROVIDER_READINESS_EVALUATOR_VERSION
  evaluatedAt: Date
}>

export type ProviderStateTransitionAuditIntent = Readonly<{
  actorPrincipalId: string
  targetOwnerUserId: string
  providerProfileId: ProviderProfileId
  priorState: ProviderProfileState
  nextState: ProviderProfileState
  priorVersion: number
  resultVersion: number
  reasonCode: string
  evaluatorVersion: string | null
  requestId: string
  correlationId: string
  timestamp: Date
}>

export type ActiveCapabilityGrant = Readonly<{
  capabilityCode: string
  scopeType: string
  scopeId: string | null
  status: "active"
  effectiveFrom: Date
  effectiveUntil: Date | null
}>

export type ActiveRoleAssignment = Readonly<{
  roleCode: string
  scopeType: string
  scopeId: string | null
  status: "active"
  effectiveFrom: Date
  effectiveUntil: Date | null
}>

export const PROVIDER_READINESS_EVALUATOR_VERSION =
  "provider-readiness-v2" as const
export const PROVIDER_CAPABILITY_EVALUATOR_VERSION =
  "provider-capability-v2" as const
export const PROVIDER_LIMIT_POLICY_VERSION = "provider-limits-v1" as const

export const CREDENTIAL_PUBLIC_TRUST_LABEL =
  "PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK" as const
