import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { act } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DashboardWorkspaceShell } from "@/components/jnbk/dashboard/dashboard-workspace-shell"
import type { Dictionary } from "@/lib/i18n/dictionary"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import type { Locale } from "@/lib/i18n/locales"
import type { DashboardNavigationGroup } from "@/lib/navigation/dashboard-nav"

let pathname = "/en/dashboard"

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

function createNavigation(
  locale: Locale,
  dictionary: Dictionary
): readonly DashboardNavigationGroup[] {
  const base = `/${locale}/dashboard`

  return [
    {
      kind: "flat",
      id: "overview",
      label: null,
      items: [
        {
          kind: "link",
          id: "dashboard",
          href: base,
          label: dictionary.navDashboard,
          icon: "dashboard",
        },
      ],
    },
    {
      kind: "collapsible",
      id: "shop",
      label: dictionary.navShop,
      icon: "shop",
      sections: [
        {
          id: "shopBuying",
          label: dictionary.dashboardShopBuying,
          items: [
            {
              kind: "link",
              id: "shopBrowse",
              href: `/${locale}/shop`,
              label: dictionary.dashboardBrowseProducts,
              icon: "shop",
            },
          ],
        },
      ],
    },
    {
      kind: "collapsible",
      id: "services",
      label: dictionary.navServices,
      icon: "services",
      sections: [
        {
          id: "servicesHiring",
          label: dictionary.dashboardServicesHiring,
          items: [
            {
              kind: "link",
              id: "servicesBrowse",
              href: `/${locale}/services`,
              label: dictionary.dashboardBrowseServices,
              icon: "services",
            },
          ],
        },
        {
          id: "servicesProviding",
          label: dictionary.dashboardServicesProviding,
          items: [
            {
              kind: "link",
              id: "servicesProviderGigs",
              href: `${base}/services/provider/gigs`,
              label: dictionary.servicesProviderGigsTitle,
              icon: "services",
              activeMatch: "descendants",
            },
          ],
        },
      ],
    },
    {
      kind: "flat",
      id: "account",
      label: dictionary.dashboardNavAccount,
      items: [
        {
          kind: "link",
          id: "profile",
          href: `${base}/profile`,
          label: dictionary.navAccountProfile,
          icon: "profile",
        },
      ],
    },
    {
      kind: "collapsible",
      id: "settings",
      label: dictionary.dashboardSettingsTitle,
      icon: "settings",
      sections: [
        {
          id: "settingsGeneral",
          label: "",
          items: [
            {
              kind: "link",
              id: "settings",
              href: `${base}/settings`,
              label: dictionary.dashboardSettingsOverview,
              icon: "settings",
            },
            {
              kind: "link",
              id: "security",
              href: `${base}/settings/security`,
              label: dictionary.navAccountSecurity,
              icon: "security",
            },
            {
              kind: "link",
              id: "addresses",
              href: `${base}/settings/addresses`,
              label: dictionary.navAccountAddresses,
              icon: "addresses",
            },
            {
              kind: "link",
              id: "notifications",
              href: `${base}/settings/notifications`,
              label: dictionary.navAccountNotifications,
              icon: "notifications",
            },
          ],
        },
      ],
    },
  ] satisfies readonly DashboardNavigationGroup[]
}

function createNavigationWithStatuses(
  locale: Locale,
  dictionary: Dictionary
): readonly DashboardNavigationGroup[] {
  return [
    {
      kind: "flat",
      id: "overview",
      label: null,
      items: [
        {
          kind: "link",
          id: "dashboard",
          href: `/${locale}/dashboard`,
          label: dictionary.navDashboard,
          icon: "dashboard",
        },
        {
          kind: "status",
          id: "shopSeller",
          label: "Seller workspace",
          icon: "shop",
          availability: "NOT_IMPLEMENTED",
          workspaceAvailability: "AVAILABLE",
          availabilityLabel: "Coming later",
        },
        {
          kind: "status",
          id: "servicesProvider",
          label: "Provider workspace",
          icon: "services",
          availability: "NOT_IMPLEMENTED",
          workspaceAvailability: "NEEDS_SETUP",
          availabilityLabel: "Coming later",
        },
      ],
    },
    ...createNavigation(locale, dictionary).slice(1),
  ] satisfies readonly DashboardNavigationGroup[]
}

beforeEach(() => {
  pathname = "/en/dashboard"
  installViewport(1024)
})

afterEach(() => {
  document.documentElement.dir = "ltr"
})

describe("Dashboard workspace shell behavior", () => {
  it("server-renders and hydrates one official Sidebar composition", async () => {
    const dictionary = await getDictionary("en")
    const element = (
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigation("en", dictionary)}
        resolvedTheme="dark"
      >
        <p>Hydrated workspace</p>
      </DashboardWorkspaceShell>
    )
    const markup = renderToString(element)

    expect(markup.match(/data-slot="sidebar-wrapper"/g)).toHaveLength(1)
    expect(markup.match(/data-slot="sidebar-inset"/g)).toHaveLength(1)
    expect(markup.match(/data-slot="sidebar-trigger"/g)).toHaveLength(1)
    expect(markup.match(/<main/g)).toHaveLength(1)
    expect(markup).toContain("data-jnbk-workspace")
    expect(markup).not.toContain("data-dashboard-desktop-reservation")
    expect(markup).not.toContain("data-dashboard-desktop-chrome-spacer")

    const container = document.createElement("div")
    container.innerHTML = markup
    document.body.append(container)
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    const root = hydrateRoot(container, element)

    try {
      await waitFor(() => {
        expect(
          container.querySelector("[data-dashboard-main]")
        ).toHaveTextContent("Hydrated workspace")
      })
      expect(
        container.querySelectorAll("[data-slot='sidebar-wrapper']")
      ).toHaveLength(1)
      expect(
        container.querySelectorAll("[data-slot='sidebar-inset']")
      ).toHaveLength(1)
      expect(
        container.querySelectorAll("[data-slot='sidebar-trigger']")
      ).toHaveLength(1)
      expect(container.querySelectorAll("main")).toHaveLength(1)
      expect(
        container.querySelector("[data-dashboard-main] [data-dashboard-header]")
      ).not.toBeNull()
      expect(
        container.querySelector("[data-dashboard-header]")
      ).not.toHaveClass("fixed")
      expect(
        consoleError.mock.calls.some((call) =>
          call.some(
            (value) =>
              typeof value === "string" &&
              /hydration|did not match|server rendered html/i.test(value)
          )
        )
      ).toBe(false)
    } finally {
      await act(async () => {
        root.unmount()
      })
      consoleError.mockRestore()
      container.remove()
    }
  })

  it("starts collapsed, supports the built-in shortcut, and respects pinning", async () => {
    const dictionary = await getDictionary("en")

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigation("en", dictionary)}
        resolvedTheme="dark"
      >
        <p>Workspace content</p>
      </DashboardWorkspaceShell>
    )

    const wrapper = document.querySelector("[data-slot='sidebar-wrapper']")
    const sidebar = document.querySelector("[data-slot='sidebar']")
    const main = document.querySelector("[data-dashboard-main]")
    const header = document.querySelector("[data-dashboard-header]")
    const scrollRegion = document.querySelector(
      "[data-dashboard-scroll-region]"
    )
    const trigger = screen.getByRole("button", {
      name: dictionary.dashboardOpenNavigation,
    })

    expect(wrapper).toHaveStyle({
      "--sidebar-width": "16rem",
      "--sidebar-width-icon": "3.5rem",
    })
    expect(sidebar).toHaveAttribute("data-state", "collapsed")
    expect(sidebar).toHaveAttribute("data-side", "left")
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    expect(main).toContainElement(header as HTMLElement)
    expect(main).toContainElement(scrollRegion as HTMLElement)
    expect(screen.getAllByRole("main")).toHaveLength(1)
    expect(
      document.querySelector("[data-dashboard-desktop-reservation]")
    ).toBeNull()
    expect(
      document.querySelector("[data-dashboard-desktop-chrome-spacer]")
    ).toBeNull()
    fireEvent.click(trigger)
    expect(sidebar).toHaveAttribute("data-state", "expanded")
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("button", { name: dictionary.dashboardPinNavigation })
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.dashboardPinNavigation })
    )
    expect(
      screen.getByRole("button", { name: dictionary.dashboardUnpinNavigation })
    ).toHaveAttribute("aria-pressed", "true")
    fireEvent.mouseLeave(
      document.querySelector("[data-dashboard-sidebar]") as HTMLElement
    )
    expect(sidebar).toHaveAttribute("data-state", "expanded")

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.dashboardUnpinNavigation })
    )
    fireEvent.mouseLeave(
      document.querySelector("[data-dashboard-sidebar]") as HTMLElement
    )
    expect(sidebar).toHaveAttribute("data-state", "collapsed")

    fireEvent.keyDown(window, { key: "b", ctrlKey: true })
    expect(sidebar).toHaveAttribute("data-state", "expanded")
    expect(trigger).toHaveAccessibleName(dictionary.dashboardCloseNavigation)
    expect(document.querySelector("[data-dashboard-pin]")).not.toBeNull()
  })

  it("presents supplied workspace statuses without inventing routes", async () => {
    const dictionary = await getDictionary("en")

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigationWithStatuses("en", dictionary)}
        resolvedTheme="dark"
      >
        <p>Workspace content</p>
      </DashboardWorkspaceShell>
    )

    const sellerStatus = screen.getByRole("note", {
      name: "Seller workspace: Coming later",
    })
    const providerStatus = screen.getByRole("note", {
      name: "Provider workspace: Coming later",
    })

    expect(sellerStatus).not.toHaveAttribute("href")
    expect(providerStatus).not.toHaveAttribute("href")
    expect(sellerStatus.closest("a")).toBeNull()
    expect(providerStatus.closest("a")).toBeNull()
  })

  it("opens and toggles nested parents from the collapsed desktop rail", async () => {
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigation("en", dictionary)}
        resolvedTheme="light"
      >
        <p>Workspace content</p>
      </DashboardWorkspaceShell>
    )

    const shopParent = screen.getByRole("button", { name: dictionary.navShop })
    const servicesParent = screen.getByRole("button", {
      name: dictionary.navServices,
    })

    expect(shopParent).toHaveAttribute("aria-expanded", "false")
    expect(servicesParent).toHaveAttribute("aria-expanded", "false")
    await user.click(shopParent)
    expect(shopParent).toHaveAttribute("aria-expanded", "true")
    expect(servicesParent).toHaveAttribute("aria-expanded", "false")
    expect(
      screen.getByRole("link", { name: dictionary.dashboardBrowseProducts })
    ).toHaveAttribute("href", "/en/shop")

    await user.click(shopParent)
    expect(shopParent).toHaveAttribute("aria-expanded", "false")
    expect(
      screen.queryByRole("link", { name: dictionary.dashboardBrowseProducts })
    ).not.toBeInTheDocument()

    shopParent.focus()
    await user.keyboard("{Enter}")
    expect(shopParent).toHaveAttribute("aria-expanded", "true")
  })

  it("auto-opens only the group containing the active child", async () => {
    pathname = "/en/dashboard/services/provider/gigs/service-1"
    const dictionary = await getDictionary("en")

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigation("en", dictionary)}
        resolvedTheme="light"
      >
        <p>Provider service</p>
      </DashboardWorkspaceShell>
    )

    expect(
      screen.getByRole("button", { name: dictionary.navServices })
    ).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("button", { name: dictionary.navShop })
    ).toHaveAttribute("aria-expanded", "false")
    expect(
      screen.getByRole("link", {
        name: dictionary.servicesProviderGigsTitle,
        current: "page",
      })
    ).toHaveAttribute("href", "/en/dashboard/services/provider/gigs")
  })

  it("auto-opens Settings when a settings child route is active", async () => {
    pathname = "/en/dashboard/settings/security"
    const dictionary = await getDictionary("en")

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigation("en", dictionary)}
        resolvedTheme="light"
      >
        <p>Security</p>
      </DashboardWorkspaceShell>
    )

    expect(
      screen.getByRole("button", { name: dictionary.dashboardSettingsTitle })
    ).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("link", {
        name: dictionary.navAccountSecurity,
        current: "page",
      })
    ).toHaveAttribute("href", "/en/dashboard/settings/security")
  })

  it("keeps the current-page header context inside the server allowlist", async () => {
    pathname = "/en/dashboard/settings/security"
    const dictionary = await getDictionary("en")

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigation("en", dictionary)}
        resolvedTheme="light"
      >
        <p>Security</p>
      </DashboardWorkspaceShell>
    )

    expect(
      document.querySelector("[data-dashboard-page-context]")
    ).toHaveTextContent(dictionary.navAccountSecurity)
    expect(
      screen.getByRole("link", {
        name: dictionary.navAccountSecurity,
        current: "page",
      })
    ).toHaveAttribute("href", "/en/dashboard/settings/security")
  })

  it("uses the built-in mobile Sheet on the physical left in English and closes on selection", async () => {
    installViewport(390)
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")
    const { container } = render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigation("en", dictionary)}
        resolvedTheme="light"
      >
        <p>Mobile workspace</p>
      </DashboardWorkspaceShell>
    )

    expect(
      document.querySelector("[data-slot='sidebar-wrapper']")
    ).not.toBeNull()
    expect(document.querySelector("[data-slot='sidebar']")).toBeNull()

    const trigger = screen.getByRole("button", {
      name: dictionary.dashboardOpenNavigation,
    })
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    await user.click(trigger)

    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAttribute("data-side", "left")
    expect(dialog).toHaveAttribute("data-mobile", "true")
    expect(dialog).toHaveClass("w-(--sidebar-width)")
    expect(dialog).toHaveStyle({ "--sidebar-width": "18rem" })
    await waitFor(() => {
      expect(dialog.closest("[data-slot='sheet-portal']")).toContainElement(
        document.activeElement as HTMLElement | null
      )
    })
    expect(container).toHaveAttribute("data-base-ui-inert")
    expect(container).toHaveAttribute("aria-hidden", "true")

    const shopParent = screen.getByRole("button", { name: dictionary.navShop })
    await user.click(shopParent)
    expect(shopParent).toHaveAttribute("aria-expanded", "true")
    expect(screen.queryByRole("dialog")).toBeInTheDocument()

    await user.keyboard("{Escape}")
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
    expect(trigger).toHaveFocus()

    await user.click(trigger)
    await screen.findByRole("dialog")
    const profileLink = screen.getByRole("link", {
      name: dictionary.navAccountProfile,
    })
    profileLink.addEventListener("click", (event) => event.preventDefault())
    await user.click(profileLink)
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
    expect(trigger).toHaveAttribute("aria-expanded", "false")
  })

  it("uses the physical right for Arabic and remains desktop at 768 and 1024", async () => {
    installViewport(390)
    document.documentElement.dir = "rtl"
    const dictionary = await getDictionary("ar")
    const { unmount } = render(
      <DashboardWorkspaceShell
        locale="ar"
        dictionary={dictionary}
        navigation={createNavigation("ar", dictionary)}
        resolvedTheme="dark"
      >
        <p>Arabic workspace</p>
      </DashboardWorkspaceShell>
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.dashboardOpenNavigation,
      })
    )
    expect(await screen.findByRole("dialog")).toHaveAttribute(
      "data-side",
      "right"
    )
    unmount()

    for (const width of [768, 1024]) {
      installViewport(width)
      const view = render(
        <DashboardWorkspaceShell
          locale="ar"
          dictionary={dictionary}
          navigation={createNavigation("ar", dictionary)}
          resolvedTheme="dark"
        >
          <p>{width}</p>
        </DashboardWorkspaceShell>
      )

      expect(document.querySelector("[data-slot='sidebar']")).toHaveAttribute(
        "data-side",
        "right"
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: dictionary.dashboardOpenNavigation,
        })
      )
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      view.unmount()
    }
  })

  it("exposes only the locked account destinations in the account menu", async () => {
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")

    render(
      <DashboardWorkspaceShell
        locale="en"
        dictionary={dictionary}
        navigation={createNavigation("en", dictionary)}
        resolvedTheme="dark"
      >
        <p>Workspace</p>
      </DashboardWorkspaceShell>
    )

    await user.click(
      screen.getByRole("button", { name: dictionary.dashboardAccountMenu })
    )
    const menu = await screen.findByRole("menu")
    const expectedDestinations = [
      [dictionary.navDashboard, "/en/dashboard"],
      [dictionary.navAccountProfile, "/en/dashboard/profile"],
      [dictionary.dashboardSettingsTitle, "/en/dashboard/settings"],
      [dictionary.dashboardSignOut, "/auth/logout"],
    ] as const

    for (const [name, href] of expectedDestinations) {
      expect(within(menu).getByRole("menuitem", { name })).toHaveAttribute(
        "href",
        href
      )
    }
    expect(menu).not.toHaveTextContent("Shop")
    expect(menu).not.toHaveTextContent("Services")
    expect(menu).not.toHaveTextContent(dictionary.navAccountSecurity)
    expect(menu).not.toHaveTextContent(dictionary.dashboardBackToPublic)
  })
})
