import type { ReactNode } from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getWorkspaceAccess: vi.fn(),
  getMarketplaceWorkspaceSummaryV1: vi.fn(),
  loadAccountOverviewData: vi.fn(),
  loadAccountProfileData: vi.fn(),
  loadCredentialMethodData: vi.fn(),
  loadAccountAddressesData: vi.fn(),
  loadNotificationPreferencesData: vi.fn(),
  loadConfig: vi.fn(),
  buildDashboardNavigation: vi.fn(() => []),
  replaceDocument: vi.fn(),
  routerReplace: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("not found")
  }),
}))

vi.mock("@/lib/auth/workspace-access", () => ({
  getWorkspaceAccess: mocks.getWorkspaceAccess,
}))

vi.mock("@/lib/account/marketplace-workspace-summary", () => ({
  getMarketplaceWorkspaceSummaryV1:
    mocks.getMarketplaceWorkspaceSummaryV1,
}))

vi.mock("@/lib/account/page-data", () => ({
  loadAccountOverviewData: mocks.loadAccountOverviewData,
  loadAccountProfileData: mocks.loadAccountProfileData,
  loadCredentialMethodData: mocks.loadCredentialMethodData,
  loadAccountAddressesData: mocks.loadAccountAddressesData,
  loadNotificationPreferencesData: mocks.loadNotificationPreferencesData,
}))

vi.mock("@/lib/config", () => ({
  loadConfig: mocks.loadConfig,
}))

vi.mock("@/lib/navigation/dashboard-nav", () => ({
  buildDashboardNavigation: mocks.buildDashboardNavigation,
}))

vi.mock("@/lib/navigation/full-document", () => ({
  replaceDocument: mocks.replaceDocument,
}))

vi.mock("@/lib/theme/server", () => ({
  getServerResolvedTheme: vi.fn(async () => "light"),
}))

vi.mock("@/components/jnbk/dashboard/dashboard-workspace-shell", () => ({
  DashboardWorkspaceShell: ({ children }: { children: ReactNode }) => (
    <div data-authenticated-dashboard-shell="">{children}</div>
  ),
}))

vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
  useRouter: () => ({ replace: mocks.routerReplace }),
}))

import DashboardLayout from "@/app/[locale]/(workspace)/dashboard/layout"
import DashboardOverviewPage from "@/app/[locale]/(workspace)/dashboard/page"
import DashboardProfilePage from "@/app/[locale]/(workspace)/dashboard/profile/page"
import DashboardAddressesPage from "@/app/[locale]/(workspace)/dashboard/settings/addresses/page"
import DashboardNotificationsPage from "@/app/[locale]/(workspace)/dashboard/settings/notifications/page"
import DashboardSettingsPage from "@/app/[locale]/(workspace)/dashboard/settings/page"
import DashboardSecurityPage from "@/app/[locale]/(workspace)/dashboard/settings/security/page"
import { DashboardSessionRecovery } from "@/components/jnbk/dashboard/dashboard-session-recovery"

const guestLeaves = [
  DashboardOverviewPage,
  DashboardProfilePage,
  DashboardSettingsPage,
  DashboardSecurityPage,
  DashboardAddressesPage,
  DashboardNotificationsPage,
] as const

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getWorkspaceAccess.mockResolvedValue({ status: "guest" })
  mocks.getMarketplaceWorkspaceSummaryV1.mockResolvedValue({ version: 1 })
})

describe("Dashboard executable guest boundary", () => {
  it("omits authenticated navigation and shell for a layout-owned guest Dialog", async () => {
    const result = await DashboardLayout({
      children: <p>Private child</p>,
      params: Promise.resolve({ locale: "en" }),
    })

    render(result)

    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(
      document.querySelector("[data-authenticated-dashboard-shell]")
    ).toBeNull()
    expect(mocks.buildDashboardNavigation).not.toHaveBeenCalled()
    expect(mocks.getMarketplaceWorkspaceSummaryV1).not.toHaveBeenCalled()
  })

  it("keeps every guest or unavailable leaf ahead of private loaders", async () => {
    for (const accessStatus of ["guest", "unavailable"] as const) {
      mocks.getWorkspaceAccess.mockResolvedValue({ status: accessStatus })
      for (const locale of ["en", "ar"] as const) {
        for (const GuestLeaf of guestLeaves) {
          mocks.replaceDocument.mockClear()
          const result = await GuestLeaf({
            params: Promise.resolve({ locale }),
          })
          const view = render(result)

          await waitFor(() => {
            expect(mocks.replaceDocument).toHaveBeenCalledTimes(1)
          })
          expect(mocks.replaceDocument).toHaveBeenCalledWith(
            `/${locale}/dashboard`
          )
          expect(
            document.querySelector("[data-dashboard-session-recovery]")
          ).toBeInTheDocument()

          view.unmount()
        }
      }
    }

    expect(mocks.loadAccountOverviewData).not.toHaveBeenCalled()
    expect(mocks.loadAccountProfileData).not.toHaveBeenCalled()
    expect(mocks.loadCredentialMethodData).not.toHaveBeenCalled()
    expect(mocks.loadAccountAddressesData).not.toHaveBeenCalled()
    expect(mocks.loadNotificationPreferencesData).not.toHaveBeenCalled()
    expect(mocks.loadConfig).not.toHaveBeenCalled()
  })

  it("renders unavailable Dashboard access without sign-in or private chrome", async () => {
    mocks.getWorkspaceAccess.mockResolvedValue({ status: "unavailable" })

    const result = await DashboardLayout({
      children: <p>Private child</p>,
      params: Promise.resolve({ locale: "en" }),
    })

    render(result)

    expect(
      screen.getByRole("heading", {
        name: "Sign-in is temporarily unavailable",
      })
    ).toBeInTheDocument()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("link", { name: "Sign in" })
    ).not.toBeInTheDocument()
    expect(
      document.querySelector("[data-authenticated-dashboard-shell]")
    ).toBeNull()
    expect(mocks.buildDashboardNavigation).not.toHaveBeenCalled()
    expect(mocks.getMarketplaceWorkspaceSummaryV1).not.toHaveBeenCalled()
  })

  it("starts stale-session replacement once and keeps its opaque cover mounted", async () => {
    const view = render(
      <DashboardSessionRecovery
        destination="/en/dashboard"
        label="Refreshing"
      />
    )

    await waitFor(() => {
      expect(mocks.replaceDocument).toHaveBeenCalledTimes(1)
    })
    view.rerender(
      <DashboardSessionRecovery
        destination="/en/dashboard"
        label="Refreshing"
      />
    )
    expect(mocks.replaceDocument).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("status")).toHaveClass("fixed", "inset-0")
  })

  it("omits the guest Dialog for authenticated Dashboard access", async () => {
    cleanup()
    mocks.getWorkspaceAccess.mockResolvedValue({
      status: "authenticated",
      principal: {},
    })

    const result = await DashboardLayout({
      children: <p>Authenticated child</p>,
      params: Promise.resolve({ locale: "en" }),
    })

    render(result)

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(
      document.querySelector("[data-authenticated-dashboard-shell]")
    ).toBeInTheDocument()
    expect(mocks.buildDashboardNavigation).toHaveBeenCalledTimes(1)
    expect(mocks.getMarketplaceWorkspaceSummaryV1).toHaveBeenCalledTimes(1)
    expect(mocks.getMarketplaceWorkspaceSummaryV1).toHaveBeenCalledWith("en")
    expect(mocks.buildDashboardNavigation).toHaveBeenCalledWith(
      "en",
      expect.any(Object),
      { version: 1 }
    )
  })
})
