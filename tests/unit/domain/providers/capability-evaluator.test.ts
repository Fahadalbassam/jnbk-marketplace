import { describe, expect, it } from "vitest"

import {
  evaluateProviderCapability,
  evaluateProviderCapabilities,
} from "@/lib/domain/providers/capability-evaluator"
import {
  STANDARD_PROVIDER_LIMITS,
  VERIFIED_PROVIDER_LIMITS,
  checkProviderLimit,
  evaluateProviderLimits,
} from "@/lib/domain/providers/provider-limits"
import { evaluateProviderReadiness } from "@/lib/domain/providers/provider-readiness"
import type { AgreementAcceptanceProjection } from "@/lib/domain/providers/types"
import {
  createCompleteProviderContent,
  createDraftCandidateProfile,
  createOwnedProviderProfile,
  FIXED_TIME,
  OTHER_USER_ID,
  OWNER_ID,
  PROVIDER_PROFILE_ID,
} from "@/tests/unit/domain/providers/test-fixtures"

const baseRestrictions = Object.freeze({
  providerActivityBlocked: false,
  publicationBlocked: false,
  publicProfileBlocked: false,
})

function capabilityInput(
  overrides: Partial<Parameters<typeof evaluateProviderCapability>[1]> = {}
) {
  return Object.freeze({
    principalUserId: OWNER_ID,
    accountState: "enabled" as const,
    profile: createDraftCandidateProfile(),
    phoneVerification: { verified: false },
    agreements: { allRequiredAccepted: false },
    restrictions: baseRestrictions,
    firstPrivateGigDraftPresent: false,
    evaluatedAt: FIXED_TIME,
    now: FIXED_TIME,
    ...overrides,
  })
}

describe("provider capability evaluator", () => {
  it("grants services.provider for a matching owned draft workspace", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        profile: createDraftCandidateProfile(),
      })
    )
    expect(result.allowed).toBe(true)
  })

  it("denies services.provider when profile owner differs from principal", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        profile: createOwnedProviderProfile({ ownerUserId: OTHER_USER_ID }),
      })
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toContain("PROFILE_OWNERSHIP_MISMATCH")
  })

  it("denies services.provider for forged profile id with foreign owner", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        profile: createOwnedProviderProfile({
          providerProfileId: PROVIDER_PROFILE_ID,
          ownerUserId: OTHER_USER_ID,
        }),
      })
    )
    expect(result.allowed).toBe(false)
  })

  it("denies workspace when profile is null", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({ profile: null })
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toContain("PROFILE_NOT_FOUND")
  })

  it("denies workspace for malformed principal identity", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({ principalUserId: "" })
    )
    expect(result.allowed).toBe(false)
  })

  it("allows first private gig draft before onboarding completion", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        profile: createDraftCandidateProfile(),
        firstPrivateGigDraftPresent: true,
        phoneVerification: { verified: false },
        agreements: { allRequiredAccepted: false },
      })
    )
    expect(result.allowed).toBe(true)
  })

  it("denies service.publish for an incomplete candidate", () => {
    const result = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: createDraftCandidateProfile(),
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.allowed).toBe(false)
  })

  it("grants service.publish without re-reading the activation-only DRAFT", () => {
    const result = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: true },
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: null,
      })
    )
    expect(result.allowed).toBe(true)
    expect(result.evaluatorVersion).toBe("provider-capability-v2")
    expect(result.denialReasons).toBeUndefined()
  })

  it("denies service.publish when phone verification is missing", () => {
    const result = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: false },
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toContain("PHONE_NOT_VERIFIED")
  })

  it("allows services.provider for active provider with unverified phone when otherwise eligible", () => {
    const workspace = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: false },
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: true,
      })
    )
    const publish = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: false },
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(workspace.allowed).toBe(true)
    expect(publish.allowed).toBe(false)
    expect(publish.denialReasons).toContain("PHONE_NOT_VERIFIED")
  })

  it("does not activate provider when only phone becomes verified", () => {
    const readiness = evaluateProviderReadiness({
      accountState: "enabled",
      profile: createOwnedProviderProfile({
        state: "draft",
        content: createCompleteProviderContent(),
      }),
      phoneVerification: { verified: true },
      agreements: { allRequiredAccepted: false },
      restrictions: baseRestrictions,
      firstPrivateGigDraftPresent: true,
      evaluatedAt: FIXED_TIME,
    })
    expect(readiness.readyForActivation).toBe(false)
  })

  it("denies service.publish when agreements are incomplete", () => {
    const result = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: true },
        agreements: { allRequiredAccepted: false },
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toContain("AGREEMENTS_INCOMPLETE")
  })

  it("denies service.publish for active provider with newer unaccepted agreement", () => {
    const result = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: true },
        agreements: {
          allRequiredAccepted: false,
          currentStatus: "CURRENT_NOT_ACCEPTED",
        } as AgreementAcceptanceProjection,
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toContain("AGREEMENTS_INCOMPLETE")
  })

  it("denies all provider capabilities for disabled accounts", () => {
    const input = capabilityInput({
      accountState: "suspended",
      profile: createOwnedProviderProfile({ state: "active" }),
      phoneVerification: { verified: true },
      agreements: { allRequiredAccepted: true },
      firstPrivateGigDraftPresent: true,
    })
    const workspace = evaluateProviderCapability("services.provider", input)
    const publish = evaluateProviderCapability("service.publish", input)
    expect(workspace.allowed).toBe(false)
    expect(workspace.denialReasons).toContain("ACCOUNT_NOT_ENABLED")
    expect(publish.allowed).toBe(false)
  })

  it("denies workspace capability for restricted profiles", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        profile: createOwnedProviderProfile({ state: "restricted" }),
      })
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toContain("PROFILE_RESTRICTED")
  })

  it("denies publication for restricted publication policy", () => {
    const result = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: true },
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: true,
        restrictions: {
          ...baseRestrictions,
          publicationBlocked: true,
        },
      })
    )
    expect(result.allowed).toBe(false)
  })

  it("denies provider capability for archived profiles", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        profile: createOwnedProviderProfile({ state: "archived" }),
      })
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toContain("PROFILE_ARCHIVED")
  })

  it("never returns denied capability results with empty denial reasons", () => {
    const scenarios = [
      capabilityInput({ profile: null }),
      capabilityInput({
        profile: createOwnedProviderProfile({ ownerUserId: OTHER_USER_ID }),
      }),
      capabilityInput({ accountState: "suspended" }),
      capabilityInput({
        profile: createOwnedProviderProfile({ state: "restricted" }),
      }),
      capabilityInput({
        profile: createOwnedProviderProfile({ state: "draft" }),
        firstPrivateGigDraftPresent: true,
      }),
    ]
    for (const input of scenarios) {
      for (const code of ["services.provider", "service.publish"] as const) {
        const result = evaluateProviderCapability(code, input)
        if (!result.allowed) {
          expect(result.denialReasons?.length ?? 0).toBeGreaterThan(0)
        }
      }
    }
    const unknown = evaluateProviderCapability("provider.review", capabilityInput())
    expect(unknown.denialReasons?.length ?? 0).toBeGreaterThan(0)
  })

  it("fails closed for unknown capability codes without grants", () => {
    const result = evaluateProviderCapability(
      "provider.review",
      capabilityInput()
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toEqual(["CAPABILITY_UNREGISTERED"])
  })

  it("denies malformed and empty capability codes", () => {
    for (const code of ["", "   ", "provider.review"]) {
      const result = evaluateProviderCapability(code, capabilityInput())
      expect(result.allowed).toBe(false)
      expect(result.denialReasons).toEqual(["CAPABILITY_UNREGISTERED"])
    }
  })

  it("denies unknown capability codes even with active grants", () => {
    const result = evaluateProviderCapability(
      "provider.review",
      capabilityInput({
        activeGrants: [
          {
            capabilityCode: "provider.review",
            scopeType: "platform",
            scopeId: null,
            status: "active",
            effectiveFrom: new Date("2020-01-01T00:00:00.000Z"),
            effectiveUntil: null,
          },
        ],
      } as never)
    )
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toEqual(["CAPABILITY_UNREGISTERED"])
  })

  it("denies services.moderate even with active platform grant", () => {
    const result = evaluateProviderCapability(
      "services.moderate",
      capabilityInput({
        activeGrants: [
          {
            capabilityCode: "services.moderate",
            scopeType: "platform",
            scopeId: null,
            status: "active",
            effectiveFrom: new Date("2020-01-01T00:00:00.000Z"),
            effectiveUntil: null,
          },
        ],
      } as never)
    )
    expect(result.allowed).toBe(false)
  })

  it("does not let verified tier bypass readiness for service.publish", () => {
    const readiness = evaluateProviderReadiness({
      accountState: "enabled",
      profile: createDraftCandidateProfile(),
      phoneVerification: { verified: false },
      agreements: { allRequiredAccepted: false },
      restrictions: baseRestrictions,
      firstPrivateGigDraftPresent: false,
      evaluatedAt: FIXED_TIME,
    })
    const limits = evaluateProviderLimits({ tier: "jnbk_verified_active" })
    expect(readiness.publishEligible).toBe(false)
    expect(limits.limits.activeGigs).toBe(VERIFIED_PROVIDER_LIMITS.activeGigs)
  })

  it("applies standard and verified quota vectors", () => {
    expect(evaluateProviderLimits({ tier: "standard" }).limits).toEqual(
      STANDARD_PROVIDER_LIMITS
    )
    expect(
      evaluateProviderLimits({ tier: "jnbk_verified_active" }).limits
    ).toEqual(VERIFIED_PROVIDER_LIMITS)
    expect(evaluateProviderLimits({ tier: "expired" }).limits).toEqual(
      STANDARD_PROVIDER_LIMITS
    )
  })

  it("regresses circular gate: draft creation does not require service.publish", () => {
    const [workspace, publish] = evaluateProviderCapabilities(
      ["services.provider", "service.publish"],
      capabilityInput({
        profile: createDraftCandidateProfile(),
        firstPrivateGigDraftPresent: false,
      })
    )
    expect(workspace.allowed).toBe(true)
    expect(publish.allowed).toBe(false)
  })

  it("ignores client-supplied verification tier on profile content for limits", () => {
    const check = checkProviderLimit(
      "activeGigs",
      {
        activeGigs: 2,
        privateDraftGigs: 0,
        publicPortfolioItems: 0,
        experienceEntries: 0,
        educationEntries: 0,
        credentialEntries: 0,
        skills: 0,
        languages: 0,
      },
      { tier: "standard" }
    )
    expect(check.allowed).toBe(false)
    expect(check.maximum).toBe(2)
  })

  it("does not let explicit grants substitute for ownership", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        profile: createOwnedProviderProfile({ ownerUserId: OTHER_USER_ID }),
        activeGrants: [
          {
            capabilityCode: "services.provider",
            scopeType: "provider_profile",
            scopeId: PROVIDER_PROFILE_ID,
            status: "active",
            effectiveFrom: new Date("2020-01-01T00:00:00.000Z"),
            effectiveUntil: null,
          },
        ],
      } as never)
    )
    expect(result.allowed).toBe(false)
  })
})
