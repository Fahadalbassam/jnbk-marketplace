import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { AccountProfilePreviewContent } from "@/components/jnbk/account/account-profile-preview-content"
import { PublicMarketplaceProfileView } from "@/components/jnbk/profile/public-marketplace-profile-view"
import type { ProviderPublicDto } from "@/lib/contracts/providers/public-projection"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import {
  assertPublicMarketplaceProfilePrivacy,
  projectBaseProfilePreview,
  projectEligibleProviderPublication,
  projectProviderPublicDtoToMarketplaceProfile,
} from "@/lib/profile/public-marketplace-profile"
import { createOwnedProviderProfile } from "@/tests/unit/domain/providers/test-fixtures"

const safeBaseProfile = Object.freeze({
  displayName: "Fahad",
  bio: "A public-safe biography.",
  avatarUrl: null,
})

describe("shared public marketplace profile renderer", () => {
  it.each(["en", "ar"] as const)(
    "uses the exact same profile body for public and owner preview wrappers in %s",
    async (locale) => {
      const dictionary = await getDictionary(locale)
      const safeProjection = projectBaseProfilePreview(safeBaseProfile)

      const publicView = render(
        <PublicMarketplaceProfileView
          locale={locale}
          dictionary={dictionary}
          profile={safeProjection}
        />
      )
      const publicBody = publicView.container.querySelector(
        "[data-public-profile-body]"
      )?.outerHTML
      publicView.unmount()

      const ownerView = render(
        <AccountProfilePreviewContent
          locale={locale}
          dictionary={dictionary}
          profile={safeBaseProfile}
        />
      )
      const ownerBody = ownerView.container.querySelector(
        "[data-public-profile-body]"
      )?.outerHTML

      expect(ownerBody).toBe(publicBody)
      expect(
        ownerView.container.querySelector("[data-owner-preview-banner]")
      ).not.toBeNull()
      expect(
        ownerView.container.querySelector("[data-dashboard-sidebar]")
      ).toBeNull()
      expect(
        ownerView.container.querySelector("[data-dashboard-header]")
      ).toBeNull()
    }
  )

  it("strips cache/internal projection data and preserves only public-safe content", () => {
    const provider: ProviderPublicDto = Object.freeze({
      publicHandle: "studio-one",
      displayName: "Studio One",
      avatarUrl: null,
      publicTitle: "Product photographer",
      publicSummary: "Public summary",
      categoryCodes: Object.freeze(["creative"]),
      serviceTypeCodes: Object.freeze(["photography"]),
      deliveryMode: "remote",
      regionCode: null,
      city: "Riyadh",
      serviceAreaSummary: null,
      skillIds: Object.freeze(["skill.photography"]),
      languages: Object.freeze(["ar", "en"]),
      workExperience: Object.freeze([
        Object.freeze({
          title: "Photographer",
          organization: "Studio One",
          startYear: 2020,
        }),
      ]),
      education: Object.freeze([]),
      credentials: Object.freeze([
        Object.freeze({
          name: "Lighting course",
          issuer: "Training studio",
          year: 2023,
          trustLabel: "PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK",
        }),
      ]),
      portfolio: Object.freeze([
        Object.freeze({ title: "Catalog set", description: null }),
      ]),
      availabilitySummary: "Available for scoped projects",
      profileVersion: 47,
      verifiedBadgeActive: false,
    })

    const renderModel = projectProviderPublicDtoToMarketplaceProfile(provider, [
      "Photography",
    ])
    expect(renderModel.skills).toEqual(["Photography"])
    expect(JSON.stringify(renderModel)).not.toContain("skill.photography")
    expect(() =>
      assertPublicMarketplaceProfilePrivacy(renderModel)
    ).not.toThrow()
    expect(JSON.stringify(renderModel)).not.toContain("profileVersion")
    expect(JSON.stringify(renderModel)).not.toContain("providerProfileId")
    expect(JSON.stringify(renderModel)).not.toContain("userId")
    expect(JSON.stringify(renderModel)).not.toContain("auth0Subject")
    expect(renderModel.portfolio).toEqual([
      { title: "Catalog set", description: null },
    ])
  })

  it("inherits an anywhere-wrap guard for bounded user-authored content", async () => {
    const dictionary = await getDictionary("en")
    const longDisplayName = "N".repeat(80)
    const longBiography = "B".repeat(2_000)
    const longCategory = "C".repeat(48)
    const longSkill = "S".repeat(64)
    const baseProjection = projectBaseProfilePreview({
      displayName: longDisplayName,
      bio: longBiography,
      avatarUrl: null,
    })
    const view = render(
      <PublicMarketplaceProfileView
        locale="en"
        dictionary={dictionary}
        profile={{
          ...baseProjection,
          categories: [longCategory],
          skills: [longSkill],
        }}
      />
    )

    const body = view.container.querySelector("[data-public-profile-body]")
    expect(body).toHaveClass("[overflow-wrap:anywhere]")
    expect(body).toHaveTextContent(longDisplayName)
    expect(body).toHaveTextContent(longBiography)
    expect(
      view.getByText(longCategory).closest('[data-slot="badge"]')
    ).toHaveClass("whitespace-normal")
    expect(
      view.getByText(longSkill).closest('[data-slot="badge"]')
    ).toHaveClass("whitespace-normal")
  })

  it.each(["en", "ar"] as const)(
    "does not render the compatibility display name in %s",
    async (locale) => {
      const dictionary = await getDictionary(locale)
      const projection = projectBaseProfilePreview({
        displayName: "  Member  ",
        bio: "Saved public-safe biography",
        avatarUrl: null,
      })
      const view = render(
        <PublicMarketplaceProfileView
          locale={locale}
          dictionary={dictionary}
          profile={projection}
        />
      )

      expect(projection.displayName).toBe("")
      expect(view.container).not.toHaveTextContent("Member")
      expect(
        view.getAllByText(dictionary.profileCenterIncomplete)
      ).not.toHaveLength(0)
    }
  )

  it("fails closed instead of rendering a draft provider to a visitor", () => {
    const result = projectEligibleProviderPublication(
      {
        accountState: "enabled",
        profile: createOwnedProviderProfile({ state: "draft" }),
        display: { displayName: "Draft provider", avatarUrl: null },
        verificationTier: null,
        restrictions: {
          providerActivityBlocked: false,
          publicationBlocked: false,
          publicProfileBlocked: false,
        },
      },
      []
    )

    expect(result).toBeNull()
  })
})
