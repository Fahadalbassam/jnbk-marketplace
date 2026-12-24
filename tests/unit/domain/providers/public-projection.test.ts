import { describe, expect, it } from "vitest"

import {
  assertPublicProjectionAllowlist,
  canProjectProviderPublicly,
  projectProviderPublicProfile,
} from "@/lib/domain/providers/public-projection"
import { projectProviderPrivateOwnerProfile } from "@/lib/providers/onboarding/private-projection"
import { CREDENTIAL_PUBLIC_TRUST_LABEL } from "@/lib/domain/providers/types"
import {
  createCompleteProviderContent,
  createOwnedProviderProfile,
  FIXED_TIME,
} from "@/tests/unit/domain/providers/test-fixtures"

const restrictions = Object.freeze({
  providerActivityBlocked: false,
  publicationBlocked: false,
  publicProfileBlocked: false,
})

describe("provider public and private projections", () => {
  it("projects only allowlisted public fields", () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    const publicProjection = projectProviderPublicProfile({
      accountState: "enabled",
      profile,
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions,
    })
    expect(publicProjection).not.toBeNull()
    assertPublicProjectionAllowlist(
      publicProjection as unknown as Record<string, unknown>
    )
    expect(publicProjection?.credentials[0]?.trustLabel).toBe(
      CREDENTIAL_PUBLIC_TRUST_LABEL
    )
    expect(publicProjection).not.toHaveProperty("providerId")
  })

  it("does not expose phone, email, internal ids, grants, or risk fields", () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    const publicProjection = projectProviderPublicProfile({
      accountState: "enabled",
      profile,
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions,
    })
    const serialized = JSON.stringify(publicProjection)
    expect(serialized).not.toMatch(
      /userId|email|phone|auth0|grant|risk|providerProfileId|ownerUserId|_id/i
    )
  })

  it("reconstructs work experience and education without extra fields", () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    const publicProjection = projectProviderPublicProfile({
      accountState: "enabled",
      profile,
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions,
    })
    expect(publicProjection?.workExperience[0]).toEqual({
      title: "Designer",
      organization: "Studio",
      startYear: 2020,
    })
    expect(publicProjection?.education[0]).toEqual({
      institution: "University",
      degree: "BA",
      year: 2019,
    })
  })

  it("preserves Arabic and English text safely", () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    const publicProjection = projectProviderPublicProfile({
      accountState: "enabled",
      profile,
      display: { displayName: "مصمم", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions,
    })
    expect(publicProjection?.publicTitle).toContain("مصمم")
    expect(publicProjection?.publicSummary).toContain("bilingual")
  })

  it("does not publicly project draft or restricted visibility profiles", () => {
    const draft = createOwnedProviderProfile({
      state: "draft",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    expect(
      canProjectProviderPublicly({
        accountState: "enabled",
        profile: draft,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions,
      })
    ).toBe(false)

    const blocked = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    expect(
      projectProviderPublicProfile({
        accountState: "enabled",
        profile: blocked,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions: {
          ...restrictions,
          publicProfileBlocked: true,
        },
      })
    ).toBeNull()
  })

  it("does not publicly project the internal compatibility display name", () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    const input = {
      accountState: "enabled" as const,
      profile,
      display: { displayName: "  Member  ", avatarUrl: null },
      verificationTier: { tier: "standard" as const },
      restrictions,
    }

    expect(canProjectProviderPublicly(input)).toBe(false)
    expect(projectProviderPublicProfile(input)).toBeNull()
  })

  it("does not publicly project a legacy email-shaped display name", () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    const input = {
      accountState: "enabled" as const,
      profile,
      display: { displayName: "owner@example.com", avatarUrl: null },
      verificationTier: { tier: "standard" as const },
      restrictions,
    }

    expect(canProjectProviderPublicly(input)).toBe(false)
    expect(projectProviderPublicProfile(input)).toBeNull()
  })

  it("does not publicly project suspended or deleted accounts", () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: createCompleteProviderContent(),
    })
    expect(
      canProjectProviderPublicly({
        accountState: "suspended",
        profile,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions,
      })
    ).toBe(false)
    expect(
      canProjectProviderPublicly({
        accountState: "deleted",
        profile,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions,
      })
    ).toBe(false)
  })

  it("does not publicly project active profile missing delivery mode", () => {
    const content = createCompleteProviderContent()
    const incomplete = Object.freeze({ ...content, deliveryMode: null })
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: incomplete,
    })
    expect(
      canProjectProviderPublicly({
        accountState: "enabled",
        profile,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions,
      })
    ).toBe(false)
    expect(
      projectProviderPublicProfile({
        accountState: "enabled",
        profile,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions,
      })
    ).toBeNull()
  })

  it("does not publicly project active profile missing availability", () => {
    const content = createCompleteProviderContent()
    const incomplete = Object.freeze({ ...content, availabilitySummary: null })
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: incomplete,
    })
    expect(
      canProjectProviderPublicly({
        accountState: "enabled",
        profile,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions,
      })
    ).toBe(false)
  })

  it("does not publicly project active profile missing category or service type", () => {
    const content = createCompleteProviderContent()
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: Object.freeze({ ...content, categoryCodes: [] }),
    })
    expect(
      canProjectProviderPublicly({
        accountState: "enabled",
        profile,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions,
      })
    ).toBe(false)
  })

  it("does not publicly project active profile with blank normalized title", () => {
    const content = createCompleteProviderContent()
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: Object.freeze({ ...content, publicTitle: "   " }),
    })
    expect(
      canProjectProviderPublicly({
        accountState: "enabled",
        profile,
        display: { displayName: "Designer", avatarUrl: null },
        verificationTier: { tier: "standard" },
        restrictions,
      })
    ).toBe(false)
  })

  it("canonicalizes uppercase stored handle in projection", () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      publicHandle: "DESIGNER-1" as never,
      content: createCompleteProviderContent(),
    })
    const projection = projectProviderPublicProfile({
      accountState: "enabled",
      profile,
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions,
    })
    expect(projection?.publicHandle).toBe("designer-1")
  })

  it("does not let mutation of source arrays affect an existing projection", () => {
    const content = createCompleteProviderContent()
    const mutableContent = {
      ...content,
      categoryCodes: [...content.categoryCodes],
      serviceTypeScopes: [...content.serviceTypeScopes],
      skills: [...content.skills],
      languages: [...content.languages],
      workExperience: [...content.workExperience],
      education: [...content.education],
      credentials: [...content.credentials],
      portfolio: [...content.portfolio],
    }
    const profile = createOwnedProviderProfile({
      state: "active",
      publicVisibility: true,
      content: mutableContent,
    })
    const projection = projectProviderPublicProfile({
      accountState: "enabled",
      profile,
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions,
    })
    expect(projection).not.toBeNull()
    mutableContent.categoryCodes.push("forged")
    mutableContent.serviceTypeScopes.push({
      categoryKey: "forged",
      groupKey: "forged",
      valueKeys: ["forged"],
    })
    mutableContent.skills.push({ skillId: "skill.forged" })
    mutableContent.languages.push({ code: "xx" })
    mutableContent.workExperience.push({
      title: "forged",
      organization: "forged",
      startYear: 2024,
    })
    mutableContent.education.push({ institution: "forged" })
    mutableContent.credentials.push({ name: "forged" })
    mutableContent.portfolio.push({
      title: "forged",
      showcasePublicly: true,
    })
    expect(projection?.categoryCodes).toEqual(["graphics-design.logo-design"])
    expect(projection?.serviceTypeCodes).toEqual([])
    expect(projection?.skillIds).toEqual(["skill.brand-identity"])
    expect(projection?.languages).toEqual(["ar", "en"])
    expect(projection?.workExperience).toHaveLength(1)
    expect(projection?.education).toHaveLength(1)
    expect(projection?.credentials).toHaveLength(1)
    expect(projection?.portfolio).toHaveLength(1)
  })

  it("minimizes private owner projection sensitive data", () => {
    const privateProjection = projectProviderPrivateOwnerProfile({
      accountState: "enabled",
      profile: createOwnedProviderProfile({ state: "draft" }),
      phoneVerification: { verified: false },
      agreements: { allRequiredAccepted: false },
      restrictions,
      firstPrivateGigDraftPresent: false,
      resourceCounts: {
        activeGigs: 0,
        privateDraftGigs: 1,
        publicPortfolioItems: 0,
        experienceEntries: 1,
        educationEntries: 1,
        credentialEntries: 1,
        skills: 1,
        languages: 2,
      },
      verificationTier: { tier: "standard" },
      evaluatedAt: FIXED_TIME,
    })
    const serialized = JSON.stringify(privateProjection)
    expect(serialized).not.toMatch(
      /\bemail\b|\bphone\b|\biban\b|\bauth0\b|riskScore/i
    )
    expect(privateProjection.readiness.missingSteps.length).toBeGreaterThan(0)
    expect(privateProjection.readiness.readyForActivation).toBe(false)
  })
})
