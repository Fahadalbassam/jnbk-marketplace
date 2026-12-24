import { describe, expect, it } from "vitest"

import {
  buildProviderActivationReadinessProof,
  evaluateProviderReadiness,
  isTrustedProviderActivationReadinessProof,
} from "@/lib/domain/providers/provider-readiness"
import { createEmptyProviderProfileContent } from "@/lib/domain/providers/provider-profile"
import type { ProviderActivationReadinessProof } from "@/lib/domain/providers/types"
import {
  createCompleteProviderContent,
  createDraftCandidateProfile,
  createOwnedProviderProfile,
  FIXED_TIME,
  OTHER_USER_ID,
  OWNER_ID,
  PROVIDER_PROFILE_ID,
} from "@/tests/unit/domain/providers/test-fixtures"

const restrictions = Object.freeze({
  providerActivityBlocked: false,
  publicationBlocked: false,
  publicProfileBlocked: false,
})

function readinessInput(
  overrides: Partial<Parameters<typeof evaluateProviderReadiness>[0]> = {}
) {
  return Object.freeze({
    accountState: "enabled" as const,
    profile: createDraftCandidateProfile(),
    phoneVerification: { verified: false },
    agreements: { allRequiredAccepted: false },
    restrictions,
    firstPrivateGigDraftPresent: false,
    evaluatedAt: FIXED_TIME,
    ...overrides,
  })
}

function completeReadinessInput(
  overrides: Partial<Parameters<typeof evaluateProviderReadiness>[0]> = {}
) {
  return readinessInput({
    profile: createOwnedProviderProfile({
      state: "draft",
      content: createCompleteProviderContent(),
    }),
    phoneVerification: { verified: true },
    agreements: { allRequiredAccepted: true },
    firstPrivateGigDraftPresent: true,
    ...overrides,
  })
}

describe("provider readiness evaluator", () => {
  it("marks a complete draft readyForActivation but not publishEligible", () => {
    const result = evaluateProviderReadiness(completeReadinessInput())
    expect(result.readyForActivation).toBe(true)
    expect(result.publishEligible).toBe(false)
    expect(result.publicationReasons.map((entry) => entry.code)).toContain(
      "PROFILE_NOT_ACTIVE"
    )
    expect(result.activationReasons).toHaveLength(0)
  })

  it("keeps active publication eligible after the onboarding DRAFT advances", () => {
    const result = evaluateProviderReadiness(
      completeReadinessInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        firstPrivateGigDraftPresent: null,
      })
    )
    expect(result.readyForActivation).toBe(false)
    expect(result.publishEligible).toBe(true)
    expect(result.evaluatorVersion).toBe("provider-readiness-v2")
    expect(result.activationReasons.map((entry) => entry.code)).toContain(
      "FIRST_DRAFT_MISSING"
    )
    expect(result.publicationReasons.map((entry) => entry.code)).not.toContain(
      "FIRST_DRAFT_MISSING"
    )
    expect(result.publicationReasons).toHaveLength(0)
  })

  it("denies activation when a required service type is missing", () => {
    const content = createCompleteProviderContent()
    const withoutServiceType = Object.freeze({
      ...content,
      categoryCodes: ["graphics-design.ui-ux-design"],
      serviceTypeScopes: [],
    })
    const result = evaluateProviderReadiness(
      readinessInput({
        profile: createOwnedProviderProfile({
          state: "draft",
          content: withoutServiceType,
        }),
        phoneVerification: { verified: true },
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.readyForActivation).toBe(false)
    expect(result.missingSteps).toContain("category_service_type")
    expect(result.activationReasons.map((entry) => entry.code)).toContain(
      "PROFILE_INCOMPLETE"
    )
  })

  it("does not deny activation when optional sections are empty", () => {
    const content = createCompleteProviderContent()
    const withoutOptional = Object.freeze({
      ...content,
      workExperience: [],
      education: [],
      credentials: [],
      portfolio: [],
    })
    const result = evaluateProviderReadiness(
      completeReadinessInput({
        profile: createOwnedProviderProfile({
          state: "draft",
          content: withoutOptional,
        }),
      })
    )
    expect(result.readyForActivation).toBe(true)
    expect(result.missingSteps).toContain("work_experience")
    expect(result.missingSteps).toContain("education")
  })

  it("does not deny activation when phone verification is missing", () => {
    const result = evaluateProviderReadiness(
      readinessInput({
        profile: createOwnedProviderProfile({
          state: "draft",
          content: createCompleteProviderContent(),
        }),
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.readyForActivation).toBe(true)
    expect(result.activationReasons.map((entry) => entry.code)).not.toContain(
      "PHONE_NOT_VERIFIED"
    )
  })

  it("denies publication when phone verification is missing on an active profile", () => {
    const result = evaluateProviderReadiness(
      completeReadinessInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: false },
      })
    )
    expect(result.readyForActivation).toBe(true)
    expect(result.publishEligible).toBe(false)
    expect(result.publicationReasons.map((entry) => entry.code)).toContain(
      "PHONE_NOT_VERIFIED"
    )
  })

  it("denies activation and publication when restricted", () => {
    const result = evaluateProviderReadiness(
      completeReadinessInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        restrictions: {
          ...restrictions,
          providerActivityBlocked: true,
        },
      })
    )
    expect(result.readyForActivation).toBe(false)
    expect(result.publishEligible).toBe(false)
    expect(result.activationReasons.map((entry) => entry.code)).toContain(
      "PROFILE_RESTRICTED"
    )
  })

  it("returns PUBLIC_PROFILE_RESTRICTED for publication when blocked", () => {
    const result = evaluateProviderReadiness(
      completeReadinessInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        restrictions: {
          ...restrictions,
          publicProfileBlocked: true,
        },
      })
    )
    expect(result.readyForActivation).toBe(true)
    expect(result.publishEligible).toBe(false)
    expect(result.publicationReasons.map((entry) => entry.code)).toContain(
      "PUBLIC_PROFILE_RESTRICTED"
    )
  })

  it("allows first private gig draft before activation", () => {
    const result = evaluateProviderReadiness(
      readinessInput({
        profile: createOwnedProviderProfile({
          state: "draft",
          content: createEmptyProviderProfileContent(),
        }),
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.completedSteps).toContain("first_private_gig_draft")
    expect(result.readyForActivation).toBe(false)
  })

  it("builds trusted activation proof only when ready", () => {
    const profile = createOwnedProviderProfile({
      state: "draft",
      content: createCompleteProviderContent(),
      version: 3,
    })
    const input = completeReadinessInput({ profile })
    const proof = buildProviderActivationReadinessProof({
      principalUserId: OWNER_ID,
      readinessInput: input,
    })
    expect(proof).not.toBeNull()
    expect(isTrustedProviderActivationReadinessProof(proof)).toBe(true)
    expect(proof).toMatchObject({
      providerProfileId: profile.providerProfileId,
      ownerUserId: OWNER_ID,
      expectedProfileVersion: 3,
      evaluatorVersion: "provider-readiness-v2",
      evaluatedAt: FIXED_TIME,
    })
  })

  it("rejects forged object-literal activation proof", () => {
    const forged = Object.freeze({
      providerProfileId: PROVIDER_PROFILE_ID,
      ownerUserId: OWNER_ID,
      expectedProfileVersion: 3,
      evaluatorVersion: "provider-readiness-v2",
      evaluatedAt: FIXED_TIME,
    })
    expect(isTrustedProviderActivationReadinessProof(forged)).toBe(false)
  })

  it("rejects unsafe-cast lookalike activation proof at runtime", () => {
    const lookalike = {
      providerProfileId: PROVIDER_PROFILE_ID,
      ownerUserId: OWNER_ID,
      expectedProfileVersion: 3,
      evaluatorVersion: "provider-readiness-v2",
      evaluatedAt: FIXED_TIME,
    } as unknown as ProviderActivationReadinessProof
    expect(isTrustedProviderActivationReadinessProof(lookalike)).toBe(false)
  })

  it("rejects JSON round-trip activation proof", () => {
    const profile = createOwnedProviderProfile({
      state: "draft",
      content: createCompleteProviderContent(),
      version: 3,
    })
    const input = completeReadinessInput({ profile })
    const proof = buildProviderActivationReadinessProof({
      principalUserId: OWNER_ID,
      readinessInput: input,
    })
    const roundTrip = JSON.parse(
      JSON.stringify(proof)
    ) as typeof proof
    expect(isTrustedProviderActivationReadinessProof(roundTrip)).toBe(false)
  })

  it("rejects proof from another owner", () => {
    const profile = createOwnedProviderProfile({
      state: "draft",
      content: createCompleteProviderContent(),
      version: 3,
    })
    const proof = buildProviderActivationReadinessProof({
      principalUserId: OTHER_USER_ID,
      readinessInput: completeReadinessInput({ profile }),
    })
    expect(proof).toBeNull()
  })

  it("rejects proof when principal does not match profile owner", () => {
    const profile = createOwnedProviderProfile({
      ownerUserId: OTHER_USER_ID,
      state: "draft",
      content: createCompleteProviderContent(),
      version: 3,
    })
    const proof = buildProviderActivationReadinessProof({
      principalUserId: OWNER_ID,
      readinessInput: completeReadinessInput({ profile }),
    })
    expect(proof).toBeNull()
  })

  it("binds proof to the evaluated profile version", () => {
    const profile = createOwnedProviderProfile({
      state: "draft",
      content: createCompleteProviderContent(),
      version: 5,
    })
    const proof = buildProviderActivationReadinessProof({
      principalUserId: OWNER_ID,
      readinessInput: completeReadinessInput({ profile }),
    })
    expect(proof?.expectedProfileVersion).toBe(5)
  })

  it("does not produce proof for not-ready profile", () => {
    const profile = createOwnedProviderProfile({
      state: "draft",
      content: createEmptyProviderProfileContent(),
    })
    const proof = buildProviderActivationReadinessProof({
      principalUserId: OWNER_ID,
      readinessInput: readinessInput({ profile }),
    })
    expect(proof).toBeNull()
  })
})

type Expect<T extends true> = T

type StructuralProofLiteral = {
  providerProfileId: typeof PROVIDER_PROFILE_ID
  ownerUserId: typeof OWNER_ID
  expectedProfileVersion: number
  evaluatorVersion: "provider-readiness-v2"
  evaluatedAt: Date
}

type StructuralLiteralMustNotSatisfyProof =
  StructuralProofLiteral extends ProviderActivationReadinessProof ? false : true

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- compile-time contract guard
type _ProviderActivationProofIsOpaque = Expect<StructuralLiteralMustNotSatisfyProof>
