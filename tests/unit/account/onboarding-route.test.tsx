import type { ReactNode } from "react"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getWorkspaceAccess: vi.fn(),
  loadCurrentOwnerOnboardingPageData: vi.fn(),
  getMarketplaceWorkspaceSummaryV1: vi.fn(),
  routerReplace: vi.fn(),
  redirect: vi.fn((destination: string) => {
    throw new Error(`redirect:${destination}`)
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found")
  }),
}))

vi.mock("@/lib/auth/workspace-access", () => ({
  getWorkspaceAccess: mocks.getWorkspaceAccess,
}))

vi.mock("@/lib/account/onboarding/current-owner", () => ({
  loadCurrentOwnerOnboardingPageData: mocks.loadCurrentOwnerOnboardingPageData,
}))

vi.mock("@/lib/account/marketplace-workspace-summary", () => ({
  getMarketplaceWorkspaceSummaryV1: mocks.getMarketplaceWorkspaceSummaryV1,
}))

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: mocks.notFound,
  useRouter: () => ({ replace: mocks.routerReplace }),
  usePathname: () => "/en/onboarding",
}))

import OnboardingLayout from "@/app/[locale]/(onboarding)/layout"
import OnboardingPage from "@/app/[locale]/(onboarding)/onboarding/page"
import DashboardOverviewPage from "@/app/[locale]/(workspace)/dashboard/page"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const incompletePrincipal = Object.freeze({
  userId: "11111111-1111-4111-8111-111111111111",
  accountState: "enabled" as const,
  onboardingState: "not_started" as const,
  locale: "en" as const,
  identityLinkId: "22222222-2222-4222-8222-222222222222",
  authenticatedAt: new Date("2026-08-16T00:00:00.000Z"),
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe("first-login onboarding route authority", () => {
  it.each(["en", "ar"] as const)(
    "redirects a guest through the controlled localized sign-in path for %s",
    async (locale) => {
      mocks.loadCurrentOwnerOnboardingPageData.mockResolvedValue({
        status: "guest",
      })

      await expect(
        OnboardingPage({ params: Promise.resolve({ locale }) })
      ).rejects.toThrow("redirect:")

      expect(mocks.redirect).toHaveBeenCalledWith(
        `/auth/login?returnTo=%2F${locale}%2Fonboarding`
      )
      expect(mocks.loadCurrentOwnerOnboardingPageData).toHaveBeenCalledOnce()
    }
  )

  it("preserves a strict localized continuation through guest sign-in", async () => {
    mocks.loadCurrentOwnerOnboardingPageData.mockResolvedValue({
      status: "guest",
    })

    await expect(
      OnboardingPage({
        params: Promise.resolve({ locale: "ar" }),
        searchParams: Promise.resolve({
          returnTo: "/ar/dashboard?from=login",
        }),
      })
    ).rejects.toThrow("redirect:")

    expect(mocks.redirect).toHaveBeenCalledWith(
      "/auth/login?returnTo=%2Far%2Fdashboard%3Ffrom%3Dlogin"
    )
  })

  it("redirects a completed account to its workspace without resetting profile state", async () => {
    mocks.loadCurrentOwnerOnboardingPageData.mockResolvedValue({
      status: "authenticated",
      principal: { ...incompletePrincipal, onboardingState: "completed" },
      registrationProfileHints: {},
      onboarding: null,
    })

    await expect(
      OnboardingPage({ params: Promise.resolve({ locale: "en" }) })
    ).rejects.toThrow("redirect:/en/dashboard")

    expect(mocks.loadCurrentOwnerOnboardingPageData).toHaveBeenCalledOnce()
  })

  it("continues a completed account to the strict requested product path", async () => {
    mocks.loadCurrentOwnerOnboardingPageData.mockResolvedValue({
      status: "authenticated",
      principal: { ...incompletePrincipal, onboardingState: "completed" },
      registrationProfileHints: {},
      onboarding: null,
    })

    await expect(
      OnboardingPage({
        params: Promise.resolve({ locale: "en" }),
        searchParams: Promise.resolve({
          returnTo: "/ar/profile?from=login#saved",
        }),
      })
    ).rejects.toThrow("redirect:/ar/profile?from=login#saved")
  })

  it("rejects duplicate continuation authority", async () => {
    mocks.loadCurrentOwnerOnboardingPageData.mockResolvedValue({
      status: "authenticated",
      principal: { ...incompletePrincipal, onboardingState: "completed" },
      registrationProfileHints: {},
      onboarding: null,
    })

    await expect(
      OnboardingPage({
        params: Promise.resolve({ locale: "en" }),
        searchParams: Promise.resolve({
          returnTo: ["/ar/profile", "https://attacker.example"],
        }),
      })
    ).rejects.toThrow("redirect:/en/dashboard")
  })

  it("uses a fresh safe name hint only as unsaved form state and allowlists the client DTO", async () => {
    const dictionary = await getDictionary("en")
    mocks.loadCurrentOwnerOnboardingPageData.mockResolvedValue({
      status: "authenticated",
      principal: incompletePrincipal,
      registrationProfileHints: { displayNameHint: "Fahad Bassam" },
      onboarding: {
        ok: true,
        value: {
          displayName: "Member",
          bio: "",
          locale: "en",
          intents: [],
          expectedUserVersion: 1,
          expectedProfileVersion: 1,
          email: "never-render@example.com",
          userId: "never-render-user-id",
        },
      },
    })

    const result = await OnboardingPage({
      params: Promise.resolve({ locale: "en" }),
    })
    render(result as ReactNode)

    expect(
      screen.getByLabelText(dictionary.onboardingDisplayNameLabel)
    ).toHaveValue("Fahad Bassam")
    expect(document.body).not.toHaveTextContent("Member")
    expect(document.body).not.toHaveTextContent("never-render@example.com")
    expect(document.body).not.toHaveTextContent("never-render-user-id")
    expect(mocks.loadCurrentOwnerOnboardingPageData).toHaveBeenCalledOnce()
  })

  it("fails closed with recovery actions when current owner data is unavailable", async () => {
    const dictionary = await getDictionary("en")
    mocks.loadCurrentOwnerOnboardingPageData.mockResolvedValue({
      status: "authenticated",
      principal: incompletePrincipal,
      registrationProfileHints: {},
      onboarding: {
        ok: false,
        code: "DEPENDENCY_UNAVAILABLE",
      },
    })

    const result = await OnboardingPage({
      params: Promise.resolve({ locale: "en" }),
    })
    render(result as ReactNode)

    expect(
      screen.getByText(dictionary.authenticationUnavailableTitle)
    ).toBeVisible()
    expect(
      screen.getByRole("link", { name: dictionary.onboardingBrowseJnbk })
    ).toHaveAttribute("href", "/en")
    expect(document.querySelector("[data-onboarding-registration]")).toBeNull()
  })

  it("renders a focused localized shell with only identity, language, and sign out", async () => {
    const dictionary = await getDictionary("en")
    const result = await OnboardingLayout({
      params: Promise.resolve({ locale: "en" }),
      children: <main id="main-content">Registration</main>,
    })

    render(result)

    expect(
      screen.getByRole("link", { name: dictionary.wordmarkAlt })
    ).toHaveAttribute("href", "/en")
    expect(
      screen.getByRole("button", {
        name: dictionary.localeSwitchToArabic,
      })
    ).toBeVisible()
    expect(
      screen.getByRole("link", { name: dictionary.onboardingSignOut })
    ).toHaveAttribute("href", "/auth/logout?returnTo=%2Fen")
    expect(screen.queryByText(dictionary.navShop)).toBeNull()
    expect(screen.queryByText(dictionary.navServices)).toBeNull()
    expect(screen.queryByText(dictionary.navCart)).toBeNull()
  })

  it("redirects an incomplete account before a protected leaf starts private loading", async () => {
    mocks.getWorkspaceAccess.mockResolvedValue({
      status: "authenticated",
      principal: incompletePrincipal,
    })

    await expect(
      DashboardOverviewPage({ params: Promise.resolve({ locale: "en" }) })
    ).rejects.toThrow("redirect:/en/onboarding")

    expect(mocks.getMarketplaceWorkspaceSummaryV1).not.toHaveBeenCalled()
  })
})
