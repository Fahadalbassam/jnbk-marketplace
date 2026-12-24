import { describe, expect, it, vi } from "vitest"

const navigationMocks = vi.hoisted(() => ({
  redirect: vi.fn((destination: string) => {
    throw new Error(`redirect:${destination}`)
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found")
  }),
}))

vi.mock("next/navigation", () => navigationMocks)

import AccountCompatibilityPage from "@/app/[locale]/(compat)/account/page"
import AccountAddressesCompatibilityPage from "@/app/[locale]/(compat)/account/addresses/page"
import AccountNotificationsCompatibilityPage from "@/app/[locale]/(compat)/account/notifications/page"
import AccountProfileCompatibilityPage from "@/app/[locale]/(compat)/account/profile/page"
import AccountSecurityCompatibilityPage from "@/app/[locale]/(compat)/account/security/page"
import AccountSettlementCompatibilityPage from "@/app/[locale]/(compat)/account/settlement/page"

const redirects = [
  {
    source: "account",
    page: AccountCompatibilityPage,
    destination: "dashboard",
  },
  {
    source: "account/profile",
    page: AccountProfileCompatibilityPage,
    destination: "dashboard/profile",
  },
  {
    source: "account/security",
    page: AccountSecurityCompatibilityPage,
    destination: "dashboard/settings/security",
  },
  {
    source: "account/addresses",
    page: AccountAddressesCompatibilityPage,
    destination: "dashboard/settings/addresses",
  },
  {
    source: "account/notifications",
    page: AccountNotificationsCompatibilityPage,
    destination: "dashboard/settings/notifications",
  },
  {
    source: "account/settlement",
    page: AccountSettlementCompatibilityPage,
    destination: "dashboard/settings/settlement",
  },
] as const

describe("temporary account compatibility redirects", () => {
  it.each(
    (["en", "ar"] as const).flatMap((locale) =>
      redirects.map((entry) => ({ locale, ...entry }))
    )
  )(
    "/$locale/$source uses Next redirect() for /$locale/$destination",
    async ({ locale, page, destination }) => {
      navigationMocks.redirect.mockClear()
      navigationMocks.notFound.mockClear()

      await expect(
        page({ params: Promise.resolve({ locale }) })
      ).rejects.toThrow(`redirect:/${locale}/${destination}`)

      expect(navigationMocks.redirect).toHaveBeenCalledWith(
        `/${locale}/${destination}`
      )
      expect(navigationMocks.notFound).not.toHaveBeenCalled()
    }
  )

  it("validates locale before redirecting", async () => {
    navigationMocks.redirect.mockClear()
    navigationMocks.notFound.mockClear()

    await expect(
      AccountCompatibilityPage({
        params: Promise.resolve({ locale: "fr" }),
      })
    ).rejects.toThrow("not-found")

    expect(navigationMocks.redirect).not.toHaveBeenCalled()
    expect(navigationMocks.notFound).toHaveBeenCalledOnce()
  })
})
