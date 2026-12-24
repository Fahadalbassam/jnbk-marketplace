import "server-only"

import {
  createProviderRestrictionRepositorySource,
  type ProviderRestrictionPolicySource,
} from "@/lib/account/marketplace-workspace-policy-sources"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import {
  normalizeProviderProfileContentPatch,
  PROVIDER_PROFILE_TEXT_LIMITS,
  resolvePersistedProviderServiceTypeScopes,
  type ProviderProfileContentPatch,
  type ProviderProfileOwnerProjection,
} from "@/lib/db/repositories/provider-profile-document"
import type { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import type { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import type { ProviderServiceTypeScope } from "@/lib/domain/providers/types"
import type { Locale } from "@/lib/i18n/locales"
import {
  validateProviderLanguages,
  validateProviderSkills,
} from "@/lib/providers/governed-input"
import {
  type ProviderCoreMutationFailureCode,
  type ProviderCoreMutationResult,
} from "@/lib/providers/onboarding/core-mutations"
import {
  projectProviderActiveProfileEditorV1,
  type ProviderActiveProfileEditorV1,
} from "@/lib/providers/profile/private-projection"

const PROVIDER_WORKSPACE_CAPABILITY = "services.provider"

/** Active writes against publicly visible profiles remain fail-closed until P2D3. */
export const ACTIVE_PUBLIC_PROFILE_EDIT_DEFERRED_TO_P2D3 =
  "PUBLIC_PROFILE_EDIT_DEFERRED" as const

export type ProviderActiveProfileMutationDto = Readonly<{
  profileVersion: number
  profileState: "ACTIVE"
  publicVisibility: boolean
}>

export type ProviderActiveProfileReadResult =
  | Readonly<{ ok: true; value: ProviderActiveProfileEditorV1 }>
  | Readonly<{ ok: false; code: ProviderCoreMutationFailureCode }>

export type ProviderActiveProfileMutationContext = Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
  locale: Locale
}>

export type ProviderActiveProfileMutationDependencies = Readonly<{
  providerProfiles: Pick<
    ProviderProfileRepository,
    "findByOwner" | "updateByOwner"
  >
  providerRestrictions: ProviderRestrictionPolicySource
  capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  now: () => Date
}>

export type ProviderProfessionalProfileCommandInput = Readonly<{
  expectedVersion: number
  publicTitle: unknown
  publicSummary: unknown
  skillIds: readonly unknown[]
  languageCodes: readonly unknown[]
}>

export type ProviderBackgroundCommandInput = Readonly<{
  expectedVersion: number
  workExperience: unknown
  education: unknown
  credentials: unknown
  portfolio: unknown
}>

export type ProviderAvailabilityCommandInput = Readonly<{
  expectedVersion: number
  availabilitySummary: unknown
}>

export function createProviderActiveProfileMutationDependencies(
  repositories: Readonly<{
    providerProfiles: Pick<
      ProviderProfileRepository,
      "findByOwner" | "updateByOwner"
    >
    providerRestrictions: Pick<ProviderRestrictionRepository, "findByOwner">
    capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  }>,
  now: () => Date = () => new Date()
): ProviderActiveProfileMutationDependencies {
  return Object.freeze({
    providerProfiles: repositories.providerProfiles,
    providerRestrictions: createProviderRestrictionRepositorySource(
      repositories.providerRestrictions
    ),
    capabilityGrants: repositories.capabilityGrants,
    now,
  })
}

function failure(
  code: ProviderCoreMutationFailureCode
): ProviderCoreMutationResult<never> {
  return Object.freeze({ ok: false, code })
}

function boundedText(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null
  const normalized = value.trim().normalize("NFC")
  return normalized.length >= 1 && normalized.length <= maximum
    ? normalized
    : null
}

type AuthorizedActiveProfile = Readonly<{
  profile: ProviderProfileOwnerProjection
  persistedServiceTypeScopes: readonly ProviderServiceTypeScope[]
}>

async function authorizeActiveProfileReadOrMutation(
  context: ProviderActiveProfileMutationContext,
  expectedVersion: number | null,
  dependencies: ProviderActiveProfileMutationDependencies
): Promise<ProviderCoreMutationResult<AuthorizedActiveProfile>> {
  if (context.principal.accountState !== "enabled") {
    return failure("ACCOUNT_STATE_DENIED")
  }
  if (context.repositoryContext.actorUserId !== context.principal.userId) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (
    expectedVersion !== null &&
    (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
  ) {
    return failure("VALIDATION_FAILED")
  }

  let evaluatedAt: Date
  try {
    evaluatedAt = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!(evaluatedAt instanceof Date) || !Number.isFinite(evaluatedAt.getTime())) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }

  let grant
  try {
    grant = await dependencies.capabilityGrants.findActiveByScope(
      context.repositoryContext,
      {
        userId: context.principal.userId,
        capabilityCode: PROVIDER_WORKSPACE_CAPABILITY,
        scopeType: MARKETPLACE_ACCOUNT_SCOPE.scopeType,
        scopeId: MARKETPLACE_ACCOUNT_SCOPE.scopeId,
      },
      evaluatedAt
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!grant.ok) return failure("DEPENDENCY_UNAVAILABLE")
  if (
    grant.value === null ||
    grant.value.userId !== context.principal.userId ||
    grant.value.capabilityCode !== PROVIDER_WORKSPACE_CAPABILITY ||
    grant.value.status !== "active" ||
    grant.value.scopeType !== MARKETPLACE_ACCOUNT_SCOPE.scopeType ||
    grant.value.scopeId !== MARKETPLACE_ACCOUNT_SCOPE.scopeId
  ) {
    return failure("CAPABILITY_DENIED")
  }

  let profileResult
  try {
    profileResult = await dependencies.providerProfiles.findByOwner(
      context.repositoryContext,
      { ownerUserId: context.principal.userId }
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!profileResult.ok) return failure("DEPENDENCY_UNAVAILABLE")

  const profile = profileResult.value
  if (profile === null || profile.userId !== context.principal.userId) {
    return failure("PROFILE_NOT_FOUND")
  }
  if (profile.state !== "active") {
    return failure("PROFILE_STATE_INVALID")
  }
  if (expectedVersion !== null && profile.version !== expectedVersion) {
    return failure("VERSION_CONFLICT")
  }
  if (expectedVersion !== null && profile.publicVisibility === true) {
    return failure(ACTIVE_PUBLIC_PROFILE_EDIT_DEFERRED_TO_P2D3)
  }

  let restriction
  try {
    restriction = await dependencies.providerRestrictions.readCurrent({
      principal: context.principal,
      repositoryContext: context.repositoryContext,
      evaluatedAt,
    })
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (restriction.status !== "AVAILABLE") {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (restriction.value.providerActivityBlocked) {
    return failure("RESTRICTION_BLOCKED")
  }

  let persistedServiceTypeScopes: readonly ProviderServiceTypeScope[]
  try {
    persistedServiceTypeScopes = resolvePersistedProviderServiceTypeScopes(profile)
  } catch {
    return failure("DATA_INTEGRITY_FAILURE")
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({ profile, persistedServiceTypeScopes }),
  })
}

async function applyActiveProfileContentPatch(
  context: ProviderActiveProfileMutationContext,
  expectedVersion: number,
  patch: ProviderProfileContentPatch,
  priorPublicVisibility: boolean,
  priorPublicHandle: string | null,
  priorState: ProviderProfileOwnerProjection["state"],
  dependencies: ProviderActiveProfileMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderActiveProfileMutationDto>> {
  let updated
  try {
    updated = await dependencies.providerProfiles.updateByOwner(
      context.repositoryContext,
      { ownerUserId: context.principal.userId },
      expectedVersion,
      patch
    )
  } catch {
    return failure("DATA_INTEGRITY_FAILURE")
  }

  if (!updated.ok) {
    return updated.code === "VERSION_CONFLICT"
      ? failure("VERSION_CONFLICT")
      : failure("DEPENDENCY_UNAVAILABLE")
  }

  const profile = updated.value
  if (
    profile.userId !== context.principal.userId ||
    profile.state !== "active" ||
    profile.state !== priorState ||
    profile.publicVisibility !== priorPublicVisibility ||
    profile.publicHandle !== priorPublicHandle ||
    profile.version !== expectedVersion + 1
  ) {
    return failure("DATA_INTEGRITY_FAILURE")
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      profileVersion: profile.version,
      profileState: "ACTIVE" as const,
      publicVisibility: profile.publicVisibility,
    }),
  })
}

function tryNormalizeContentPatch(
  patch: ProviderProfileContentPatch
): ProviderProfileContentPatch | null {
  try {
    return normalizeProviderProfileContentPatch(patch)
  } catch {
    return null
  }
}

export async function loadActiveProviderPrivateProfile(
  context: ProviderActiveProfileMutationContext,
  dependencies: ProviderActiveProfileMutationDependencies
): Promise<ProviderActiveProfileReadResult> {
  const authorized = await authorizeActiveProfileReadOrMutation(
    context,
    null,
    dependencies
  )
  if (!authorized.ok) return authorized

  const projected = projectProviderActiveProfileEditorV1(
    authorized.value.profile,
    context.locale
  )
  if (!projected.ok) {
    return projected.code === "PROFILE_STATE_INVALID"
      ? failure("PROFILE_STATE_INVALID")
      : failure("DATA_INTEGRITY_FAILURE")
  }

  return Object.freeze({ ok: true, value: projected.value })
}

export async function updateActiveProviderProfessionalProfile(
  context: ProviderActiveProfileMutationContext,
  input: ProviderProfessionalProfileCommandInput,
  dependencies: ProviderActiveProfileMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderActiveProfileMutationDto>> {
  const authorized = await authorizeActiveProfileReadOrMutation(
    context,
    input.expectedVersion,
    dependencies
  )
  if (!authorized.ok) return authorized

  const savedCategoryCodes = authorized.value.profile.categoryCodes
  if (!Array.isArray(savedCategoryCodes) || savedCategoryCodes.length < 1) {
    return failure("PROFILE_CONSISTENCY_CONFLICT")
  }

  const publicTitle = boundedText(
    input.publicTitle,
    PROVIDER_PROFILE_TEXT_LIMITS.publicTitle
  )
  const publicSummary = boundedText(
    input.publicSummary,
    PROVIDER_PROFILE_TEXT_LIMITS.publicSummary
  )
  if (publicTitle === null || publicSummary === null) {
    return failure("VALIDATION_FAILED")
  }

  const skills = validateProviderSkills({
    skillIds: input.skillIds,
    workFocusCategoryKeys: savedCategoryCodes,
  })
  if (!skills.ok) return failure("VALIDATION_FAILED")

  const languages = validateProviderLanguages(input.languageCodes)
  if (!languages.ok) return failure("VALIDATION_FAILED")

  const { profile } = authorized.value
  return applyActiveProfileContentPatch(
    context,
    input.expectedVersion,
    Object.freeze({
      publicTitle,
      publicSummary,
      skills: skills.value,
      languages: languages.value,
    }),
    profile.publicVisibility,
    profile.publicHandle,
    profile.state,
    dependencies
  )
}

export async function updateActiveProviderBackground(
  context: ProviderActiveProfileMutationContext,
  input: ProviderBackgroundCommandInput,
  dependencies: ProviderActiveProfileMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderActiveProfileMutationDto>> {
  const authorized = await authorizeActiveProfileReadOrMutation(
    context,
    input.expectedVersion,
    dependencies
  )
  if (!authorized.ok) return authorized

  const normalized = tryNormalizeContentPatch({
    workExperience: input.workExperience,
    education: input.education,
    credentials: input.credentials,
    portfolio: input.portfolio,
  } as ProviderProfileContentPatch)
  if (normalized === null) return failure("VALIDATION_FAILED")

  const { profile } = authorized.value
  return applyActiveProfileContentPatch(
    context,
    input.expectedVersion,
    Object.freeze({
      workExperience: normalized.workExperience ?? [],
      education: normalized.education ?? [],
      credentials: normalized.credentials ?? [],
      portfolio: normalized.portfolio ?? [],
    }),
    profile.publicVisibility,
    profile.publicHandle,
    profile.state,
    dependencies
  )
}

export async function updateActiveProviderAvailability(
  context: ProviderActiveProfileMutationContext,
  input: ProviderAvailabilityCommandInput,
  dependencies: ProviderActiveProfileMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderActiveProfileMutationDto>> {
  const authorized = await authorizeActiveProfileReadOrMutation(
    context,
    input.expectedVersion,
    dependencies
  )
  if (!authorized.ok) return authorized

  if (
    input.availabilitySummary !== null &&
    typeof input.availabilitySummary !== "string"
  ) {
    return failure("VALIDATION_FAILED")
  }

  const normalized = tryNormalizeContentPatch({
    availabilitySummary: input.availabilitySummary,
  })
  if (normalized === null) return failure("VALIDATION_FAILED")

  const { profile } = authorized.value
  return applyActiveProfileContentPatch(
    context,
    input.expectedVersion,
    Object.freeze({
      availabilitySummary: normalized.availabilitySummary ?? null,
    }),
    profile.publicVisibility,
    profile.publicHandle,
    profile.state,
    dependencies
  )
}
