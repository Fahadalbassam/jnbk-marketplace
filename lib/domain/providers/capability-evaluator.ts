import { evaluateProviderReadiness } from "@/lib/domain/providers/provider-readiness"
import {
  isClosedProviderProfileState,
  isProviderWorkspaceEligibleState,
} from "@/lib/domain/providers/provider-profile"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  type AccountStateProjection,
  type OwnedProviderProfile,
  type ProviderCapabilityCode,
  type ProviderReadinessReasonCode,
} from "@/lib/domain/providers/types"

export type CapabilityEvaluationInput = Readonly<{
  principalUserId: string
  accountState: AccountStateProjection
  profile: OwnedProviderProfile | null
  phoneVerification: Readonly<{ verified: boolean }>
  agreements: Readonly<{ allRequiredAccepted: boolean }>
  restrictions: Readonly<{
    providerActivityBlocked: boolean
    publicationBlocked: boolean
    publicProfileBlocked: boolean
  }>
  firstPrivateGigDraftPresent: boolean | null
  evaluatedAt: Date
  now: Date
}>

export type ProviderWorkspaceCapabilityEvaluationInput = Pick<
  CapabilityEvaluationInput,
  | "principalUserId"
  | "accountState"
  | "profile"
  | "restrictions"
  | "evaluatedAt"
>

export type CapabilityEvaluationResult = Readonly<{
  allowed: boolean
  capabilityCode: string
  evaluatorVersion: typeof PROVIDER_CAPABILITY_EVALUATOR_VERSION
  evaluatedAt: Date
  denialReasons?: readonly ProviderReadinessReasonCode[]
}>

function profileOwnedByPrincipal(
  input: ProviderWorkspaceCapabilityEvaluationInput
): input is ProviderWorkspaceCapabilityEvaluationInput & {
  profile: OwnedProviderProfile
} {
  return (
    input.profile !== null &&
    input.profile.ownerUserId === input.principalUserId
  )
}

function collectServicesProviderDenialReasons(
  input: ProviderWorkspaceCapabilityEvaluationInput
): readonly ProviderReadinessReasonCode[] {
  const reasons: ProviderReadinessReasonCode[] = []

  if (input.accountState !== "enabled") {
    reasons.push("ACCOUNT_NOT_ENABLED")
  }

  if (!input.profile) {
    reasons.push("PROFILE_NOT_FOUND")
    return Object.freeze(reasons)
  }

  if (input.profile.ownerUserId !== input.principalUserId) {
    reasons.push("PROFILE_OWNERSHIP_MISMATCH")
    return Object.freeze(reasons)
  }

  if (input.profile.state === "archived") {
    reasons.push("PROFILE_ARCHIVED")
  } else if (input.profile.state === "restricted") {
    reasons.push("PROFILE_RESTRICTED")
  } else if (!isProviderWorkspaceEligibleState(input.profile.state)) {
    reasons.push("PROFILE_STATE_DENIED")
  }

  if (input.restrictions.providerActivityBlocked) {
    if (!reasons.includes("PROFILE_RESTRICTED")) {
      reasons.push("PROFILE_RESTRICTED")
    }
  }

  return Object.freeze(reasons)
}

function evaluateServicesProvider(
  input: ProviderWorkspaceCapabilityEvaluationInput
): CapabilityEvaluationResult {
  const allowed =
    input.accountState === "enabled" &&
    profileOwnedByPrincipal(input) &&
    isProviderWorkspaceEligibleState(input.profile.state) &&
    !input.restrictions.providerActivityBlocked

  return Object.freeze({
    allowed,
    capabilityCode: "services.provider",
    evaluatorVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
    evaluatedAt: input.evaluatedAt,
    denialReasons: allowed
      ? undefined
      : collectServicesProviderDenialReasons(input),
  })
}

/**
 * Evaluate only provider workspace authority. Publication-only readiness inputs
 * are intentionally absent so callers cannot fabricate them for this decision.
 */
export function evaluateProviderWorkspaceCapability(
  input: ProviderWorkspaceCapabilityEvaluationInput
): CapabilityEvaluationResult {
  return evaluateServicesProvider(input)
}

function evaluateServicePublish(
  input: CapabilityEvaluationInput
): CapabilityEvaluationResult {
  const workspace = evaluateServicesProvider(input)
  if (!workspace.allowed) {
    return Object.freeze({
      allowed: false,
      capabilityCode: "service.publish",
      evaluatorVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
      evaluatedAt: input.evaluatedAt,
      denialReasons: workspace.denialReasons,
    })
  }

  const readiness = evaluateProviderReadiness({
    accountState: input.accountState,
    profile: input.profile,
    phoneVerification: input.phoneVerification,
    agreements: input.agreements,
    restrictions: input.restrictions,
    firstPrivateGigDraftPresent: input.firstPrivateGigDraftPresent,
    evaluatedAt: input.evaluatedAt,
  })

  return Object.freeze({
    allowed: readiness.publishEligible,
    capabilityCode: "service.publish",
    evaluatorVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
    evaluatedAt: input.evaluatedAt,
    denialReasons: readiness.publishEligible
      ? undefined
      : readiness.publicationReasons.map((entry) => entry.code),
  })
}

export function isProviderCapabilityCode(
  value: string
): value is ProviderCapabilityCode {
  return value === "services.provider" || value === "service.publish"
}

export function evaluateProviderCapability(
  capabilityCode: string,
  input: CapabilityEvaluationInput
): CapabilityEvaluationResult {
  if (capabilityCode === "services.provider") {
    return evaluateServicesProvider(input)
  }
  if (capabilityCode === "service.publish") {
    return evaluateServicePublish(input)
  }

  return Object.freeze({
    allowed: false,
    capabilityCode,
    evaluatorVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
    evaluatedAt: input.evaluatedAt,
    denialReasons: Object.freeze(["CAPABILITY_UNREGISTERED" as const]),
  })
}

export function evaluateProviderCapabilities(
  capabilityCodes: readonly string[],
  input: CapabilityEvaluationInput
): readonly CapabilityEvaluationResult[] {
  return Object.freeze(
    capabilityCodes.map((code) => evaluateProviderCapability(code, input))
  )
}

export function providerProfileDeniesWorkspace(
  profile: OwnedProviderProfile | null,
  principalUserId: string
): boolean {
  if (!profile) return true
  if (profile.ownerUserId !== principalUserId) return true
  return (
    isClosedProviderProfileState(profile.state) ||
    !isProviderWorkspaceEligibleState(profile.state)
  )
}
