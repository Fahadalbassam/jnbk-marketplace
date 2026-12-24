/**
 * Provider activation readiness evaluation and command-local proof construction.
 *
 * Intended command sequence:
 * 1. load current authoritative truth (account, owned profile, agreements,
 *    restrictions, first private Gig draft presence);
 * 2. evaluate readiness via `evaluateProviderReadiness`;
 * 3. build a fresh proof via `buildProviderActivationReadinessProof` in the same
 *    command execution;
 * 4. consume the proof immediately in that command (for example a draft→active CAS).
 *
 * Proofs are never persisted, cached, serialized, accepted from HTTP requests, or
 * reconstructed from stored fields. Proof construction always reevaluates current
 * inputs and binds principal, owner, profile ID, version, and evaluator version.
 * Runtime trust is enforced by a private WeakSet; compile-time opacity is enforced
 * by a module-private unique-symbol brand on `ProviderActivationReadinessProof`.
 */
import {
  isProfileContentCompleteForPublication,
  isProviderPublicationEligibleState,
} from "@/lib/domain/providers/provider-profile"
import {
  PROVIDER_READINESS_EVALUATOR_VERSION,
  type AccountStateProjection,
  type AgreementAcceptanceProjection,
  type OwnedProviderProfile,
  type PhoneVerificationProjection,
  type ProviderActivationReadinessProof,
  type ProviderOnboardingStep,
  type ProviderProfileContent,
  type ProviderReadinessReason,
  type ProviderReadinessReasonCode,
  type RestrictionProjection,
} from "@/lib/domain/providers/types"
import { areProviderServiceTypeScopesComplete } from "@/lib/taxonomy/provider-service-types"

/**
 * The activation gate lives beside `collectMandatoryContentSteps` so the single
 * category-aware service-type predicate is resolved in exactly one module, and
 * so the taxonomy-aware half of the rule stays out of the public provider page's
 * governed static import closure.
 */
export function isProfileContentCompleteForActivation(
  content: ProviderProfileContent
): boolean {
  return (
    isProfileContentCompleteForPublication(content) &&
    areProviderServiceTypeScopesComplete(
      content.categoryCodes,
      content.serviceTypeScopes
    )
  )
}

export type ProviderReadinessInput = Readonly<{
  accountState: AccountStateProjection
  profile: OwnedProviderProfile | null
  phoneVerification: PhoneVerificationProjection
  agreements: AgreementAcceptanceProjection
  restrictions: RestrictionProjection
  firstPrivateGigDraftPresent: boolean | null
  evaluatedAt: Date
}>

export type ProviderReadinessResult = Readonly<{
  readyForActivation: boolean
  publishEligible: boolean
  evaluatorVersion: typeof PROVIDER_READINESS_EVALUATOR_VERSION
  activationReasons: readonly ProviderReadinessReason[]
  publicationReasons: readonly ProviderReadinessReason[]
  completedSteps: readonly ProviderOnboardingStep[]
  missingSteps: readonly ProviderOnboardingStep[]
  evaluatedAt: Date
}>

const MANDATORY_ONBOARDING_STEPS = [
  "introduction",
  "individual_business",
  "category_service_type",
  "delivery_location",
  "public_title_summary",
  "skills_languages",
  "availability",
  "first_private_gig_draft",
  "terms_declarations",
] as const satisfies readonly ProviderOnboardingStep[]

const OPTIONAL_ONBOARDING_STEPS = [
  "work_experience",
  "education",
  "credentials",
  "portfolio",
] as const satisfies readonly ProviderOnboardingStep[]

const trustedActivationProofs = new WeakSet<object>()

function reason(code: ProviderReadinessReasonCode): ProviderReadinessReason {
  return Object.freeze({ code })
}

function collectMandatoryContentSteps(
  profile: OwnedProviderProfile,
  firstPrivateGigDraftPresent: boolean | null
): {
  completed: ProviderOnboardingStep[]
  missing: ProviderOnboardingStep[]
} {
  const completed: ProviderOnboardingStep[] = ["introduction"]
  const missing: ProviderOnboardingStep[] = []
  const { content } = profile

  if (content.providerType) {
    completed.push("individual_business")
  } else {
    missing.push("individual_business")
  }

  /**
   * Category-aware: a category whose published Gig contract makes service type
   * optional completes this step with no scope at all, so the shared predicate
   * is the only rule. `isProfileContentCompleteForActivation` consumes the same
   * function so the two can never drift.
   */
  if (
    content.categoryCodes.length > 0 &&
    areProviderServiceTypeScopesComplete(
      content.categoryCodes,
      content.serviceTypeScopes
    )
  ) {
    completed.push("category_service_type")
  } else {
    missing.push("category_service_type")
  }

  const requiresLocation =
    content.deliveryMode === "on_site" || content.deliveryMode === "hybrid"
  const locationComplete =
    content.deliveryMode !== null &&
    (!requiresLocation || (content.regionCode !== null && content.city !== null))
  if (locationComplete) {
    completed.push("delivery_location")
  } else {
    missing.push("delivery_location")
  }

  if (content.publicTitle && content.publicSummary) {
    completed.push("public_title_summary")
  } else {
    missing.push("public_title_summary")
  }

  if (content.skills.length > 0 && content.languages.length > 0) {
    completed.push("skills_languages")
  } else {
    missing.push("skills_languages")
  }

  if (content.availabilitySummary) {
    completed.push("availability")
  } else {
    missing.push("availability")
  }

  if (firstPrivateGigDraftPresent) {
    completed.push("first_private_gig_draft")
  } else {
    missing.push("first_private_gig_draft")
  }

  return { completed, missing }
}

function collectOptionalContentSteps(profile: OwnedProviderProfile): {
  completed: ProviderOnboardingStep[]
  missing: ProviderOnboardingStep[]
} {
  const completed: ProviderOnboardingStep[] = []
  const missing: ProviderOnboardingStep[] = []
  const { content } = profile

  if (content.workExperience.length > 0) {
    completed.push("work_experience")
  } else {
    missing.push("work_experience")
  }

  if (content.education.length > 0) {
    completed.push("education")
  } else {
    missing.push("education")
  }

  if (content.credentials.length > 0) {
    completed.push("credentials")
  } else {
    missing.push("credentials")
  }

  if (content.portfolio.length > 0) {
    completed.push("portfolio")
  } else {
    missing.push("portfolio")
  }

  return { completed, missing }
}

function collectActivationReasons(
  input: ProviderReadinessInput
): ProviderReadinessReason[] {
  const reasons: ProviderReadinessReason[] = []

  if (input.accountState !== "enabled") {
    reasons.push(reason("ACCOUNT_NOT_ENABLED"))
  }

  if (!input.profile) {
    reasons.push(reason("PROFILE_NOT_FOUND"))
    return reasons
  }

  if (input.profile.state === "archived") {
    reasons.push(reason("PROFILE_ARCHIVED"))
  } else if (input.profile.state === "restricted") {
    reasons.push(reason("PROFILE_RESTRICTED"))
  }

  if (input.restrictions.providerActivityBlocked) {
    reasons.push(reason("PROFILE_RESTRICTED"))
  }

  if (!input.agreements.allRequiredAccepted) {
    reasons.push(reason("AGREEMENTS_INCOMPLETE"))
  }

  if (input.firstPrivateGigDraftPresent !== true) {
    reasons.push(reason("FIRST_DRAFT_MISSING"))
  }

  if (!isProfileContentCompleteForActivation(input.profile.content)) {
    reasons.push(reason("PROFILE_INCOMPLETE"))
  }

  return reasons
}

function collectPublicationReasons(
  input: ProviderReadinessInput
): ProviderReadinessReason[] {
  const reasons: ProviderReadinessReason[] = []

  if (input.accountState !== "enabled") {
    reasons.push(reason("ACCOUNT_NOT_ENABLED"))
  }

  if (!input.profile) {
    reasons.push(reason("PROFILE_NOT_FOUND"))
    return reasons
  }

  if (input.profile.state === "archived") {
    reasons.push(reason("PROFILE_ARCHIVED"))
  } else if (input.profile.state === "restricted") {
    reasons.push(reason("PROFILE_RESTRICTED"))
  }

  if (
    input.restrictions.providerActivityBlocked &&
    !reasons.some((entry) => entry.code === "PROFILE_RESTRICTED")
  ) {
    reasons.push(reason("PROFILE_RESTRICTED"))
  }

  if (!input.agreements.allRequiredAccepted) {
    reasons.push(reason("AGREEMENTS_INCOMPLETE"))
  }

  if (!isProfileContentCompleteForActivation(input.profile.content)) {
    reasons.push(reason("PROFILE_INCOMPLETE"))
  }

  if (!input.phoneVerification.verified) {
    reasons.push(reason("PHONE_NOT_VERIFIED"))
  }

  if (!isProviderPublicationEligibleState(input.profile.state)) {
    reasons.push(reason("PROFILE_NOT_ACTIVE"))
  }

  if (input.restrictions.publicationBlocked) {
    reasons.push(reason("PUBLICATION_RESTRICTED"))
  }

  if (input.restrictions.publicProfileBlocked) {
    reasons.push(reason("PUBLIC_PROFILE_RESTRICTED"))
  }

  return reasons
}

export function evaluateProviderReadiness(
  input: ProviderReadinessInput
): ProviderReadinessResult {
  const completedSteps: ProviderOnboardingStep[] = []
  const missingSteps: ProviderOnboardingStep[] = []

  if (!input.profile) {
    return Object.freeze({
      readyForActivation: false,
      publishEligible: false,
      evaluatorVersion: PROVIDER_READINESS_EVALUATOR_VERSION,
      activationReasons: Object.freeze([reason("PROFILE_NOT_FOUND")]),
      publicationReasons: Object.freeze([reason("PROFILE_NOT_FOUND")]),
      completedSteps: Object.freeze([]),
      missingSteps: Object.freeze([...MANDATORY_ONBOARDING_STEPS]),
      evaluatedAt: input.evaluatedAt,
    })
  }

  const mandatorySteps = collectMandatoryContentSteps(
    input.profile,
    input.firstPrivateGigDraftPresent
  )
  const optionalSteps = collectOptionalContentSteps(input.profile)
  completedSteps.push(...mandatorySteps.completed, ...optionalSteps.completed)
  missingSteps.push(...mandatorySteps.missing, ...optionalSteps.missing)

  if (!input.agreements.allRequiredAccepted) {
    if (!missingSteps.includes("terms_declarations")) {
      missingSteps.push("terms_declarations")
    }
  } else {
    completedSteps.push("terms_declarations")
  }

  const activationContentReady = isProfileContentCompleteForActivation(
    input.profile.content
  )
  const readyForActivation =
    input.accountState === "enabled" &&
    input.agreements.allRequiredAccepted &&
    input.firstPrivateGigDraftPresent === true &&
    activationContentReady &&
    !input.restrictions.providerActivityBlocked &&
    input.profile.state !== "archived" &&
    input.profile.state !== "restricted"

  const activationReasons = collectActivationReasons(input)
  const publicationReasons = collectPublicationReasons(input)

  const publicationStateReady = isProviderPublicationEligibleState(
    input.profile.state
  )
  const publishEligible =
    input.accountState === "enabled" &&
    input.agreements.allRequiredAccepted &&
    activationContentReady &&
    !input.restrictions.providerActivityBlocked &&
    input.phoneVerification.verified &&
    publicationStateReady &&
    !input.restrictions.publicationBlocked &&
    !input.restrictions.publicProfileBlocked

  return Object.freeze({
    readyForActivation,
    publishEligible,
    evaluatorVersion: PROVIDER_READINESS_EVALUATOR_VERSION,
    activationReasons: Object.freeze(activationReasons),
    publicationReasons: Object.freeze(publicationReasons),
    completedSteps: Object.freeze(completedSteps),
    missingSteps: Object.freeze(missingSteps),
    evaluatedAt: input.evaluatedAt,
  })
}

export function isTrustedProviderActivationReadinessProof(
  proof: unknown
): proof is ProviderActivationReadinessProof {
  return typeof proof === "object" && proof !== null && trustedActivationProofs.has(proof)
}

export function buildProviderActivationReadinessProof(input: {
  principalUserId: string
  readinessInput: ProviderReadinessInput
}): ProviderActivationReadinessProof | null {
  const { principalUserId, readinessInput } = input
  const profile = readinessInput.profile
  if (!profile) {
    return null
  }
  if (profile.ownerUserId !== principalUserId) {
    return null
  }

  const readiness = evaluateProviderReadiness(readinessInput)
  if (!readiness.readyForActivation) {
    return null
  }

  const proof = Object.freeze({
    providerProfileId: profile.providerProfileId,
    ownerUserId: profile.ownerUserId,
    expectedProfileVersion: profile.version,
    evaluatorVersion: PROVIDER_READINESS_EVALUATOR_VERSION,
    evaluatedAt: readinessInput.evaluatedAt,
  }) as ProviderActivationReadinessProof
  trustedActivationProofs.add(proof)
  return proof
}

export const PROVIDER_OPTIONAL_ONBOARDING_STEPS = OPTIONAL_ONBOARDING_STEPS
