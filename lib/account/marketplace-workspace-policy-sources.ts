import "server-only"

import { ACCOUNT_PRIMARY_PHONE_PURPOSE } from "@/lib/account/phone-verification/phone"
import {
  hasCurrentPhoneEvidence,
  type PhoneVerificationEvidence,
} from "@/lib/account/phone-verification/types"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import type { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import type { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import type { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import type { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import {
  mapProviderProfileOwnerProjectionToDomain,
  normalizeProviderProfileContentPatch,
} from "@/lib/db/repositories/provider-profile-document"
import type { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import { getCurrentProviderAgreementReadiness } from "@/lib/providers/agreement/readiness"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import type {
  AgreementAcceptanceProjection,
  OwnedProviderProfile,
  PhoneVerificationProjection,
  ProviderProfileContent,
  ProviderProfileState,
  RestrictionProjection,
} from "@/lib/domain/providers/types"

export const PROVIDER_POLICY_SOURCE_STATUSES = Object.freeze([
  "AVAILABLE",
  "NOT_IMPLEMENTED",
  "UNAVAILABLE",
  "INVALID",
] as const)

export type ProviderPolicySourceStatus =
  (typeof PROVIDER_POLICY_SOURCE_STATUSES)[number]

export type ProviderPolicySourceResult<T> =
  | Readonly<{ status: "AVAILABLE"; value: T }>
  | Readonly<{
      status: Exclude<ProviderPolicySourceStatus, "AVAILABLE">
    }>

export type ProviderPolicyReadContext = Readonly<{
  principal: Pick<JnbkPrincipal, "userId">
  repositoryContext: RepositoryContext
  evaluatedAt: Date
  /** Supplied only after the server resolves the owned provider candidate. */
  providerProfileId?: string
}>

export type ProviderProfileReadSource = Readonly<{
  readCurrent(
    input: ProviderPolicyReadContext
  ): Promise<ProviderPolicySourceResult<OwnedProviderProfile | null>>
}>

export type ProviderAgreementPolicySource = Readonly<{
  readCurrent(
    input: ProviderPolicyReadContext
  ): Promise<ProviderPolicySourceResult<AgreementAcceptanceProjection>>
}>

export type ProviderRestrictionPolicySource = Readonly<{
  readCurrent(
    input: ProviderPolicyReadContext
  ): Promise<ProviderPolicySourceResult<RestrictionProjection>>
}>

export type ProviderPhoneVerificationPolicySource = Readonly<{
  readCurrent(
    input: ProviderPolicyReadContext
  ): Promise<ProviderPolicySourceResult<PhoneVerificationProjection>>
}>

export type ProviderFirstPrivateGigPolicySource = Readonly<{
  readCurrent(
    input: ProviderPolicyReadContext &
      Readonly<{ profile: OwnedProviderProfile }>
  ): Promise<ProviderPolicySourceResult<Readonly<{ present: boolean }>>>
}>

const SOURCE_NOT_IMPLEMENTED = Object.freeze({
  status: "NOT_IMPLEMENTED",
} as const)

export function providerPolicySourceAvailable<T>(
  value: T
): ProviderPolicySourceResult<T> {
  return Object.freeze({ status: "AVAILABLE", value })
}

export function providerPolicySourceFailure(
  status: Exclude<ProviderPolicySourceStatus, "AVAILABLE">
): ProviderPolicySourceResult<never> {
  return Object.freeze({ status })
}

export const PROVIDER_AGREEMENT_POLICY_SOURCE_NOT_IMPLEMENTED = Object.freeze({
  readCurrent: async () => SOURCE_NOT_IMPLEMENTED,
} satisfies ProviderAgreementPolicySource)

export function createProviderAgreementRepositorySource(
  repositories: Readonly<{
    versions: Pick<ProviderAgreementVersionRepository, "findCurrent">
    acceptances: Pick<ProviderAgreementAcceptanceRepository, "findExact">
  }>
): ProviderAgreementPolicySource {
  return Object.freeze({
    async readCurrent(input) {
      if (!input.providerProfileId) {
        return providerPolicySourceFailure("INVALID")
      }

      let readiness
      try {
        readiness = await getCurrentProviderAgreementReadiness(
          {
            ownerUserId: input.principal.userId,
            providerCandidateId: input.providerProfileId,
            repositoryContext: input.repositoryContext,
            evaluatedAt: input.evaluatedAt,
          },
          repositories
        )
      } catch {
        return providerPolicySourceFailure("UNAVAILABLE")
      }

      if (!readiness.ok) {
        return providerPolicySourceFailure(
          readiness.code === "DATA_INTEGRITY_FAILURE"
            ? "INVALID"
            : "UNAVAILABLE"
        )
      }

      return providerPolicySourceAvailable(
        Object.freeze({
          allRequiredAccepted: readiness.value.state === "CURRENT_ACCEPTED",
          currentStatus: readiness.value.state,
        })
      )
    },
  })
}

export const PROVIDER_RESTRICTION_POLICY_SOURCE_NOT_IMPLEMENTED = Object.freeze({
  readCurrent: async () => SOURCE_NOT_IMPLEMENTED,
} satisfies ProviderRestrictionPolicySource)

const PROVIDER_PROFILE_STATES = new Set<ProviderProfileState>([
  "draft",
  "active",
  "restricted",
  "archived",
])

const PROVIDER_PROFILE_CONTENT_KEYS = Object.freeze([
  "providerType",
  "categoryCodes",
  "serviceTypeScopes",
  "deliveryMode",
  "regionCode",
  "city",
  "serviceAreaSummary",
  "publicTitle",
  "publicSummary",
  "skills",
  "languages",
  "workExperience",
  "education",
  "credentials",
  "portfolio",
  "availabilitySummary",
] as const satisfies readonly (keyof ProviderProfileContent)[])

const NULLABLE_PROVIDER_PROFILE_CONTENT_KEYS = Object.freeze([
  "regionCode",
  "city",
  "serviceAreaSummary",
  "publicTitle",
  "publicSummary",
  "availabilitySummary",
] as const satisfies readonly (keyof ProviderProfileContent)[])

export function isProviderProfileContentProjection(
  value: unknown
): value is ProviderProfileContent {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }
  const content = value as Record<string, unknown>
  const keys = Object.keys(content)
  if (
    keys.length !== PROVIDER_PROFILE_CONTENT_KEYS.length ||
    !PROVIDER_PROFILE_CONTENT_KEYS.every((key) => key in content)
  ) {
    return false
  }
  if (
    content.providerType !== null &&
    content.providerType !== "individual" &&
    content.providerType !== "business"
  ) {
    return false
  }
  if (
    content.deliveryMode !== null &&
    content.deliveryMode !== "remote" &&
    content.deliveryMode !== "on_site" &&
    content.deliveryMode !== "hybrid"
  ) {
    return false
  }
  if (
    NULLABLE_PROVIDER_PROFILE_CONTENT_KEYS.some(
      (key) => content[key] !== null && typeof content[key] !== "string"
    )
  ) {
    return false
  }

  try {
    normalizeProviderProfileContentPatch(
      value as unknown as Parameters<
        typeof normalizeProviderProfileContentPatch
      >[0]
    )
    return true
  } catch {
    return false
  }
}

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function isCurrentPhoneEvidenceShape(
  value: unknown,
  expectedOwnerUserId: JnbkPrincipal["userId"],
  evaluatedAt: Date
): value is PhoneVerificationEvidence {
  if (typeof value !== "object" || value === null) return false
  const evidence = value as Partial<PhoneVerificationEvidence>
  const credentialBinding = evidence.credentialBinding
  if (
    typeof evidence.evidenceId !== "string" ||
    evidence.evidenceId.length === 0 ||
    typeof evidence.challengeId !== "string" ||
    evidence.challengeId.length === 0 ||
    typeof evidence.canonicalPhoneDigest !== "string" ||
    evidence.canonicalPhoneDigest.length === 0 ||
    typeof evidence.maskedPhone !== "string" ||
    evidence.maskedPhone.length === 0 ||
    !isValidDate(evidence.verifiedAt) ||
    evidence.verifiedAt.getTime() > evaluatedAt.getTime() ||
    typeof evidence.version !== "number" ||
    !Number.isSafeInteger(evidence.version) ||
    evidence.version < 1 ||
    typeof credentialBinding !== "object" ||
    credentialBinding === null ||
    (credentialBinding.type !== "WEB_SESSION" &&
      credentialBinding.type !== "MOBILE_DEVICE_SESSION") ||
    typeof credentialBinding.referenceDigest !== "string" ||
    credentialBinding.referenceDigest.length === 0 ||
    (evidence.expiresAt !== undefined && !isValidDate(evidence.expiresAt)) ||
    (evidence.purgeAfter !== undefined && !isValidDate(evidence.purgeAfter)) ||
    evidence.supersededAt !== undefined ||
    evidence.revokedAt !== undefined ||
    (evidence.providerReferenceDigest !== undefined &&
      (typeof evidence.providerReferenceDigest !== "string" ||
        evidence.providerReferenceDigest.length === 0))
  ) {
    return false
  }

  try {
    return hasCurrentPhoneEvidence(value as PhoneVerificationEvidence, {
      ownerUserId: expectedOwnerUserId,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      canonicalPhoneDigest: evidence.canonicalPhoneDigest,
      now: evaluatedAt,
    })
  } catch {
    return false
  }
}

function isMappedOwnedProviderProfile(
  value: unknown,
  expectedOwnerUserId: string
): value is OwnedProviderProfile {
  if (typeof value !== "object" || value === null) return false
  const profile = value as Partial<OwnedProviderProfile>
  return (
    profile.ownerUserId === expectedOwnerUserId &&
    typeof profile.providerProfileId === "string" &&
    PROVIDER_PROFILE_STATES.has(profile.state as ProviderProfileState) &&
    typeof profile.publicVisibility === "boolean" &&
    typeof profile.version === "number" &&
    Number.isSafeInteger(profile.version) &&
    profile.version >= 1 &&
    isProviderProfileContentProjection(profile.content)
  )
}

export function createProviderProfileRepositorySource(
  repository: Pick<ProviderProfileRepository, "findByOwner">
): ProviderProfileReadSource {
  return Object.freeze({
    async readCurrent(input) {
      let result
      try {
        result = await repository.findByOwner(input.repositoryContext, {
          ownerUserId: input.principal.userId,
        })
      } catch {
        return providerPolicySourceFailure("UNAVAILABLE")
      }

      if (!result.ok) {
        return providerPolicySourceFailure(
          result.code === "VALIDATION_FAILED" ? "INVALID" : "UNAVAILABLE"
        )
      }
      if (result.value === null) {
        return providerPolicySourceAvailable(null)
      }

      try {
        const mapped = mapProviderProfileOwnerProjectionToDomain(result.value)
        if (!isProviderProfileContentProjection(mapped.content)) {
          return providerPolicySourceFailure("INVALID")
        }
        const content = normalizeProviderProfileContentPatch(
          mapped.content
        ) as ProviderProfileContent
        const profile = Object.freeze({
          ...mapped,
          providerProfileId: parseProviderProfileId(mapped.providerProfileId),
          content: Object.freeze(content),
        })
        return isMappedOwnedProviderProfile(profile, input.principal.userId)
          ? providerPolicySourceAvailable(profile)
          : providerPolicySourceFailure("INVALID")
      } catch {
        return providerPolicySourceFailure("INVALID")
      }
    },
  })
}

/**
 * A missing restriction record is never treated as a clear baseline: this
 * source reports UNAVAILABLE (fail closed) rather than fabricating
 * false/false/false when no record exists for the owner.
 */
export function createProviderRestrictionRepositorySource(
  repository: Pick<ProviderRestrictionRepository, "findByOwner">
): ProviderRestrictionPolicySource {
  return Object.freeze({
    async readCurrent(input) {
      let result
      try {
        result = await repository.findByOwner(
          input.repositoryContext,
          input.principal.userId
        )
      } catch {
        return providerPolicySourceFailure("UNAVAILABLE")
      }

      if (!result.ok) {
        return providerPolicySourceFailure(
          result.code === "VALIDATION_FAILED" ? "INVALID" : "UNAVAILABLE"
        )
      }
      if (result.value === null) {
        return providerPolicySourceFailure("UNAVAILABLE")
      }
      if (result.value.ownerUserId !== input.principal.userId) {
        return providerPolicySourceFailure("INVALID")
      }

      return providerPolicySourceAvailable(
        Object.freeze({
          providerActivityBlocked: result.value.providerActivityBlocked,
          publicationBlocked: result.value.publicationBlocked,
          publicProfileBlocked: result.value.publicProfileBlocked,
        })
      )
    },
  })
}

export function createProviderPhoneVerificationRepositorySource(
  repository: Pick<
    PhoneVerificationEvidenceRepository,
    "findCurrentByOwnerPurpose"
  >
): ProviderPhoneVerificationPolicySource {
  return Object.freeze({
    async readCurrent(input) {
      let result
      try {
        result = await repository.findCurrentByOwnerPurpose(
          input.repositoryContext,
          {
            ownerUserId: input.principal.userId,
            purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
            now: input.evaluatedAt,
          }
        )
      } catch {
        return providerPolicySourceFailure("UNAVAILABLE")
      }

      if (!result.ok) {
        return providerPolicySourceFailure(
          result.code === "VALIDATION_FAILED" ? "INVALID" : "UNAVAILABLE"
        )
      }
      if (result.value === null) {
        return providerPolicySourceAvailable(Object.freeze({ verified: false }))
      }
      if (
        !isCurrentPhoneEvidenceShape(
          result.value,
          input.principal.userId,
          input.evaluatedAt
        )
      ) {
        return providerPolicySourceFailure("INVALID")
      }

      return providerPolicySourceAvailable(Object.freeze({ verified: true }))
    },
  })
}

export function createFirstPrivateGigRepositorySource(
  repository: Pick<ServiceGigRepository, "listOwnedHeads">
): ProviderFirstPrivateGigPolicySource {
  return Object.freeze({
    async readCurrent(input) {
      let result
      try {
        result = await repository.listOwnedHeads(input.repositoryContext, {
          scope: {
            ownerUserId: input.principal.userId,
            providerProfileId: input.profile.providerProfileId,
          },
          draftState: "DRAFT",
          limit: 1,
        })
      } catch {
        return providerPolicySourceFailure("UNAVAILABLE")
      }

      if (!result.ok) {
        return providerPolicySourceFailure(
          result.code === "VALIDATION_FAILED" ? "INVALID" : "UNAVAILABLE"
        )
      }
      if (!Array.isArray(result.value)) {
        return providerPolicySourceFailure("INVALID")
      }
      if (
        result.value.some(
          (gig) =>
            gig.ownerUserId !== input.principal.userId ||
            gig.providerProfileId !== input.profile.providerProfileId ||
            gig.draftState !== "DRAFT"
        )
      ) {
        return providerPolicySourceFailure("INVALID")
      }

      return providerPolicySourceAvailable(
        Object.freeze({ present: result.value.length > 0 })
      )
    },
  })
}
