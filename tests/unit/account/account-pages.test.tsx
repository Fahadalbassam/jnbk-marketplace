import { existsSync, readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { DashboardSignInGate } from "@/components/jnbk/dashboard/dashboard-sign-in-gate"
import type { WorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"
import { buildSignInUrl } from "@/lib/auth/sign-in-url"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { buildDashboardNavigation } from "@/lib/navigation/dashboard-nav"
import type { DashboardNavigationItem } from "@/lib/navigation/dashboard-nav"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
}))

function navigationSummary(
  shopAuthority: WorkspaceSummaryV1["shopSeller"]["authority"] = "NOT_ACTIVATED",
  providerAuthority: WorkspaceSummaryV1["servicesProvider"]["authority"] = "NOT_ACTIVATED"
): WorkspaceSummaryV1 {
  return {
    shopSeller: {
      authority: shopAuthority,
      surface: "NOT_IMPLEMENTED",
    },
    servicesProvider: {
      authority: providerAuthority,
      surface: "NOT_IMPLEMENTED",
    },
  } as WorkspaceSummaryV1
}

function projectedItems(
  navigation: Awaited<ReturnType<typeof buildDashboardNavigation>>
): DashboardNavigationItem[] {
  return navigation.flatMap((group) =>
    group.kind === "flat"
      ? [...group.items]
      : group.sections.flatMap((section) => [...section.items])
  )
}

describe("Dashboard workspace route and guest contracts", () => {
  it("renders the official localized Dialog with a canonical return path", async () => {
    const dictionary = await getDictionary("en")

    render(<DashboardSignInGate locale="en" dictionary={dictionary} />)

    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true")
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(
      screen.getByText(dictionary.accountSignInRequiredTitle)
    ).toBeInTheDocument()
    expect(
      screen.getByText(dictionary.accountSignInRequiredDescription)
    ).toBeInTheDocument()
    expect(screen.getByText(dictionary.signIn).closest("a")).toHaveAttribute(
      "href",
      buildSignInUrl("en", "/en/dashboard")
    )
    expect(
      screen.getByRole("button", {
        name: dictionary.dashboardBackToPublic,
      })
    ).toHaveClass("min-h-11")
    expect(document.querySelector("[data-slot='card']")).toBeNull()
    expect(document.querySelectorAll("main")).toHaveLength(1)
  })

  it("server-filters the exact enabled navigation without settlement or future links", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation(
      "en",
      dictionary,
      navigationSummary()
    )

    expect(
      projectedItems(navigation).flatMap((item) =>
        item.kind === "link" ? [[item.id, item.label, item.href]] : []
      )
    ).toEqual([
      ["dashboard", dictionary.navDashboard, "/en/dashboard"],
      ["messages", dictionary.dashboardInboxTitle, "/en/dashboard/messages"],
      ["shopBrowse", dictionary.dashboardBrowseProducts, "/en/shop"],
      ["servicesBrowse", dictionary.dashboardBrowseServices, "/en/services"],
      [
        "servicesProviderOnboarding",
        dictionary.dashboardProviderSetupEntryTitle,
        "/en/dashboard/services/provider/onboarding",
      ],
      ["profile", dictionary.navAccountProfile, "/en/dashboard/profile"],
      [
        "settings",
        dictionary.dashboardSettingsOverview,
        "/en/dashboard/settings",
      ],
      [
        "security",
        dictionary.navAccountSecurity,
        "/en/dashboard/settings/security",
      ],
      [
        "addresses",
        dictionary.navAccountAddresses,
        "/en/dashboard/settings/addresses",
      ],
      [
        "notifications",
        dictionary.navAccountNotifications,
        "/en/dashboard/settings/notifications",
      ],
    ])
    expect(JSON.stringify(navigation)).not.toMatch(
      /settlement|orders|listings|gigs|earnings|calendar|integrations/i
    )
  })

  it("omits unavailable seller rows and keeps provider setup explicit", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation(
      "en",
      dictionary,
      navigationSummary("AVAILABLE", "NEEDS_SETUP")
    )
    const statuses = projectedItems(navigation).filter(
      (item) => item.kind === "status"
    )

    expect(statuses).toHaveLength(0)
    expect(projectedItems(navigation)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "link",
          href: "/en/dashboard/services/provider/onboarding",
        }),
      ])
    )
    expect(navigation).toHaveLength(5)
    expect(navigation.some((group) => group.id === "settings")).toBe(true)
    expect(JSON.stringify(navigation)).not.toMatch(
      /coming later|orders|refunds|settlement|listings/i
    )
  })

  it("keeps parent workspace URLs as authenticated compatibility redirects", () => {
    const shopSource = readFileSync(
      "app/[locale]/(workspace)/dashboard/shop/page.tsx",
      "utf8"
    )
    const servicesSource = readFileSync(
      "app/[locale]/(workspace)/dashboard/services/page.tsx",
      "utf8"
    )

    expect(shopSource).toContain("getWorkspaceAccess()")
    expect(shopSource).toContain("redirect(`/${locale}/shop`)")
    expect(shopSource).not.toContain("DashboardMarketplaceWorkspaceContent")
    expect(servicesSource).toContain("getWorkspaceAccess()")
    expect(servicesSource).toContain("getProviderDashboardState(summary)")
    expect(servicesSource).toContain(
      "redirect(`/${locale}/dashboard/services/provider/gigs`)"
    )
    expect(servicesSource).toContain(
      "redirect(`/${locale}/dashboard/services/provider/onboarding`)"
    )
    expect(servicesSource).toContain("redirect(`/${locale}/services`)")
    expect(servicesSource).not.toContain("DashboardMarketplaceWorkspaceContent")
  })

  it("keeps settlement outside authenticated layout and non-enumerating", () => {
    const source = readFileSync(
      "app/[locale]/(restricted)/dashboard/settings/settlement/page.tsx",
      "utf8"
    )

    expect(source).toContain("notFound()")
    expect(source).not.toMatch(
      /generateMetadata|getWorkspaceAccess|loadSettlement|settlementBeneficiar|repository/i
    )
    expect(
      existsSync(
        "app/[locale]/(workspace)/dashboard/settings/settlement/page.tsx"
      )
    ).toBe(false)
  })

  it("owns public, workspace, and compatibility routes in invisible groups", () => {
    expect(existsSync("app/[locale]/(public)/layout.tsx")).toBe(true)
    expect(existsSync("app/[locale]/(workspace)/dashboard/layout.tsx")).toBe(
      true
    )
    expect(existsSync("app/[locale]/(compat)/account/page.tsx")).toBe(true)
    expect(existsSync("app/[locale]/account/page.tsx")).toBe(false)
    expect(existsSync("middleware.ts")).toBe(false)
  })
})
