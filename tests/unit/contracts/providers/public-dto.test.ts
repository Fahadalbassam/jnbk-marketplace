import { describe, expect, it } from "vitest"

import {
  assertProviderPublicDtoPrivacy,
  mapProviderPublicProjectionToDto,
} from "@/lib/contracts/providers/public-projection"
import { projectProviderPublicProfile } from "@/lib/domain/providers/public-projection"
import { CREDENTIAL_PUBLIC_TRUST_LABEL } from "@/lib/domain/providers/types"
import {
  createCompleteProviderContent,
  createOwnedProviderProfile,
  PROVIDER_PROFILE_ID,
} from "@/tests/unit/domain/providers/test-fixtures"

describe("provider public DTO contract", () => {
  it("maps public projection to an allowlisted DTO", () => {
    const projection = projectProviderPublicProfile({
      accountState: "enabled",
      profile: createOwnedProviderProfile({
        state: "active",
        publicVisibility: true,
        content: createCompleteProviderContent(),
      }),
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions: {
        providerActivityBlocked: false,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
    })
    expect(projection).not.toBeNull()
    const dto = mapProviderPublicProjectionToDto(projection!)
    expect(dto.credentials[0]?.trustLabel).toBe(
      CREDENTIAL_PUBLIC_TRUST_LABEL
    )
    expect(Object.keys(dto)).not.toContain("userId")
    expect(Object.keys(dto)).not.toContain("ownerUserId")
    expect(Object.keys(dto)).not.toContain("providerId")
    expect(Object.keys(dto)).not.toContain("providerProfileId")
    expect(Object.keys(dto)).not.toContain("_id")
    assertProviderPublicDtoPrivacy(dto)
  })

  it("does not expose storage identifiers through publicHandle-only DTO", () => {
    const projection = projectProviderPublicProfile({
      accountState: "enabled",
      profile: createOwnedProviderProfile({
        providerProfileId: PROVIDER_PROFILE_ID,
        state: "active",
        publicVisibility: true,
        content: createCompleteProviderContent(),
      }),
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions: {
        providerActivityBlocked: false,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
    })
    const dto = mapProviderPublicProjectionToDto(projection!)
    expect(dto.publicHandle).toBe("designer-1")
    expect(JSON.stringify(dto)).not.toContain(PROVIDER_PROFILE_ID)
  })
})
