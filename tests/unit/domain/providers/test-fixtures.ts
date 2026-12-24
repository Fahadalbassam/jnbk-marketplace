import type { InternalUserId } from "@/lib/db/object-id"
import type {
  OwnedProviderProfile,
  ProviderProfileContent,
  ProviderProfileId,
  ProviderPublicHandle,
} from "@/lib/domain/providers/types"
import { createEmptyProviderProfileContent } from "@/lib/domain/providers/provider-profile"

export const OWNER_ID = "11111111-1111-4111-8111-111111111111" as InternalUserId
export const OTHER_USER_ID =
  "22222222-2222-4222-8222-222222222222" as InternalUserId
export const PROVIDER_PROFILE_ID =
  "33333333-3333-4333-8333-333333333333" as ProviderProfileId
export const GRANT_ID = "44444444-4444-4444-8444-444444444444"
export const ROLE_ASSIGNMENT_ID = "55555555-5555-4555-8555-555555555555"
export const FIXED_TIME = new Date("2026-08-05T11:00:00.000Z")

export function createCompleteProviderContent(): ProviderProfileContent {
  return Object.freeze({
    providerType: "individual",
    categoryCodes: ["graphics-design.logo-design"],
    serviceTypeScopes: [],
    deliveryMode: "remote",
    regionCode: "sa-riyadh",
    city: "Riyadh",
    serviceAreaSummary: "Greater Riyadh",
    publicTitle: "مصمم شعارات محترف",
    publicSummary: "Professional logo designer with bilingual delivery.",
    skills: [{ skillId: "skill.brand-identity" }],
    languages: [{ code: "ar" }, { code: "en" }],
    workExperience: [
      {
        title: "Designer",
        organization: "Studio",
        startYear: 2020,
      },
    ],
    education: [{ institution: "University", degree: "BA", year: 2019 }],
    credentials: [{ name: "Adobe Certified", issuer: "Adobe", year: 2021 }],
    portfolio: [
      {
        title: "Brand pack",
        description: "Sample work",
        showcasePublicly: true,
      },
    ],
    availabilitySummary: "Weekdays",
  })
}

export function createOwnedProviderProfile(
  overrides: Partial<OwnedProviderProfile> = {}
): OwnedProviderProfile {
  const content = overrides.content ?? createCompleteProviderContent()
  return Object.freeze({
    providerProfileId: PROVIDER_PROFILE_ID,
    ownerUserId: OWNER_ID,
    state: "draft",
    publicHandle: "designer-1" as ProviderPublicHandle,
    publicVisibility: false,
    content,
    version: 1,
    ...overrides,
  })
}

export function createDraftCandidateProfile(): OwnedProviderProfile {
  return createOwnedProviderProfile({
    state: "draft",
    content: createEmptyProviderProfileContent(),
  })
}
