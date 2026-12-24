import type { ReactNode } from "react"
import { readFileSync } from "node:fs"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  loadProviderOnboardingPageData: vi.fn(),
  redirect: vi.fn((destination: string) => {
    throw new Error(`redirect:${destination}`)
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found")
  }),
}))

vi.mock("@/lib/providers/onboarding/page-data", () => ({
  isProviderOnboardingAuthFailure: (value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    (value as { ok: boolean }).ok === false,
  isProviderOnboardingGuestFromFailure: (failure: { code?: string }) =>
    failure.code === "AUTHENTICATION_REQUIRED" ||
    failure.code === "SESSION_REVOKED" ||
    failure.code === "AUTHENTICATION_INVALID",
  loadProviderOnboardingPageData: mocks.loadProviderOnboardingPageData,
}))

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: mocks.notFound,
  usePathname: () => "/en/dashboard/services/provider/onboarding",
}))

import ProviderOnboardingLayout from "@/app/[locale]/(provider-onboarding)/layout"
import ProviderOnboardingPage from "@/app/[locale]/(provider-onboarding)/dashboard/services/provider/onboarding/page"
import { projectProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"
import { buildProviderOnboardingPresentationBootstrap } from "@/lib/providers/onboarding/presentation-bootstrap"
import { getDictionary } from "@/lib/i18n/get-dictionary"

function projection() {
  const result = projectProviderOnboardingV1({
    locale: "en",
    profile: null,
    restrictions: null,
    phoneVerification: null,
    agreements: null,
    firstPrivateGigDraftPresent: null,
    accountState: "enabled",
    evaluatedAt: new Date("2026-08-20T00:00:00.000Z"),
  })
  if (!result.ok) throw new Error("projection failed")
  return result.value
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("provider onboarding route", () => {
  it("redirects guests through localized sign-in", async () => {
    mocks.loadProviderOnboardingPageData.mockResolvedValue({
      ok: false,
      code: "AUTHENTICATION_REQUIRED",
    })

    await expect(
      ProviderOnboardingPage({ params: Promise.resolve({ locale: "en" }) })
    ).rejects.toThrow("redirect:")

    expect(mocks.redirect).toHaveBeenCalledWith(
      "/auth/login?returnTo=%2Fen%2Fdashboard%2Fservices%2Fprovider%2Fonboarding"
    )
  })

  it.each(["SESSION_REVOKED", "AUTHENTICATION_INVALID"] as const)(
    "redirects %s sessions through localized sign-in recovery",
    async (code) => {
      mocks.loadProviderOnboardingPageData.mockResolvedValue({
        ok: false,
        code,
      })

      await expect(
        ProviderOnboardingPage({ params: Promise.resolve({ locale: "en" }) })
      ).rejects.toThrow("redirect:")

      expect(mocks.redirect).toHaveBeenCalledWith(
        "/auth/login?returnTo=%2Fen%2Fdashboard%2Fservices%2Fprovider%2Fonboarding"
      )
    }
  )

  it("renders authenticated NOT_STARTED introduction", async () => {
    mocks.loadProviderOnboardingPageData.mockResolvedValue({
      status: "authenticated",
      principal: {},
      projection: projection(),
      bootstrap: buildProviderOnboardingPresentationBootstrap("en"),
    })

    const dictionary = await getDictionary("en")
    const result = await ProviderOnboardingPage({
      params: Promise.resolve({ locale: "en" }),
    })
    render(result as ReactNode)

    expect(mocks.loadProviderOnboardingPageData).toHaveBeenCalledWith("en")
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: dictionary.providerOnboardingIntroTitle,
      })
    ).toBeVisible()
    expect(document.querySelector("[data-provider-onboarding-intro]")).not.toBeNull()
  })

  it("redirects active providers to the services workspace", async () => {
    mocks.loadProviderOnboardingPageData.mockResolvedValue({
      status: "authenticated",
      principal: { userId: "00000000-0000-4000-8000-000000000777" },
      projection: {
        ...projection(),
        status: "COMPLETED",
      },
      bootstrap: buildProviderOnboardingPresentationBootstrap("en"),
    })

    await expect(
      ProviderOnboardingPage({ params: Promise.resolve({ locale: "en" }) })
    ).rejects.toThrow("redirect:/en/dashboard/services")
  })

  it("does not expose harnessSection query authority in production routing", () => {
    const source = readFileSync(
      "app/[locale]/(provider-onboarding)/dashboard/services/provider/onboarding/page.tsx",
      "utf8"
    )

    expect(source).not.toContain("harnessSection")
    expect(source).not.toContain("searchParams")
  })

  it("uses the same focused onboarding shell as registration", async () => {
    const dictionary = await getDictionary("en")
    const result = await ProviderOnboardingLayout({
      params: Promise.resolve({ locale: "en" }),
      children: <main id="main-content">Provider onboarding</main>,
    })

    render(result)

    expect(
      screen.getByRole("link", { name: dictionary.wordmarkAlt })
    ).toHaveAttribute("href", "/en")
    expect(
      screen.getByRole("link", { name: dictionary.onboardingSignOut })
    ).toHaveAttribute("href", "/auth/logout?returnTo=%2Fen")
    expect(screen.queryByText(dictionary.navShop)).toBeNull()
    expect(screen.queryByText(dictionary.navServices)).toBeNull()
  })
})
