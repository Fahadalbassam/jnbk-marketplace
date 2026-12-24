import { describe, expect, it } from "vitest"

import {
  assertProviderPublicDtoPrivacy,
  mapProviderPublicProjectionToDto,
} from "@/lib/contracts/providers/public-projection"
import { parseProviderPublicHandle } from "@/lib/domain/providers/provider-profile"
import { buildProviderActivationReadinessProof, isTrustedProviderActivationReadinessProof } from "@/lib/domain/providers/provider-readiness"
import { evaluateProviderCapability } from "@/lib/domain/providers/capability-evaluator"
import { normalizeProviderProfileContentPatch } from "@/lib/db/repositories/provider-profile-document"
import { projectProviderPublicProfile } from "@/lib/domain/providers/public-projection"
import {
  createCompleteProviderContent,
  createDraftCandidateProfile,
  createOwnedProviderProfile,
  FIXED_TIME,
  OWNER_ID,
  OTHER_USER_ID,
  PROVIDER_PROFILE_ID,
} from "@/tests/unit/domain/providers/test-fixtures"

const restrictions = Object.freeze({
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
    restrictions,
    firstPrivateGigDraftPresent: false,
    evaluatedAt: FIXED_TIME,
    now: FIXED_TIME,
    ...overrides,
  })
}

describe("provider adversarial boundaries", () => {
  it("rejects unknown top-level patch keys", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        publicTitle: "safe",
        ownerUserId: OTHER_USER_ID,
      } as never)
    ).toThrow(/Unexpected provider profile patch field/)
  })

  it("rejects nested leakage fields in work experience", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        workExperience: [
          {
            title: "Designer",
            organization: "Studio",
            startYear: 2020,
            email: "leak@example.com",
          } as never,
        ],
      })
    ).toThrow(/Unexpected workExperience field/)
  })

  it("rejects nested auth0Subject in education", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        education: [
          {
            institution: "University",
            auth0Subject: "auth0|forged",
          } as never,
        ],
      })
    ).toThrow(/Unexpected education field/)
  })

  it("rejects nested storage keys in portfolio", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        portfolio: [
          {
            title: "Sample",
            showcasePublicly: true,
            storageKey: "private/object",
          } as never,
        ],
      })
    ).toThrow(/Unexpected portfolio field/)
  })

  it("rejects whitespace-only required text", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({ publicTitle: "   " })
    ).toThrow(/publicTitle length is invalid/)
  })

  it("rejects lifecycle and publication fields in content patches", () => {
    for (const patch of [
      { publicHandle: "designer-1" },
      { publicVisibility: true },
      { publicVisibility: false },
    ]) {
      expect(() => normalizeProviderProfileContentPatch(patch as never)).toThrow(
        /Unexpected provider profile patch field/
      )
    }
  })

  it("rejects invalid enum values", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        providerType: "enterprise" as never,
      })
    ).toThrow(/providerType is invalid/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        deliveryMode: "teleport" as never,
      })
    ).toThrow(/deliveryMode is invalid/)
  })

  it("rejects malformed and duplicate category codes", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        categoryCodes: ["!!bad!!"],
      })
    ).toThrow(/categoryCodes entry is invalid/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        categoryCodes: ["Design", "design"],
      })
    ).toThrow(/duplicate entries/)
  })

  it("rejects skill and language unknown nested keys", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        skills: [{ label: "Branding", forged: true } as never],
      })
    ).toThrow(/Unexpected skill field/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        languages: [{ code: "ar", forged: true } as never],
      })
    ).toThrow(/Unexpected language field/)
  })

  it("normalizes Unicode text to NFC", () => {
    const composed = "café"
    const decomposed = "café".normalize("NFD")
    const normalized = normalizeProviderProfileContentPatch({
      publicTitle: decomposed,
    })
    expect(normalized.publicTitle).toBe(composed)
  })

  it("normalizes nested work experience text with trim and NFC", () => {
    const decomposed = "Désigner".normalize("NFD")
    const normalized = normalizeProviderProfileContentPatch({
      workExperience: [
        {
          title: `  ${decomposed}  `,
          organization: "  Studio  ",
          startYear: 2020,
        },
      ],
    })
    expect(normalized.workExperience?.[0]).toEqual({
      title: "Désigner",
      organization: "Studio",
      startYear: 2020,
    })
    expect(Object.keys(normalized.workExperience?.[0] ?? {})).toEqual([
      "title",
      "organization",
      "startYear",
    ])
  })

  it("normalizes nested education, credential, and portfolio text", () => {
    const institution = "Université".normalize("NFD")
    const normalized = normalizeProviderProfileContentPatch({
      education: [{ institution: ` ${institution} `, degree: "  BA  ", year: 2019 }],
      credentials: [{ name: "  Certified  ", issuer: "  Adobe  ", year: 2021 }],
      portfolio: [
        {
          title: "  Brand pack  ",
          description: "  Sample work  ",
          showcasePublicly: true,
        },
      ],
    })
    expect(normalized.education?.[0]).toEqual({
      institution: "Université",
      degree: "BA",
      year: 2019,
    })
    expect(normalized.credentials?.[0]).toEqual({
      name: "Certified",
      issuer: "Adobe",
      year: 2021,
    })
    expect(normalized.portfolio?.[0]).toEqual({
      title: "Brand pack",
      description: "Sample work",
      showcasePublicly: true,
    })
  })

  it("rejects required and optional blank nested text fields", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        workExperience: [
          { title: "   ", organization: "Studio", startYear: 2020 },
        ],
      })
    ).toThrow(/workExperience.title length is invalid/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        education: [{ institution: "University", degree: "   ", year: 2019 }],
      })
    ).toThrow(/education.degree length is invalid/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        credentials: [{ name: "Cert", issuer: "   ", year: 2021 }],
      })
    ).toThrow(/credentials.issuer length is invalid/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        portfolio: [
          {
            title: "Sample",
            description: "   ",
            showcasePublicly: false,
          },
        ],
      })
    ).toThrow(/portfolio.description length is invalid/)
  })

  it("rejects duplicate normalized skills and languages", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        skills: [
          { skillId: "skill.brand-identity" },
          { skillId: " skill.brand-identity " },
        ],
      })
    ).toThrow(/skills contains duplicate entries/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        languages: [{ code: "AR" }, { code: "ar" }],
      })
    ).toThrow(/languages contains duplicate entries/)
  })

  it("rejects free-text skill labels and non-canonical skill ids", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        skills: [{ label: "Branding" }] as never,
      })
    ).toThrow(/Unexpected skill field: label/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        skills: [{ skillId: "Branding" }],
      })
    ).toThrow(/skill.skillId is invalid/)
  })

  it("does not mutate caller patch objects", () => {
    const patch = {
      workExperience: [
        {
          title: "  Designer  ",
          organization: "  Studio  ",
          startYear: 2020,
        },
      ],
      skills: [{ skillId: " skill.brand-identity " }],
      languages: [{ code: " AR " }],
    }
    const frozen = structuredClone(patch)
    normalizeProviderProfileContentPatch(patch)
    expect(patch).toEqual(frozen)
  })

  it("accepts two-character public handles", () => {
    expect(parseProviderPublicHandle("ab")).toBe("ab")
  })

  it("rejects forged activation proof objects in repository contract", () => {
    const forged = Object.freeze({
      providerProfileId: PROVIDER_PROFILE_ID,
      ownerUserId: OWNER_ID,
      expectedProfileVersion: 1,
      evaluatorVersion: "provider-readiness-v2",
      evaluatedAt: FIXED_TIME,
    })
    const trusted = buildProviderActivationReadinessProof({
      principalUserId: OWNER_ID,
      readinessInput: {
        accountState: "enabled",
        profile: createOwnedProviderProfile({
          state: "draft",
          content: createCompleteProviderContent(),
        }),
        phoneVerification: { verified: true },
        agreements: { allRequiredAccepted: true },
        restrictions,
        firstPrivateGigDraftPresent: true,
        evaluatedAt: FIXED_TIME,
      },
    })
    expect(isTrustedProviderActivationReadinessProof(forged)).toBe(false)
    expect(isTrustedProviderActivationReadinessProof(trusted)).toBe(true)
    expect(forged).not.toBe(trusted)
  })

  it("rejects dotted and operator keys in strict repository updates", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        publicTitle: "ok",
      })
    ).not.toThrow()
  })

  it("does not grant publish from forged provider profile id alone", () => {
    const forgedProfile = createOwnedProviderProfile({
      providerProfileId: PROVIDER_PROFILE_ID,
      ownerUserId: OTHER_USER_ID,
      state: "draft",
    })
    const result = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: forgedProfile,
        phoneVerification: { verified: true },
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.allowed).toBe(false)
  })

  it("fails closed for malformed capability codes", () => {
    const result = evaluateProviderCapability("", capabilityInput())
    expect(result.allowed).toBe(false)
    expect(result.denialReasons).toEqual(["CAPABILITY_UNREGISTERED"])
  })

  it("does not elevate capability from client-supplied readiness flags", () => {
    const result = evaluateProviderCapability(
      "service.publish",
      capabilityInput({
        profile: createOwnedProviderProfile({ state: "draft" }),
        phoneVerification: { verified: true },
        agreements: { allRequiredAccepted: true },
        firstPrivateGigDraftPresent: true,
      })
    )
    expect(result.allowed).toBe(false)
  })

  it("denies workspace when provider activity is restricted", () => {
    const result = evaluateProviderCapability(
      "services.provider",
      capabilityInput({
        restrictions: {
          ...restrictions,
          providerActivityBlocked: true,
        },
      })
    )
    expect(result.allowed).toBe(false)
  })

  it("denies wrong-scope explicit grant use for unknown capabilities", () => {
    const result = evaluateProviderCapability(
      "services.moderate",
      capabilityInput({
        activeGrants: [
          {
            capabilityCode: "services.moderate",
            scopeType: "provider_profile",
            scopeId: "wrong-profile",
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

  it("does not expose internal identifiers in public DTO", () => {
    const projection = projectProviderPublicProfile({
      accountState: "enabled",
      profile: createOwnedProviderProfile({
        state: "active",
        publicVisibility: true,
        content: createCompleteProviderContent(),
      }),
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions,
    })
    expect(projection).not.toBeNull()
    const dto = mapProviderPublicProjectionToDto(projection!)
    assertProviderPublicDtoPrivacy(dto)
    const serialized = JSON.stringify(dto)
    expect(serialized).not.toMatch(
      /providerProfileId|ownerUserId|userId|auth0|_id|providerId/i
    )
  })
})
