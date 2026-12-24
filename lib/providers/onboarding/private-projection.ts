import "server-only"

import type { Locale } from "@/lib/i18n/locales"
import { evaluateProviderLimits } from "@/lib/domain/providers/provider-limits"
import { evaluateProviderReadiness } from "@/lib/domain/providers/provider-readiness"
import type { ProviderPrivateOwnerProjection } from "@/lib/domain/providers/public-projection"
import type {
  AccountStateProjection,
  AgreementAcceptanceProjection,
  CredentialEntry,
  DeliveryMode,
  EducationEntry,
  OwnedProviderProfile,
  PhoneVerificationProjection,
  ProviderOnboardingStep,
  ProviderType,
  ResourceCountProjection,
  RestrictionProjection,
  VerificationTierProjection,
  WorkExperienceEntry,
} from "@/lib/domain/providers/types"
import { resolveProviderLanguage } from "@/lib/taxonomy/provider-languages"
import { resolveProviderServiceTypeRequirement } from "@/lib/taxonomy/provider-service-types"
import {
  resolveProviderSkillOption,
  resolveProviderWorkFocusLeaf,
} from "@/lib/taxonomy/provider-work-focus"

/**
 * Mandatory stages are a coarser grouping of the readiness authority's own
 * `ProviderOnboardingStep` list. The authority stays the single source of
 * truth for completeness; this module only groups and orders its output.
 */
export const PROVIDER_ONBOARDING_STAGES = Object.freeze([
  "WORK_FOCUS",
  "PROFESSIONAL_PROFILE",
  "AVAILABILITY",
  "FIRST_SERVICE",
  "AGREEMENTS",
] as const)

export type ProviderOnboardingStage = (typeof PROVIDER_ONBOARDING_STAGES)[number]

/**
 * Ordered mapping from the readiness authority's mandatory steps to stages.
 * `introduction` carries no owner input and is deliberately unmapped.
 */
const STAGE_BY_MANDATORY_STEP = Object.freeze(
  new Map<ProviderOnboardingStep, ProviderOnboardingStage>([
    ["individual_business", "WORK_FOCUS"],
    ["category_service_type", "WORK_FOCUS"],
    ["delivery_location", "WORK_FOCUS"],
    ["public_title_summary", "PROFESSIONAL_PROFILE"],
    ["skills_languages", "PROFESSIONAL_PROFILE"],
    ["availability", "AVAILABILITY"],
    ["first_private_gig_draft", "FIRST_SERVICE"],
    ["terms_declarations", "AGREEMENTS"],
  ])
)

export const PROVIDER_ONBOARDING_REQUIREMENT_STATES = Object.freeze([
  "SATISFIED",
  "MISSING",
  "BLOCKED",
  "UNAVAILABLE",
] as const)

export type ProviderOnboardingRequirementState =
  (typeof PROVIDER_ONBOARDING_REQUIREMENT_STATES)[number]

export type ProviderPrivateOwnerProjectionInput = Readonly<{
  accountState: AccountStateProjection
  profile: OwnedProviderProfile
  phoneVerification: PhoneVerificationProjection
  agreements: AgreementAcceptanceProjection
  restrictions: RestrictionProjection
  firstPrivateGigDraftPresent: boolean
  resourceCounts: ResourceCountProjection
  verificationTier: VerificationTierProjection | null
  evaluatedAt: Date
}>

/**
 * Owner-only projection. It lives beside the other private onboarding
 * projections rather than in `public-projection.ts` because it evaluates
 * readiness, and readiness resolves the published Gig service-type contract that
 * the public provider page's governed import closure may not carry.
 */
export function projectProviderPrivateOwnerProfile(
  input: ProviderPrivateOwnerProjectionInput
): ProviderPrivateOwnerProjection {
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
    providerProfileId: input.profile.providerProfileId,
    state: input.profile.state,
    publicVisibility: input.profile.publicVisibility,
    readiness,
    phoneVerified: input.phoneVerification.verified,
    agreementsAccepted: input.agreements.allRequiredAccepted,
    resourceCounts: input.resourceCounts,
    limits: evaluateProviderLimits(input.verificationTier),
    restrictionStatus: Object.freeze({
      providerActivityBlocked: input.restrictions.providerActivityBlocked,
      publicationBlocked: input.restrictions.publicationBlocked,
      publicProfileBlocked: input.restrictions.publicProfileBlocked,
    }),
    content: input.profile.content,
    version: input.profile.version,
  })
}

export const PROVIDER_ONBOARDING_STATUSES = Object.freeze([
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
  "BLOCKED",
  "UNAVAILABLE",
] as const)

export type ProviderOnboardingStatus =
  (typeof PROVIDER_ONBOARDING_STATUSES)[number]

export const PROVIDER_ONBOARDING_NEXT_ACTIONS = Object.freeze([
  "START_ONBOARDING",
  "COMPLETE_WORK_FOCUS",
  "COMPLETE_PROFESSIONAL_PROFILE",
  "COMPLETE_AVAILABILITY",
  "CREATE_FIRST_SERVICE",
  "ACCEPT_AGREEMENTS",
  "NONE",
  "BLOCKED_CONTACT_SUPPORT",
  "UNAVAILABLE_RETRY_LATER",
] as const)

export type ProviderOnboardingNextAction =
  (typeof PROVIDER_ONBOARDING_NEXT_ACTIONS)[number]

const NEXT_ACTION_BY_STAGE = Object.freeze(
  new Map<ProviderOnboardingStage, ProviderOnboardingNextAction>([
    ["WORK_FOCUS", "COMPLETE_WORK_FOCUS"],
    ["PROFESSIONAL_PROFILE", "COMPLETE_PROFESSIONAL_PROFILE"],
    ["AVAILABILITY", "COMPLETE_AVAILABILITY"],
    ["FIRST_SERVICE", "CREATE_FIRST_SERVICE"],
    ["AGREEMENTS", "ACCEPT_AGREEMENTS"],
  ])
)

export type ProviderOnboardingRequirement = Readonly<{
  stage: ProviderOnboardingStage
  state: ProviderOnboardingRequirementState
}>

export type ProviderOnboardingLabeledCategory = Readonly<{
  categoryKey: string
  label: string
}>

export type ProviderOnboardingServiceTypeValue = Readonly<{
  valueKey: string
  label: string
}>

/**
 * Owner-safe service-type contract for one selected category. Carries canonical
 * keys plus localized labels only — never release identity, capability, or any
 * raw taxonomy record.
 */
export type ProviderOnboardingServiceTypeRequirement = Readonly<{
  categoryKey: string
  required: boolean
  groupKey: string | null
  groupLabel: string | null
  allowedValues: readonly ProviderOnboardingServiceTypeValue[]
  selectedValueKeys: readonly string[]
}>

export type ProviderOnboardingLabeledSkill = Readonly<{
  skillId: string
  label: string
}>

export type ProviderOnboardingLabeledLanguage = Readonly<{
  code: string
  label: string
}>

export type ProviderOnboardingPortfolioItem = Readonly<{
  title: string
  description: string | null
  showcasePublicly: boolean
}>

export type ProviderOnboardingBackground = Readonly<{
  optional: true
  workExperience: readonly WorkExperienceEntry[]
  education: readonly EducationEntry[]
  credentials: readonly CredentialEntry[]
  portfolio: readonly ProviderOnboardingPortfolioItem[]
}>

/**
 * Private owner-only onboarding truth. Carries no owner id, profile id,
 * restriction/grant/audit id, contact detail, or verification evidence, and
 * never persists or echoes a wizard step.
 */
export type ProviderOnboardingV1 = Readonly<{
  status: ProviderOnboardingStatus
  locale: Locale
  profileVersion: number | null
  providerType: ProviderType | null
  deliveryMode: DeliveryMode | null
  workFocus: readonly ProviderOnboardingLabeledCategory[]
  serviceTypeRequirements: readonly ProviderOnboardingServiceTypeRequirement[]
  publicTitle: string | null
  publicSummary: string | null
  skills: readonly ProviderOnboardingLabeledSkill[]
  languages: readonly ProviderOnboardingLabeledLanguage[]
  availabilitySummary: string | null
  background: ProviderOnboardingBackground
  requirements: readonly ProviderOnboardingRequirement[]
  nextAction: ProviderOnboardingNextAction
  publicVisibility: boolean
}>

export type ProviderOnboardingProjectionResult =
  | Readonly<{ ok: true; value: ProviderOnboardingV1 }>
  | Readonly<{ ok: false; code: "DATA_INTEGRITY_FAILURE" }>

/**
 * Sources are pre-resolved by the caller. `null` means the source could not be
 * trusted (unavailable, invalid, or not implemented) and the dependent stage
 * fails closed rather than being assumed satisfied.
 */
export type ProviderOnboardingProjectionInput = Readonly<{
  locale: Locale
  profile: OwnedProviderProfile | null
  restrictions: RestrictionProjection | null
  phoneVerification: PhoneVerificationProjection | null
  agreements: AgreementAcceptanceProjection | null
  firstPrivateGigDraftPresent: boolean | null
  accountState: AccountStateProjection
  evaluatedAt: Date
}>

const EMPTY_BACKGROUND: ProviderOnboardingBackground = Object.freeze({
  optional: true,
  workExperience: Object.freeze([]),
  education: Object.freeze([]),
  credentials: Object.freeze([]),
  portfolio: Object.freeze([]),
})

function boundedProjection(
  locale: Locale,
  status: Extract<
    ProviderOnboardingStatus,
    "NOT_STARTED" | "BLOCKED" | "UNAVAILABLE"
  >,
  nextAction: ProviderOnboardingNextAction,
  requirementState: ProviderOnboardingRequirementState
): ProviderOnboardingV1 {
  return Object.freeze({
    status,
    locale,
    profileVersion: null,
    providerType: null,
    deliveryMode: null,
    workFocus: Object.freeze([]),
    serviceTypeRequirements: Object.freeze([]),
    publicTitle: null,
    publicSummary: null,
    skills: Object.freeze([]),
    languages: Object.freeze([]),
    availabilitySummary: null,
    background: EMPTY_BACKGROUND,
    requirements: Object.freeze(
      PROVIDER_ONBOARDING_STAGES.map((stage) =>
        Object.freeze({ stage, state: requirementState })
      )
    ),
    nextAction,
    publicVisibility: false,
  })
}

function stageStateFromSteps(
  stage: ProviderOnboardingStage,
  completed: ReadonlySet<ProviderOnboardingStep>,
  missing: ReadonlySet<ProviderOnboardingStep>
): ProviderOnboardingRequirementState {
  let sawStep = false
  for (const [step, mapped] of STAGE_BY_MANDATORY_STEP) {
    if (mapped !== stage) continue
    sawStep = true
    if (missing.has(step)) return "MISSING"
    if (!completed.has(step)) return "UNAVAILABLE"
  }
  return sawStep ? "SATISFIED" : "UNAVAILABLE"
}

function trimmedOrNull(value: string | null): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function requireLabel(label: string): string {
  if (typeof label !== "string" || label.trim().length < 1) {
    throw new TypeError("Governed label is missing from the published authority")
  }
  return label
}

function projectBackground(
  profile: OwnedProviderProfile
): ProviderOnboardingBackground {
  const { content } = profile
  return Object.freeze({
    optional: true as const,
    workExperience: Object.freeze([...content.workExperience]),
    education: Object.freeze([...content.education]),
    credentials: Object.freeze([...content.credentials]),
    portfolio: Object.freeze(
      content.portfolio.map((item) =>
        Object.freeze({
          title: item.title,
          description: item.description ?? null,
          showcasePublicly: item.showcasePublicly,
        })
      )
    ),
  })
}

export function projectProviderOnboardingV1(
  input: ProviderOnboardingProjectionInput
): ProviderOnboardingProjectionResult {
  const { locale, profile } = input

  if (profile === null) {
    return Object.freeze({
      ok: true,
      value: boundedProjection(
        locale,
        "NOT_STARTED",
        "START_ONBOARDING",
        "MISSING"
      ),
    })
  }

  // A missing restriction record is never read as a clear baseline.
  if (input.restrictions === null) {
    return Object.freeze({
      ok: true,
      value: boundedProjection(
        locale,
        "UNAVAILABLE",
        "UNAVAILABLE_RETRY_LATER",
        "UNAVAILABLE"
      ),
    })
  }

  if (
    input.restrictions.providerActivityBlocked ||
    profile.state === "restricted" ||
    profile.state === "archived"
  ) {
    return Object.freeze({
      ok: true,
      value: boundedProjection(
        locale,
        "BLOCKED",
        "BLOCKED_CONTACT_SUPPORT",
        "BLOCKED"
      ),
    })
  }

  const readiness = evaluateProviderReadiness({
    accountState: input.accountState,
    profile,
    phoneVerification: input.phoneVerification ?? { verified: false },
    agreements: input.agreements ?? { allRequiredAccepted: false },
    restrictions: input.restrictions,
    firstPrivateGigDraftPresent: input.firstPrivateGigDraftPresent ?? false,
    evaluatedAt: input.evaluatedAt,
  })

  const completed = new Set(readiness.completedSteps)
  const missing = new Set(readiness.missingSteps)

  const requirements = PROVIDER_ONBOARDING_STAGES.map((stage) => {
    if (stage === "AGREEMENTS" && input.agreements === null) {
      return Object.freeze({ stage, state: "UNAVAILABLE" as const })
    }
    if (
      stage === "AGREEMENTS" &&
      input.agreements?.currentStatus === "NO_CURRENT_AGREEMENT"
    ) {
      return Object.freeze({ stage, state: "UNAVAILABLE" as const })
    }
    if (stage === "FIRST_SERVICE" && input.firstPrivateGigDraftPresent === null) {
      return Object.freeze({ stage, state: "UNAVAILABLE" as const })
    }
    return Object.freeze({
      stage,
      state: stageStateFromSteps(stage, completed, missing),
    })
  })

  const firstUnsatisfied = requirements.find(
    (requirement) => requirement.state !== "SATISFIED"
  )

  let nextAction: ProviderOnboardingNextAction
  if (!firstUnsatisfied) {
    nextAction = "NONE"
  } else if (firstUnsatisfied.state === "UNAVAILABLE") {
    nextAction = "UNAVAILABLE_RETRY_LATER"
  } else if (firstUnsatisfied.state === "BLOCKED") {
    nextAction = "BLOCKED_CONTACT_SUPPORT"
  } else {
    nextAction =
      NEXT_ACTION_BY_STAGE.get(firstUnsatisfied.stage) ?? "UNAVAILABLE_RETRY_LATER"
  }

  const { content } = profile
  let workFocus: readonly ProviderOnboardingLabeledCategory[]
  let serviceTypeRequirements: readonly ProviderOnboardingServiceTypeRequirement[]
  let skills: readonly ProviderOnboardingLabeledSkill[]
  let languages: readonly ProviderOnboardingLabeledLanguage[]
  try {
    workFocus = Object.freeze(
      content.categoryCodes.map((categoryKey) => {
        const leaf = resolveProviderWorkFocusLeaf(categoryKey, locale)
        return Object.freeze({
          categoryKey: leaf.categoryKey,
          label: requireLabel(leaf.label),
        })
      })
    )
    const selectedValueKeysByCategory = new Map(
      content.serviceTypeScopes.map((scope) => [
        scope.categoryKey,
        scope.valueKeys,
      ])
    )
    serviceTypeRequirements = Object.freeze(
      content.categoryCodes.map((categoryKey) => {
        const requirement = resolveProviderServiceTypeRequirement(
          categoryKey,
          locale
        )
        return Object.freeze({
          categoryKey: requirement.categoryKey,
          required: requirement.required,
          groupKey: requirement.groupKey,
          groupLabel: requirement.groupLabel,
          allowedValues: Object.freeze(
            requirement.allowedValues.map((value) =>
              Object.freeze({
                valueKey: value.valueKey,
                label: requireLabel(value.label),
              })
            )
          ),
          selectedValueKeys: Object.freeze([
            ...(selectedValueKeysByCategory.get(requirement.categoryKey) ?? []),
          ]),
        })
      })
    )
    skills = Object.freeze(
      content.skills.map((skill) => {
        const option = resolveProviderSkillOption(skill.skillId, locale)
        return Object.freeze({
          skillId: option.skillId,
          label: requireLabel(option.label),
        })
      })
    )
    languages = Object.freeze(
      content.languages.map((language) => {
        const option = resolveProviderLanguage(language.code, locale)
        return Object.freeze({
          code: option.code,
          label: requireLabel(option.label),
        })
      })
    )
  } catch {
    return Object.freeze({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      status:
        profile.state === "active"
          ? ("COMPLETED" as const)
          : ("IN_PROGRESS" as const),
      locale,
      profileVersion: profile.version,
      providerType: content.providerType,
      deliveryMode: content.deliveryMode,
      workFocus,
      serviceTypeRequirements,
      publicTitle: trimmedOrNull(content.publicTitle),
      publicSummary: trimmedOrNull(content.publicSummary),
      skills,
      languages,
      availabilitySummary: trimmedOrNull(content.availabilitySummary),
      background: projectBackground(profile),
      requirements: Object.freeze(requirements),
      nextAction: profile.state === "active" ? ("NONE" as const) : nextAction,
      publicVisibility: profile.publicVisibility,
    }),
  })
}
