import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { AccountOverviewContent } from "@/components/jnbk/account/account-overview-content"
import type { WorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const NOT_IMPLEMENTED_ACTION = Object.freeze({
  authority: "NOT_ACTIVATED" as const,
  surface: "NOT_IMPLEMENTED" as const,
})

const ORDINARY_BUYER_SUMMARY: WorkspaceSummaryV1 = Object.freeze({
  version: 1,
  profile: Object.freeze({
    availability: "AVAILABLE",
    completionState: "NEEDS_SETUP",
    displayName: "Member",
    avatarUrl: null,
  }),
  credential: Object.freeze({
    availability: "AVAILABLE",
    completionState: "AVAILABLE",
    method: "google",
    canUsePasswordLogin: false,
    canAddPasswordLogin: true,
  }),
  notificationPreferences: Object.freeze({
    availability: "AVAILABLE",
    completionState: "AVAILABLE",
    persisted: true,
  }),
  buyerAddress: Object.freeze({
    availability: "AVAILABLE",
    completionState: "NEEDS_SETUP",
    ready: false,
  }),
  setupProgress: Object.freeze({
    availability: "AVAILABLE",
    completed: 2,
    total: 4,
    percentage: 50,
  }),
  needsAttention: Object.freeze([
    Object.freeze({
      id: "COMPLETE_PROFILE",
      action: Object.freeze({
        id: "OPEN_PROFILE",
        href: "/en/dashboard/profile",
      }),
    }),
    Object.freeze({
      id: "ADD_BUYER_ADDRESS",
      action: Object.freeze({
        id: "OPEN_BUYER_ADDRESSES",
        href: "/en/dashboard/settings/addresses",
      }),
    }),
  ]),
  quickActions: Object.freeze([
    Object.freeze({ id: "BROWSE_PRODUCTS", href: "/en/shop" }),
    Object.freeze({ id: "BROWSE_SERVICES", href: "/en/services" }),
  ]),
  buyerClient: Object.freeze({
    authority: "AVAILABLE",
    surface: "AVAILABLE",
  }),
  shopSeller: Object.freeze({
    authority: "NOT_ACTIVATED",
    surface: "NOT_IMPLEMENTED",
    createListing: NOT_IMPLEMENTED_ACTION,
    manageListings: NOT_IMPLEMENTED_ACTION,
    publishListing: NOT_IMPLEMENTED_ACTION,
  }),
  servicesProvider: Object.freeze({
    authority: "NOT_ACTIVATED",
    surface: "NOT_IMPLEMENTED",
    readiness: "NOT_ACTIVATED",
    publishService: NOT_IMPLEMENTED_ACTION,
  }),
})

describe("Marketplace dashboard overview", () => {
  it("keeps the dashboard truthful while giving a normal account a provider entry", async () => {
    const dictionary = await getDictionary("en")

    render(
      <AccountOverviewContent
        locale="en"
        dictionary={dictionary}
        summary={ORDINARY_BUYER_SUMMARY}
      />
    )

    expect(
      screen.getByRole("heading", {
        name: dictionary.dashboardSetupProgressTitle,
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", {
        name: dictionary.dashboardInboxTitle,
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", {
        name: dictionary.dashboardRecentActivityTitle,
      })
    ).toBeInTheDocument()
    expect(
      document.querySelector("[data-dashboard-metric-grid]")
    ).toBeInTheDocument()
    expect(
      document.querySelector("[data-dashboard-profile-panel]")
    ).toBeInTheDocument()
    expect(document.querySelector("[data-dashboard-inbox]")).toBeInTheDocument()
    expect(
      screen.queryByText(dictionary.dashboardSellerAddressReadiness)
    ).not.toBeInTheDocument()

    expect(
      screen.queryByRole("heading", {
        name: dictionary.dashboardSellerSetupEntryTitle,
      })
    ).toBeNull()
    expect(
      screen.getByText(dictionary.dashboardProviderSetupEntryTitle)
    ).toBeVisible()
    expect(
      screen.getByText(dictionary.dashboardRecentActivityUnavailable)
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: dictionary.dashboardOpenInbox })
    ).toHaveAttribute("href", "/en/dashboard/messages")

    expect(document.body.textContent).not.toMatch(
      /0 (orders|services|listings|engagements)/i
    )
    expect(document.querySelector('a[href*="listings"]')).toBeNull()
    expect(
      document.querySelector(
        'a[href="/en/dashboard/services/provider/onboarding"]'
      )
    ).not.toBeNull()
    expect(document.body).not.toHaveTextContent("Member")
    expect(screen.getByText(dictionary.profileCenterIncomplete)).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: dictionary.profileCenterPreviewProfile,
      })
    ).toHaveAttribute("href", "/en/profile/preview")
  })

  it("routes an active provider to My Services", async () => {
    const dictionary = await getDictionary("en")
    const activeSummary: WorkspaceSummaryV1 = Object.freeze({
      ...ORDINARY_BUYER_SUMMARY,
      servicesProvider: Object.freeze({
        authority: "AVAILABLE",
        surface: "NOT_IMPLEMENTED",
        readiness: "AVAILABLE",
        publishService: Object.freeze({
          authority: "AVAILABLE",
          surface: "NOT_IMPLEMENTED",
        }),
      }),
    })

    render(
      <AccountOverviewContent
        locale="en"
        dictionary={dictionary}
        summary={activeSummary}
      />
    )

    expect(
      screen.getByRole("button", { name: dictionary.servicesProviderGigsTitle })
    ).toBeVisible()
    expect(
      document.querySelector('a[href="/en/dashboard/services/provider/gigs"]')
    ).not.toBeNull()
  })

  it("does not turn unavailable setup facts into a zero progress metric", async () => {
    const dictionary = await getDictionary("en")
    const unavailableSummary: WorkspaceSummaryV1 = Object.freeze({
      ...ORDINARY_BUYER_SUMMARY,
      setupProgress: Object.freeze({
        availability: "UNAVAILABLE",
        completed: null,
        total: 4,
        percentage: null,
      }),
      needsAttention: Object.freeze([]),
    })

    render(
      <AccountOverviewContent
        locale="en"
        dictionary={dictionary}
        summary={unavailableSummary}
      />
    )

    expect(
      screen.getAllByText(dictionary.dashboardWorkspaceUnavailableDescription)
    ).not.toHaveLength(0)
    expect(document.body.textContent).not.toContain("0 of 4")
    expect(document.body.textContent).not.toContain("0%")
  })
})
