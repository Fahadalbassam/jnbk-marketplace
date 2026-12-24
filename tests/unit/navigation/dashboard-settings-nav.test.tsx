import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DashboardWorkspaceShell } from "@/components/jnbk/dashboard/dashboard-workspace-shell"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import {
  buildDashboardNavigation,
  type DashboardNavigationCollapsibleGroup,
  type DashboardNavigationFlatGroup,
} from "@/lib/navigation/dashboard-nav"
import type { WorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"

let pathname = "/en/dashboard/settings"

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn() }),
}))

function installViewport(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
  })
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query === "(max-width: 767px)" ? width < 768 : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

function summary(): WorkspaceSummaryV1 {
  return {
    shopSeller: { authority: "NOT_ACTIVATED", surface: "NOT_IMPLEMENTED" },
    servicesProvider: { authority: "NOT_ACTIVATED", surface: "NOT_IMPLEMENTED" },
  } as WorkspaceSummaryV1
}

function settingsGroup(
  navigation: ReturnType<typeof buildDashboardNavigation>
): DashboardNavigationCollapsibleGroup {
  const group = navigation.find((candidate) => candidate.id === "settings")
  expect(group?.kind).toBe("collapsible")
  return group as DashboardNavigationCollapsibleGroup
}

function accountGroup(
  navigation: ReturnType<typeof buildDashboardNavigation>
): DashboardNavigationFlatGroup {
  const group = navigation.find((candidate) => candidate.id === "account")
  expect(group?.kind).toBe("flat")
  return group as DashboardNavigationFlatGroup
}

beforeEach(() => {
  pathname = "/en/dashboard/settings"
  installViewport(1024)
})

afterEach(() => {
  document.documentElement.dir = "ltr"
})

describe("dashboard Settings navigation hierarchy", () => {
  it("projects one Settings parent with four nested children", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation("en", dictionary, summary())
    const settings = settingsGroup(navigation)
    const account = accountGroup(navigation)

    expect(settings.label).toBe(dictionary.dashboardSettingsTitle)
    expect(settings.icon).toBe("settings")
    expect(account.items.map((item) => item.id)).toEqual(["profile"])
    expect(
      settings.sections.flatMap((section) =>
        section.items
          .filter((item) => item.kind === "link")
          .map((item) => item.id)
      )
    ).toEqual(["settings", "security", "addresses", "notifications"])
  })

  it("does not expose Security, Addresses, or Notifications as account flat links", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation("en", dictionary, summary())
    const account = accountGroup(navigation)

    expect(account.items.map((item) => item.id)).not.toContain("security")
    expect(account.items.map((item) => item.id)).not.toContain("addresses")
    expect(account.items.map((item) => item.id)).not.toContain("notifications")
    expect(account.items.map((item) => item.id)).not.toContain("settings")
  })

  it.each([
    ["/en/dashboard/settings", "dashboardSettingsOverview"],
    ["/en/dashboard/settings/security", "navAccountSecurity"],
    ["/en/dashboard/settings/addresses", "navAccountAddresses"],
    ["/en/dashboard/settings/notifications", "navAccountNotifications"],
  ] as const)(
    "marks the active settings child for %s",
    async (route, labelKey) => {
      pathname = route
      const dictionary = await getDictionary("en")
      const navigation = buildDashboardNavigation("en", dictionary, summary())

      render(
        <DashboardWorkspaceShell
          locale="en"
          dictionary={dictionary}
          navigation={navigation}
          resolvedTheme="light"
        >
          <p>Settings child</p>
        </DashboardWorkspaceShell>
      )

      expect(
        screen.getByRole("button", { name: dictionary.dashboardSettingsTitle })
      ).toHaveAttribute("aria-expanded", "true")
      expect(
        screen.getByRole("link", {
          name: dictionary[labelKey],
          current: "page",
        })
      ).toBeInTheDocument()
    }
  )

  it("expands and collapses Settings like other grouped navigation", async () => {
    pathname = "/en/dashboard"
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation("en", dictionary, summary())

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={navigation}
        resolvedTheme="light"
      >
        <p>Dashboard</p>
      </DashboardWorkspaceShell>
    )

    const settingsParent = screen.getByRole("button", {
      name: dictionary.dashboardSettingsTitle,
    })
    expect(settingsParent).toHaveAttribute("aria-expanded", "false")
    await user.click(settingsParent)
    expect(settingsParent).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("link", { name: dictionary.dashboardSettingsOverview })
    ).toHaveAttribute("href", "/en/dashboard/settings")
    await user.click(settingsParent)
    expect(settingsParent).toHaveAttribute("aria-expanded", "false")
  })

  it("renders Settings as one expandable group in the mobile Sheet", async () => {
    installViewport(390)
    pathname = "/en/dashboard/settings/security"
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation("en", dictionary, summary())

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={navigation}
        resolvedTheme="light"
      >
        <p>Mobile settings</p>
      </DashboardWorkspaceShell>
    )

    await user.click(
      screen.getByRole("button", { name: dictionary.dashboardOpenNavigation })
    )
    await screen.findByRole("dialog")
    expect(
      screen.getByRole("button", { name: dictionary.dashboardSettingsTitle })
    ).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("link", { name: dictionary.navAccountSecurity })
    ).toBeInTheDocument()
    expect(
      screen.queryAllByRole("link", { name: dictionary.navAccountSecurity })
    ).toHaveLength(1)
  })

  it("renders Arabic Settings hierarchy with RTL document direction", async () => {
    pathname = "/ar/dashboard/settings/security"
    document.documentElement.dir = "rtl"
    const dictionary = await getDictionary("ar")
    const navigation = buildDashboardNavigation("ar", dictionary, summary())

    render(
      <DashboardWorkspaceShell
        locale="ar"
        dictionary={dictionary}
        navigation={navigation}
        resolvedTheme="light"
      >
        <p>Arabic settings</p>
      </DashboardWorkspaceShell>
    )

    expect(document.documentElement.dir).toBe("rtl")
    expect(
      screen.getByRole("button", { name: dictionary.dashboardSettingsTitle })
    ).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("link", { name: dictionary.navAccountSecurity })
    ).toHaveAttribute("href", "/ar/dashboard/settings/security")
  })
})
