import "server-only"

import type { MongoClient } from "mongodb"

import {
  normalizeOnboardingBio,
  normalizeOnboardingCompletionInput,
  sanitizeOnboardingDisplayNameForEdit,
  type NormalizedOnboardingCompletionInput,
} from "@/lib/account/onboarding/normalization"
import {
  onboardingIntentsEqual,
  type OnboardingIntent,
} from "@/lib/account/onboarding/preferences"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { ProfileSelfProjection } from "@/lib/db/repositories/profile-document"
import type { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryErrorCode,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import type { UserOnboardingProjection } from "@/lib/db/repositories/user-document"
import type { UserRepository } from "@/lib/db/repositories/user.repository"
import {
  runRequiredTransaction,
  type RequiredTransactionOutcome,
  type RequiredTransactionRunner,
} from "@/lib/db/run-with-transaction"
import { isLocale, type Locale } from "@/lib/i18n/locales"

export const OWNER_ONBOARDING_FAILURE_CODES = Object.freeze([
  "VALIDATION_FAILED",
  "ACCOUNT_STATE_DENIED",
  "RESOURCE_NOT_FOUND",
  "VERSION_CONFLICT",
  "RESOURCE_STATE_INVALID",
  "DEPENDENCY_UNAVAILABLE",
  "WRITE_OUTCOME_UNCERTAIN",
  "DATA_INTEGRITY_FAILURE",
] as const)

export type OwnerOnboardingFailureCode =
  (typeof OWNER_ONBOARDING_FAILURE_CODES)[number]

export type OwnerOnboardingResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: OwnerOnboardingFailureCode }>

export type OwnerOnboardingContext = Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
}>

/** Page-safe owner projection. Deliberately excludes email and all identifiers. */
export type OwnerOnboardingDto = Readonly<{
  displayName: string
  bio: string
  locale: Locale
  intents: readonly OnboardingIntent[]
  expectedUserVersion: number
  expectedProfileVersion: number
}>

export type OwnerOnboardingCompletionDto = OwnerOnboardingDto &
  Readonly<{
    onboardingState: "completed"
    idempotent: boolean
  }>

export type OwnerOnboardingReadDependencies = Readonly<{
  users: Pick<UserRepository, "findOnboardingByUserId">
  profiles: Pick<ProfileRepository, "findByOwner">
}>

export type OwnerOnboardingCompletionDependencies =
  OwnerOnboardingReadDependencies &
    Readonly<{
      users: Pick<
        UserRepository,
        "findOnboardingByUserId" | "completeOnboardingCas"
      >
      profiles: Pick<ProfileRepository, "findByOwner" | "updateByOwner">
      runTransaction: RequiredTransactionRunner
    }>

type OwnerOnboardingAuthority = Readonly<{
  user: UserOnboardingProjection
  profile: ProfileSelfProjection
}>

function applicationFailure(
  code: OwnerOnboardingFailureCode
): OwnerOnboardingResult<never> {
  return Object.freeze({ ok: false, code })
}

function mapRepositoryFailure(
  code: RepositoryErrorCode
): OwnerOnboardingFailureCode {
  switch (code) {
    case "FORBIDDEN":
      return "ACCOUNT_STATE_DENIED"
    case "NOT_FOUND":
      return "RESOURCE_NOT_FOUND"
    case "VERSION_CONFLICT":
      return "VERSION_CONFLICT"
    case "STATE_CONFLICT":
    case "IDEMPOTENCY_CONFLICT":
    case "FEATURE_INACTIVE":
      return "RESOURCE_STATE_INVALID"
    case "UNCERTAIN_WRITE":
      return "WRITE_OUTCOME_UNCERTAIN"
    case "VALIDATION_FAILED":
      return "DATA_INTEGRITY_FAILURE"
    case "UNAVAILABLE":
      return "DEPENDENCY_UNAVAILABLE"
  }
}

function ownerRepositoryContext(
  context: OwnerOnboardingContext
): RepositoryContext {
  return Object.freeze({
    ...context.repositoryContext,
    actorUserId: context.principal.userId,
  })
}

async function loadOwnerAuthority(
  context: OwnerOnboardingContext,
  dependencies: OwnerOnboardingReadDependencies,
  repositoryContext: RepositoryContext
): Promise<RepositoryResult<OwnerOnboardingAuthority>> {
  if (context.principal.accountState !== "enabled") {
    return repositoryFailure("FORBIDDEN", "Account state is not enabled")
  }

  const user = await dependencies.users.findOnboardingByUserId(
    repositoryContext,
    context.principal.userId
  )
  if (!user.ok) return user
  if (!user.value || user.value.deletedAt !== undefined) {
    return repositoryFailure("NOT_FOUND", "User onboarding state not found")
  }
  if (
    user.value._id !== context.principal.userId ||
    user.value.accountState !== "enabled" ||
    user.value.securityVersion !== repositoryContext.securityVersion
  ) {
    return repositoryFailure("FORBIDDEN", "Account state is not enabled")
  }
  if (
    user.value.onboardingState !== "not_started" &&
    user.value.onboardingState !== "in_progress" &&
    user.value.onboardingState !== "completed"
  ) {
    return repositoryFailure("VALIDATION_FAILED", "Onboarding state is invalid")
  }

  const profile = await dependencies.profiles.findByOwner(repositoryContext, {
    ownerUserId: context.principal.userId,
  })
  if (!profile.ok) return profile
  if (!profile.value) {
    return repositoryFailure("NOT_FOUND", "Base profile not found")
  }
  if (
    profile.value.userId !== context.principal.userId ||
    profile.value.state !== "active"
  ) {
    return repositoryFailure("STATE_CONFLICT", "Base profile state is invalid")
  }

  return repositorySuccess(
    Object.freeze({ user: user.value, profile: profile.value })
  )
}

function dtoFromAuthority(
  authority: OwnerOnboardingAuthority
): RepositoryResult<OwnerOnboardingDto> {
  if (!isLocale(authority.user.defaultLocale)) {
    return repositoryFailure("VALIDATION_FAILED", "User locale is invalid")
  }
  const bio = normalizeOnboardingBio(authority.profile.bio)
  if (bio === null) {
    return repositoryFailure("VALIDATION_FAILED", "Profile bio is invalid")
  }
  return repositorySuccess(
    Object.freeze({
      displayName: sanitizeOnboardingDisplayNameForEdit(
        authority.profile.displayName
      ),
      bio,
      locale: authority.user.defaultLocale,
      intents: Object.freeze([
        ...(authority.user.onboardingPreferences?.intents ?? []),
      ]),
      expectedUserVersion: authority.user.version,
      expectedProfileVersion: authority.profile.version,
    })
  )
}

function completionDto(
  authority: OwnerOnboardingAuthority,
  idempotent: boolean
): RepositoryResult<OwnerOnboardingCompletionDto> {
  const dto = dtoFromAuthority(authority)
  if (!dto.ok) return dto
  return repositorySuccess(
    Object.freeze({
      ...dto.value,
      onboardingState: "completed" as const,
      idempotent,
    })
  )
}

function isExactCompletedState(
  authority: OwnerOnboardingAuthority,
  input: NormalizedOnboardingCompletionInput
): boolean {
  const preferences = authority.user.onboardingPreferences
  return (
    authority.user.onboardingState === "completed" &&
    authority.user.defaultLocale === input.locale &&
    preferences?.version === input.preferences.version &&
    onboardingIntentsEqual(preferences.intents, input.intents) &&
    authority.profile.displayName === input.displayName &&
    authority.profile.bio === input.bio &&
    authority.profile.locale === input.locale
  )
}

export async function loadOwnerOnboardingDto(
  context: OwnerOnboardingContext,
  dependencies: OwnerOnboardingReadDependencies
): Promise<OwnerOnboardingResult<OwnerOnboardingDto>> {
  const repositoryContext = ownerRepositoryContext(context)
  try {
    const authority = await loadOwnerAuthority(
      context,
      dependencies,
      repositoryContext
    )
    if (!authority.ok) {
      return applicationFailure(mapRepositoryFailure(authority.code))
    }
    const dto = dtoFromAuthority(authority.value)
    return dto.ok
      ? Object.freeze({ ok: true, value: dto.value })
      : applicationFailure(mapRepositoryFailure(dto.code))
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
}

function mapTransactionOutcome<T>(
  outcome: RequiredTransactionOutcome<T>
): OwnerOnboardingResult<T> {
  if (outcome.ok) return Object.freeze({ ok: true, value: outcome.value })
  if (outcome.code === "UNKNOWN_COMMIT_RESULT" || outcome.mayHaveCommitted) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }
  if (outcome.failure) {
    return applicationFailure(mapRepositoryFailure(outcome.failure.code))
  }
  return applicationFailure("DEPENDENCY_UNAVAILABLE")
}

async function reconcileUnknownCompletion(
  context: OwnerOnboardingContext,
  input: NormalizedOnboardingCompletionInput,
  dependencies: OwnerOnboardingReadDependencies
): Promise<OwnerOnboardingResult<OwnerOnboardingCompletionDto>> {
  try {
    const authority = await loadOwnerAuthority(
      context,
      dependencies,
      ownerRepositoryContext(context)
    )
    if (!authority.ok || !isExactCompletedState(authority.value, input)) {
      return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
    }
    const dto = completionDto(authority.value, true)
    return dto.ok
      ? Object.freeze({ ok: true, value: dto.value })
      : applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  } catch {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }
}

export function bindOwnerOnboardingTransactionRunner(
  client: MongoClient
): RequiredTransactionRunner {
  return (context, run) => runRequiredTransaction(client, context, run)
}

export async function completeOwnerOnboarding(
  context: OwnerOnboardingContext,
  input: unknown,
  dependencies: OwnerOnboardingCompletionDependencies
): Promise<OwnerOnboardingResult<OwnerOnboardingCompletionDto>> {
  const normalized = normalizeOnboardingCompletionInput(input)
  if (!normalized) return applicationFailure("VALIDATION_FAILED")
  const repositoryContext = ownerRepositoryContext(context)
  if (
    !Number.isSafeInteger(repositoryContext.securityVersion) ||
    repositoryContext.securityVersion < 1
  ) {
    return applicationFailure("DATA_INTEGRITY_FAILURE")
  }

  let transaction: RequiredTransactionOutcome<OwnerOnboardingCompletionDto>
  try {
    transaction = await dependencies.runTransaction(
      repositoryContext,
      async (transactionContext) => {
        const authority = await loadOwnerAuthority(
          context,
          dependencies,
          transactionContext
        )
        if (!authority.ok) return authority

        if (authority.value.user.onboardingState === "completed") {
          if (!isExactCompletedState(authority.value, normalized)) {
            return repositoryFailure(
              "STATE_CONFLICT",
              "Onboarding was completed with different values"
            )
          }
          return completionDto(authority.value, true)
        }
        if (
          authority.value.user.version !== normalized.expectedUserVersion ||
          authority.value.profile.version !== normalized.expectedProfileVersion
        ) {
          return repositoryFailure(
            "VERSION_CONFLICT",
            "Onboarding authority version conflict"
          )
        }

        const profile = await dependencies.profiles.updateByOwner(
          transactionContext,
          { ownerUserId: context.principal.userId },
          normalized.expectedProfileVersion,
          {
            displayName: normalized.displayName,
            bio: normalized.bio,
            locale: normalized.locale,
          }
        )
        if (!profile.ok) return profile
        if (
          profile.value.userId !== context.principal.userId ||
          profile.value.state !== "active" ||
          profile.value.version !== normalized.expectedProfileVersion + 1 ||
          profile.value.displayName !== normalized.displayName ||
          profile.value.bio !== normalized.bio ||
          profile.value.locale !== normalized.locale
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Updated profile authority is invalid"
          )
        }

        const user = await dependencies.users.completeOnboardingCas(
          transactionContext,
          {
            ownerUserId: context.principal.userId,
            expectedVersion: normalized.expectedUserVersion,
            expectedSecurityVersion: repositoryContext.securityVersion,
            locale: normalized.locale,
            preferences: normalized.preferences,
          }
        )
        if (!user.ok) return user
        const preferences = user.value.onboardingPreferences
        if (
          user.value._id !== context.principal.userId ||
          user.value.accountState !== "enabled" ||
          user.value.onboardingState !== "completed" ||
          user.value.defaultLocale !== normalized.locale ||
          user.value.securityVersion !== repositoryContext.securityVersion ||
          user.value.version !== normalized.expectedUserVersion + 1 ||
          !preferences ||
          preferences.version !== normalized.preferences.version ||
          !onboardingIntentsEqual(preferences.intents, normalized.intents)
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Updated onboarding authority is invalid"
          )
        }

        return completionDto(
          Object.freeze({ user: user.value, profile: profile.value }),
          false
        )
      }
    )
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  const mapped = mapTransactionOutcome(transaction)
  if (mapped.ok) return mapped
  return mapped.code === "WRITE_OUTCOME_UNCERTAIN"
    ? reconcileUnknownCompletion(context, normalized, dependencies)
    : mapped
}
