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
import {
  validateProviderLanguages,
  validateProviderSkills,
  validateProviderWorkFocus,
} from "@/lib/providers/governed-input"
import {
  partitionProviderServiceTypeScopes,
  validateProviderServiceTypeScopes,
} from "@/lib/taxonomy/provider-service-types"
import { isProviderSkillApplicableToWorkFocus } from "@/lib/taxonomy/provider-work-focus"

const PROVIDER_WORKSPACE_CAPABILITY = "services.provider"

export const PROVIDER_CORE_MUTATION_FAILURE_CODES = Object.freeze([
  "VALIDATION_FAILED",
  "ACCOUNT_STATE_DENIED",
  "CAPABILITY_DENIED",
  "RESTRICTION_BLOCKED",
  "PROFILE_NOT_FOUND",
  "PROFILE_STATE_INVALID",
  "PROFILE_CONSISTENCY_CONFLICT",
  "PUBLIC_PROFILE_EDIT_DEFERRED",
  "VERSION_CONFLICT",
  "DEPENDENCY_UNAVAILABLE",
  "DATA_INTEGRITY_FAILURE",
] as const)

export type ProviderCoreMutationFailureCode =
  (typeof PROVIDER_CORE_MUTATION_FAILURE_CODES)[number]

export type ProviderCoreMutationResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: ProviderCoreMutationFailureCode }>

export type ProviderCoreMutationContext = Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
}>

/**
 * Deliberately tiny. Carries no owner id, profile id, restriction, grant, or
 * contact detail, and never claims activation or public readiness. Onboarding
 * progress stays server-derived through `GET /api/v1/providers/onboarding`.
 */
export type ProviderCoreMutationDto = Readonly<{
  profileVersion: number
  profileState: "DRAFT"
  publicVisibility: false
}>

export type ProviderCoreMutationDependencies = Readonly<{
  providerProfiles: Pick<
    ProviderProfileRepository,
    "findByOwner" | "updateByOwner"
  >
  providerRestrictions: ProviderRestrictionPolicySource
  capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  now: () => Date
}>

export function createProviderCoreMutationDependencies(
  repositories: Readonly<{
    providerProfiles: Pick<
      ProviderProfileRepository,
      "findByOwner" | "updateByOwner"
    >
    providerRestrictions: Pick<ProviderRestrictionRepository, "findByOwner">
    capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  }>,
  now: () => Date = () => new Date()
): ProviderCoreMutationDependencies {
  return Object.freeze({
    providerProfiles: repositories.providerProfiles,
    providerRestrictions: createProviderRestrictionRepositorySource(
      repositories.providerRestrictions
    ),
    capabilityGrants: repositories.capabilityGrants,
    now,
  })
}

export type ProviderWorkFocusCommandInput = Readonly<{
  expectedVersion: number
  providerType: unknown
  categoryKeys: readonly unknown[]
  deliveryMode: unknown
  serviceTypeScopes: unknown
  /**
   * Request intent only, never persisted. Authorizes the server to drop the
   * saved skills the server itself computes as inapplicable under the intended
   * work focus. Anything other than a literal `true` withholds authorization.
   */
  confirmIncompatibleSkillRemoval?: unknown
  /**
   * Independent request intent, never persisted. Authorizes dropping only the
   * saved service-type data the server itself computes as stranded by the
   * intended categories. Anything other than a literal `true` withholds it.
   */
  confirmIncompatibleServiceTypeRemoval?: unknown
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

type AuthorizedDraftProfile = Readonly<{
  profile: ProviderProfileOwnerProjection
  persistedServiceTypeScopes: readonly ProviderServiceTypeScope[]
}>

/**
 * Every authority is re-read per command against the trusted principal. No
 * missing authority is ever repaired, widened, or read as a clear baseline.
 *
 * Persisted service-type integrity is resolved here, after every authority
 * decision, so that the fail-closed legacy rule applies to *every* core profile
 * command rather than to Work Focus alone. Placing it last also keeps malformed
 * stored content from acting as an oracle: a caller without an enabled account,
 * without the capability, without the owned draft, at the wrong version, or
 * under a blocking restriction still receives that earlier decision and never
 * learns that the stored document is ambiguous.
 */
async function authorizeDraftProfileMutation(
  context: ProviderCoreMutationContext,
  expectedVersion: number,
  dependencies: ProviderCoreMutationDependencies
): Promise<ProviderCoreMutationResult<AuthorizedDraftProfile>> {
  if (context.principal.accountState !== "enabled") {
    return failure("ACCOUNT_STATE_DENIED")
  }
  if (context.repositoryContext.actorUserId !== context.principal.userId) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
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
  if (profile.state !== "draft" || profile.publicVisibility !== false) {
    return failure("PROFILE_STATE_INVALID")
  }
  if (profile.version !== expectedVersion) {
    return failure("VERSION_CONFLICT")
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

  // Ambiguous or malformed stored service-type content is never guessed at and
  // never repaired. The thrown error is discarded so no raw legacy value can
  // reach a response, a log, an audit record, or an exception message.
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

async function applyGovernedContentPatch(
  context: ProviderCoreMutationContext,
  expectedVersion: number,
  patch: ProviderProfileContentPatch,
  dependencies: ProviderCoreMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderCoreMutationDto>> {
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
    profile.state !== "draft" ||
    profile.publicVisibility !== false ||
    profile.publicHandle !== null ||
    profile.version !== expectedVersion + 1
  ) {
    return failure("DATA_INTEGRITY_FAILURE")
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      profileVersion: profile.version,
      profileState: "DRAFT" as const,
      publicVisibility: false as const,
    }),
  })
}

/**
 * Replaces the governed work-focus section only.
 *
 * Neither saved skills nor saved service-type selections are ever silently
 * pruned. When the intended categories would strand either one the command
 * fails closed unless the owner explicitly confirmed that exact removal, and
 * even then the browser never names a skill or a surviving scope: the server
 * partitions the saved sets itself and persists the survivors in the same
 * single CAS write as the work focus, so the profile is never observable in a
 * stranded intermediate state.
 *
 * Changing the values of a still-selected category through an explicit
 * `serviceTypeScopes` submission is an intentional section replacement, not a
 * pivot, and therefore needs no removal confirmation.
 */
export async function updateProviderWorkFocus(
  context: ProviderCoreMutationContext,
  input: ProviderWorkFocusCommandInput,
  dependencies: ProviderCoreMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderCoreMutationDto>> {
  const authorized = await authorizeDraftProfileMutation(
    context,
    input.expectedVersion,
    dependencies
  )
  if (!authorized.ok) return authorized

  const workFocus = validateProviderWorkFocus({
    providerType: input.providerType,
    categoryKeys: input.categoryKeys,
    deliveryMode: input.deliveryMode,
  })
  if (!workFocus.ok) return failure("VALIDATION_FAILED")

  const intendedCategoryCodes = workFocus.value.categoryCodes

  const submittedScopes = validateProviderServiceTypeScopes(
    intendedCategoryCodes,
    input.serviceTypeScopes
  )
  if (!submittedScopes.ok) return failure("VALIDATION_FAILED")

  const savedSkills = authorized.value.profile.skills
  const compatibleSkills = savedSkills.filter((skill) =>
    isProviderSkillApplicableToWorkFocus(skill.skillId, intendedCategoryCodes)
  )
  const removesSkills = compatibleSkills.length !== savedSkills.length

  const partition = partitionProviderServiceTypeScopes(
    intendedCategoryCodes,
    authorized.value.persistedServiceTypeScopes
  )
  if (partition.status !== "OK") return failure("DATA_INTEGRITY_FAILURE")

  // Strict identity: only a literal `true` authorizes either removal.
  if (removesSkills && input.confirmIncompatibleSkillRemoval !== true) {
    return failure("PROFILE_CONSISTENCY_CONFLICT")
  }
  if (
    partition.removesIncompatible &&
    input.confirmIncompatibleServiceTypeRemoval !== true
  ) {
    return failure("PROFILE_CONSISTENCY_CONFLICT")
  }

  const workFocusPatch = {
    providerType: workFocus.value.providerType,
    categoryCodes: [...intendedCategoryCodes],
    deliveryMode: workFocus.value.deliveryMode,
    serviceTypeScopes: submittedScopes.value,
  }

  return applyGovernedContentPatch(
    context,
    input.expectedVersion,
    Object.freeze(
      removesSkills
        ? {
            ...workFocusPatch,
            skills: compatibleSkills.map((skill) =>
              Object.freeze({ skillId: skill.skillId })
            ),
          }
        : workFocusPatch
    ),
    dependencies
  )
}

/**
 * Replaces the governed professional-profile section only. Skill applicability
 * is always resolved against the saved work focus; a category key submitted
 * with this command is an unknown field and is rejected before this point.
 */
export async function updateProviderProfessionalProfile(
  context: ProviderCoreMutationContext,
  input: ProviderProfessionalProfileCommandInput,
  dependencies: ProviderCoreMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderCoreMutationDto>> {
  const authorized = await authorizeDraftProfileMutation(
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

  return applyGovernedContentPatch(
    context,
    input.expectedVersion,
    Object.freeze({
      publicTitle,
      publicSummary,
      skills: skills.value,
      languages: languages.value,
    }),
    dependencies
  )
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

/**
 * Replaces the optional background sections only. Credentials are self-submitted
 * profile content; trusted verification metadata is not accepted.
 */
export async function updateProviderBackground(
  context: ProviderCoreMutationContext,
  input: ProviderBackgroundCommandInput,
  dependencies: ProviderCoreMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderCoreMutationDto>> {
  const authorized = await authorizeDraftProfileMutation(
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

  return applyGovernedContentPatch(
    context,
    input.expectedVersion,
    Object.freeze({
      workExperience: normalized.workExperience ?? [],
      education: normalized.education ?? [],
      credentials: normalized.credentials ?? [],
      portfolio: normalized.portfolio ?? [],
    }),
    dependencies
  )
}

/**
 * Replaces the text-level availability summary only.
 */
export async function updateProviderAvailability(
  context: ProviderCoreMutationContext,
  input: ProviderAvailabilityCommandInput,
  dependencies: ProviderCoreMutationDependencies
): Promise<ProviderCoreMutationResult<ProviderCoreMutationDto>> {
  const authorized = await authorizeDraftProfileMutation(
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

  return applyGovernedContentPatch(
    context,
    input.expectedVersion,
    Object.freeze({
      availabilitySummary: normalized.availabilitySummary ?? null,
    }),
    dependencies
  )
}
