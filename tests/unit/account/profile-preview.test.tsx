import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { AccountProfilePreviewContent } from "@/components/jnbk/account/account-profile-preview-content"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const safeProfile = Object.freeze({
  displayName: "Fahad",
  bio: "Product designer based in Riyadh.",
  avatarUrl: null,
})

describe("Owner-only profile preview", () => {
  it.each(["en", "ar"] as const)(
    "renders saved public-safe fields with neutral preview copy for %s",
    async (locale) => {
      const dictionary = await getDictionary(locale)

      render(
        <AccountProfilePreviewContent
          locale={locale}
          dictionary={dictionary}
          profile={safeProfile}
        />
      )

      expect(screen.getAllByText(safeProfile.displayName).length).toBeGreaterThan(0)
      expect(screen.getAllByText(safeProfile.bio).length).toBeGreaterThan(0)
      expect(screen.getAllByText(dictionary.profilePreviewNotice).length).toBeGreaterThan(0)
      expect(document.body).not.toHaveTextContent(dictionary.profileCenterNotPublished)
      expect(
        screen.getByRole("button", { name: dictionary.profilePreviewBackToProfile })
      ).toHaveAttribute("href", `/${locale}/dashboard/profile`)
      expect(document.querySelector("[data-owner-preview-banner]")).toBeInTheDocument()
      expect(document.querySelector("[data-public-profile-body]")).toBeInTheDocument()
      const publicAvatar = document.querySelector(
        "[data-public-profile-identity] [data-slot='avatar']"
      )
      expect(publicAvatar).toHaveClass("rounded-full", "!size-24", "after:hidden")
      expect(publicAvatar).not.toHaveAttribute("data-size", "lg")
      const compactPreviewCardAvatar = document.querySelector(
        ".marketplace-card [data-slot='avatar']"
      )
      expect(compactPreviewCardAvatar).toHaveClass("size-12")
      expect(publicAvatar).not.toHaveClass("rounded-[8px]")
      expect(document.querySelector("[data-dashboard-sidebar]")).toBeNull()
      expect(document.querySelector("[data-dashboard-header]")).toBeNull()
      expect(document.body).not.toHaveTextContent("@")
      expect(document.body).not.toHaveTextContent("auth0")
      expect(document.body).not.toHaveTextContent("private-user")
    }
  )

  it("does not expose edit controls or fake public profile links", async () => {
    const dictionary = await getDictionary("en")

    render(
      <AccountProfilePreviewContent
        locale="en"
        dictionary={dictionary}
        profile={safeProfile}
      />
    )

    expect(screen.queryByRole("button", { name: dictionary.accountProfileSave })).toBeNull()
    expect(document.querySelector('a[href^="/u/"]')).toBeNull()
    expect(document.querySelector('a[href*="/public-profile"]')).toBeNull()
    expect(
      screen.queryByText(dictionary.profilePreviewServicesUnavailable)
    ).toBeNull()
  })
})
