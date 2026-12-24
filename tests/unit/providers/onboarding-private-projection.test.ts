import { describe, expect, it } from "vitest"

import { createEmptyProviderProfileContent } from "@/lib/domain/providers/provider-profile"
import type {
  OwnedProviderProfile,
  ProviderProfileContent,
  ProviderProfileId,
  ProviderProfileState,
  RestrictionProjection,
} from "@/lib/domain/providers/types"
import {
  PROVIDER_ONBOARDING_STAGES,
  projectProviderOnboardingV1,
  type ProviderOnboardingProjectionInput,
  type ProviderOnboardingRequirementState,
  type ProviderOnboardingStage,
  type ProviderOnboardingV1,
} from "@/lib/providers/onboarding/private-projection"

const OWNER = "00000000-0000-4000-8000-000000000777"
const PROFILE_ID = "11111111-1111-4111-8111-111111111111" as ProviderProfileId
const EVALUATED_AT = new Date("2026-08-18T08:00:00.000Z")

const CATEGORY_KEY = "business.business-plans"
const CATEGORY_LABEL_EN = "Business Plans"
const CATEGORY_LABEL_AR = "خطط عمل"
const SKILL_ID = "skill.financial-forecasting"
const SKILL_LABEL_EN = "Financial Forecast"
const SKILL_LABEL_AR = "توقعات مالية"
const LANGUAGE_CODE = "en"
const LANGUAGE_LABEL_EN = "English"
const LANGUAGE_LABEL_AR = "الإنجليزية"

const CLEAR_RESTRICTIONS: RestrictionProjection = Object.freeze({
  providerActivityBlocked: false,
  publicationBlocked: false,
  publicProfileBlocked: false,
})

function content(
  overrides: Partial<ProviderProfileContent> = {}
): ProviderProfileContent {
  return Object.freeze({
    ...createEmptyProviderProfileContent(),
    ...overrides,
  })
}

/** Content satisfying every governed mandatory profile requirement. */
function completeContent(
  overrides: Partial<ProviderProfileContent> = {}
): ProviderProfileContent {
  return content({
    providerType: "individual",
    categoryCodes: [CATEGORY_KEY],
    serviceTypeScopes: [],
    deliveryMode: "remote",
    publicTitle: "Business plan specialist",
    publicSummary: "I build investor-ready business plans.",
    skills: [{ skillId: SKILL_ID }],
    languages: [{ code: LANGUAGE_CODE }],
    availabilitySummary: "Weekdays, 9am-5pm",
    ...overrides,
  })
}

function profile(
  profileContent: ProviderProfileContent,
  overrides: Partial<OwnedProviderProfile> = {}
): OwnedProviderProfile {
  return Object.freeze({
    providerProfileId: PROFILE_ID,
    ownerUserId: OWNER,
    state: "draft" as ProviderProfileState,
    publicHandle: null,
    publicVisibility: false,
    content: profileContent,
    version: 3,
    ...overrides,
  })
}

function input(
  overrides: Partial<ProviderOnboardingProjectionInput> = {}
): ProviderOnboardingProjectionInput {
  return {
    locale: "en",
    profile: profile(completeContent()),
    restrictions: CLEAR_RESTRICTIONS,
    phoneVerification: { verified: true },
    agreements: { allRequiredAccepted: true },
    firstPrivateGigDraftPresent: true,
    accountState: "enabled",
    evaluatedAt: EVALUATED_AT,
    ...overrides,
  }
}

function project(
  overrides: Partial<ProviderOnboardingProjectionInput> = {}
): ProviderOnboardingV1 {
  const result = projectProviderOnboardingV1(input(overrides))
  if (!result.ok) {
    throw new Error(`Expected a successful projection, got ${result.code}`)
  }
  return result.value
}

function stageState(
  dto: ProviderOnboardingV1,
  stage: ProviderOnboardingStage
): ProviderOnboardingRequirementState {
  const requirement = dto.requirements.find((entry) => entry.stage === stage)
  if (!requirement) throw new Error(`Missing requirement for stage ${stage}`)
  return requirement.state
}

describe("ProviderOnboardingV1 projection", () => {
  it("returns a bounded NOT_STARTED projection when no provider authority exists", () => {
    const dto = project({ profile: null })

    expect(dto.status).toBe("NOT_STARTED")
    expect(dto.nextAction).toBe("START_ONBOARDING")
    expect(dto.profileVersion).toBeNull()
    expect(dto.providerType).toBeNull()
    expect(dto.workFocus).toEqual([])
    expect(dto.skills).toEqual([])
    expect(dto.languages).toEqual([])
    expect(dto.publicVisibility).toBe(false)
    expect(dto.requirements.map((entry) => entry.stage)).toEqual([
      ...PROVIDER_ONBOARDING_STAGES,
    ])
  })

  it("returns IN_PROGRESS for a draft candidate", () => {
    const dto = project()

    expect(dto.status).toBe("IN_PROGRESS")
    expect(dto.profileVersion).toBe(3)
    expect(dto.providerType).toBe("individual")
    expect(dto.deliveryMode).toBe("remote")
  })

  it("keeps the agreement stage unavailable when no current version exists", () => {
    const dto = project({
      agreements: {
        allRequiredAccepted: false,
        currentStatus: "NO_CURRENT_AGREEMENT",
      },
    })

    expect(stageState(dto, "AGREEMENTS")).toBe("UNAVAILABLE")
    expect(dto.nextAction).toBe("UNAVAILABLE_RETRY_LATER")
    expect(dto.publicVisibility).toBe(false)
  })

  it("resolves category, skill and language labels from the published authorities", () => {
    const english = project()

    expect(english.workFocus).toEqual([
      { categoryKey: CATEGORY_KEY, label: CATEGORY_LABEL_EN },
    ])
    expect(english.skills).toEqual([
      { skillId: SKILL_ID, label: SKILL_LABEL_EN },
    ])
    expect(english.languages).toEqual([
      { code: LANGUAGE_CODE, label: LANGUAGE_LABEL_EN },
    ])

    const arabic = project({ locale: "ar" })

    expect(arabic.locale).toBe("ar")
    expect(arabic.workFocus[0]?.label).toBe(CATEGORY_LABEL_AR)
    expect(arabic.skills[0]?.label).toBe(SKILL_LABEL_AR)
    expect(arabic.languages[0]?.label).toBe(LANGUAGE_LABEL_AR)
  })

  it("never falls back to a raw governed id as a display label", () => {
    const dto = project()

    expect(dto.workFocus[0]?.label).not.toBe(CATEGORY_KEY)
    expect(dto.skills[0]?.label).not.toBe(SKILL_ID)
    expect(dto.languages[0]?.label).not.toBe(LANGUAGE_CODE)
  })

  it.each([
    ["category", { categoryCodes: ["business.not-a-published-leaf"] }],
    ["skill", { skills: [{ skillId: "skill.not-published" }] }],
    ["language", { languages: [{ code: "zz" }] }],
  ] as const)(
    "fails closed with DATA_INTEGRITY_FAILURE for an unknown stored %s id",
    (_label, overrides) => {
      const result = projectProviderOnboardingV1(
        input({ profile: profile(completeContent(overrides)) })
      )

      expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    }
  )

  it("treats optional background as non-blocking", () => {
    const dto = project()

    expect(dto.background.optional).toBe(true)
    expect(dto.background.workExperience).toEqual([])
    expect(dto.background.education).toEqual([])
    expect(dto.background.credentials).toEqual([])
    expect(dto.background.portfolio).toEqual([])
    expect(dto.nextAction).toBe("NONE")
    expect(
      dto.requirements.every((entry) => entry.state === "SATISFIED")
    ).toBe(true)
  })

  it("projects background entries as text-level metadata only", () => {
    const dto = project({
      profile: profile(
        completeContent({
          workExperience: [
            { title: "Analyst", organization: "Acme", startYear: 2020 },
          ],
          education: [{ institution: "KSU", degree: "BSc", year: 2019 }],
          credentials: [{ name: "PMP", issuer: "PMI", year: 2021 }],
          portfolio: [{ title: "Retail plan", showcasePublicly: false }],
        })
      ),
    })

    expect(dto.background.portfolio).toEqual([
      { title: "Retail plan", description: null, showcasePublicly: false },
    ])
    expect(dto.background.credentials).toEqual([
      { name: "PMP", issuer: "PMI", year: 2021 },
    ])
  })

  it("resumes at WORK_FOCUS when the work focus is incomplete", () => {
    const dto = project({
      profile: profile(
        completeContent({ providerType: null, categoryCodes: [] })
      ),
    })

    expect(stageState(dto, "WORK_FOCUS")).toBe("MISSING")
    expect(dto.nextAction).toBe("COMPLETE_WORK_FOCUS")
  })

  it.each([
    ["public title", { publicTitle: null }],
    ["public summary", { publicSummary: null }],
    ["skill", { skills: [] }],
    ["language", { languages: [] }],
  ] as const)(
    "resumes at PROFESSIONAL_PROFILE when the %s is missing",
    (_label, overrides) => {
      const dto = project({
        profile: profile(completeContent(overrides)),
      })

      expect(stageState(dto, "WORK_FOCUS")).toBe("SATISFIED")
      expect(stageState(dto, "PROFESSIONAL_PROFILE")).toBe("MISSING")
      expect(dto.nextAction).toBe("COMPLETE_PROFESSIONAL_PROFILE")
    }
  )

  /**
   * A confirmed work-focus pivot may legitimately leave a draft with zero
   * skills. That profile must stay incomplete under the unchanged readiness
   * authority rather than becoming activation-ready by omission.
   */
  it("keeps a zero-skill draft after a work-focus pivot out of activation", () => {
    const dto = project({
      profile: profile(
        completeContent({
          categoryCodes: [CATEGORY_KEY],
          skills: [],
        })
      ),
    })

    expect(dto.status).toBe("IN_PROGRESS")
    expect(stageState(dto, "WORK_FOCUS")).toBe("SATISFIED")
    expect(stageState(dto, "PROFESSIONAL_PROFILE")).toBe("MISSING")
    expect(dto.nextAction).toBe("COMPLETE_PROFESSIONAL_PROFILE")
    expect(dto.nextAction).not.toBe("NONE")
    expect(dto.publicVisibility).toBe(false)
  })

  it("resumes at AVAILABILITY when the availability summary is missing", () => {
    const dto = project({
      profile: profile(completeContent({ availabilitySummary: null })),
    })

    expect(stageState(dto, "PROFESSIONAL_PROFILE")).toBe("SATISFIED")
    expect(stageState(dto, "AVAILABILITY")).toBe("MISSING")
    expect(dto.nextAction).toBe("COMPLETE_AVAILABILITY")
  })

  it("resumes at FIRST_SERVICE when no first private Gig draft exists", () => {
    const dto = project({ firstPrivateGigDraftPresent: false })

    expect(stageState(dto, "AVAILABILITY")).toBe("SATISFIED")
    expect(stageState(dto, "FIRST_SERVICE")).toBe("MISSING")
    expect(dto.nextAction).toBe("CREATE_FIRST_SERVICE")
  })

  it("does not expose phone verification as an onboarding stage", () => {
    const unverified = project({ phoneVerification: { verified: false } })

    expect(stageState(unverified, "FIRST_SERVICE")).toBe("SATISFIED")
    expect(unverified.nextAction).toBe("NONE")
    expect(
      unverified.requirements.some(
        (entry) => (entry.stage as string) === "PHONE_VERIFICATION"
      )
    ).toBe(false)

    const earlierMissing = project({
      phoneVerification: { verified: false },
      firstPrivateGigDraftPresent: false,
    })

    expect(earlierMissing.nextAction).toBe("CREATE_FIRST_SERVICE")
  })

  it("resumes at AGREEMENTS only at the proper stage", () => {
    const dto = project({ agreements: { allRequiredAccepted: false } })

    expect(stageState(dto, "FIRST_SERVICE")).toBe("SATISFIED")
    expect(stageState(dto, "AGREEMENTS")).toBe("MISSING")
    expect(dto.nextAction).toBe("ACCEPT_AGREEMENTS")

    const earlierMissing = project({
      agreements: { allRequiredAccepted: false },
      firstPrivateGigDraftPresent: false,
    })

    expect(earlierMissing.nextAction).toBe("CREATE_FIRST_SERVICE")
  })

  it("keeps active providers on COMPLETED/NONE even when a newer agreement is unaccepted", () => {
    const dto = project({
      profile: profile(completeContent(), { state: "active" }),
      agreements: {
        allRequiredAccepted: false,
        currentStatus: "CURRENT_NOT_ACCEPTED",
      },
    })

    expect(dto.status).toBe("COMPLETED")
    expect(dto.nextAction).toBe("NONE")
    expect(stageState(dto, "AGREEMENTS")).toBe("MISSING")
  })

  it("reports UNAVAILABLE rather than MISSING when the agreement authority is absent", () => {
    const dto = project({ agreements: null })

    expect(stageState(dto, "AGREEMENTS")).toBe("UNAVAILABLE")
    expect(dto.nextAction).toBe("UNAVAILABLE_RETRY_LATER")
    expect(dto.nextAction).not.toBe("ACCEPT_AGREEMENTS")
  })

  it.each([["first Gig", { firstPrivateGigDraftPresent: null }]] as const)(
    "never claims completion when the %s source is unavailable",
    (_label, overrides) => {
      const dto = project(overrides)

      expect(dto.nextAction).toBe("UNAVAILABLE_RETRY_LATER")
    }
  )

  it("never reports a false completion next action", () => {
    const incomplete = project({ firstPrivateGigDraftPresent: false })

    expect(stageState(incomplete, "FIRST_SERVICE")).toBe("MISSING")
    expect(incomplete.nextAction).not.toBe("NONE")

    const accountBlocked = project({
      restrictions: {
        providerActivityBlocked: true,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
    })

    expect(accountBlocked.nextAction).toBe("BLOCKED_CONTACT_SUPPORT")
  })

  it("fails closed with a bounded BLOCKED projection when provider activity is blocked", () => {
    const dto = project({
      restrictions: {
        providerActivityBlocked: true,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
    })

    expect(dto.status).toBe("BLOCKED")
    expect(dto.nextAction).toBe("BLOCKED_CONTACT_SUPPORT")
    expect(
      dto.requirements.every((entry) => entry.state === "BLOCKED")
    ).toBe(true)
    expect(dto.workFocus).toEqual([])
    expect(dto.publicTitle).toBeNull()
  })

  it.each(["restricted", "archived"] as const)(
    "fails closed for a %s profile state",
    (state) => {
      const dto = project({
        profile: profile(completeContent(), { state }),
      })

      expect(dto.status).toBe("BLOCKED")
      expect(dto.nextAction).toBe("BLOCKED_CONTACT_SUPPORT")
    }
  )

  it("never assumes a missing restriction record is a clear baseline", () => {
    const dto = project({ restrictions: null })

    expect(dto.status).toBe("UNAVAILABLE")
    expect(dto.nextAction).toBe("UNAVAILABLE_RETRY_LATER")
    expect(
      dto.requirements.every((entry) => entry.state === "UNAVAILABLE")
    ).toBe(true)
  })

  it("never exposes internal identifiers, PII, or a persisted wizard step", () => {
    const dto = project({
      profile: profile(completeContent(), { publicHandle: null }),
    })
    const serialized = JSON.stringify(dto)

    expect(serialized).not.toContain(OWNER)
    expect(serialized).not.toContain(PROFILE_ID)
    for (const forbidden of [
      "userId",
      "ownerUserId",
      "providerProfileId",
      "restrictionId",
      "grantId",
      "auditId",
      "auth0",
      "email",
      "phone",
      "step",
      "stepNumber",
      "progressPercent",
      "currentWizardStep",
    ]) {
      expect(serialized).not.toContain(forbidden)
    }
    expect(Object.keys(dto)).toEqual([
      "status",
      "locale",
      "profileVersion",
      "providerType",
      "deliveryMode",
      "workFocus",
      "serviceTypeRequirements",
      "publicTitle",
      "publicSummary",
      "skills",
      "languages",
      "availabilitySummary",
      "background",
      "requirements",
      "nextAction",
      "publicVisibility",
    ])
  })

  it("never reports public visibility as enabled for a candidate", () => {
    const dto = project()

    expect(dto.publicVisibility).toBe(false)
  })
})
