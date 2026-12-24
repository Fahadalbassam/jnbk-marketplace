import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  DashboardCommandMenu,
  getDashboardCommandGroups,
} from "@/components/jnbk/dashboard/dashboard-command-menu"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import type { DashboardNavigationGroup } from "@/lib/navigation/dashboard-nav"

const { routerPush } = vi.hoisted(() => ({ routerPush: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}))

function navigation(): readonly DashboardNavigationGroup[] {
  return [
    {
      kind: "flat",
      id: "overview",
      label: null,
      items: [
        {
          kind: "link",
          id: "dashboard",
          label: "Dashboard",
          href: "/en/dashboard",
          icon: "dashboard",
        },
        {
          kind: "status",
          id: "shopSeller",
          label: "Seller workspace",
          icon: "shop",
          availability: "NOT_IMPLEMENTED",
          workspaceAvailability: "AVAILABLE",
          availabilityLabel: "Unavailable",
        },
      ],
    },
    {
      kind: "collapsible",
      id: "shop",
      label: "Shop",
      icon: "shop",
      sections: [
        {
          id: "shopBuying",
          label: "Buying",
          items: [
            {
              kind: "link",
              id: "shopBrowse",
              label: "Browse Shop",
              href: "/en/shop",
              icon: "shop",
            },
          ],
        },
      ],
    },
  ]
}

beforeEach(() => {
  routerPush.mockReset()
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

describe("DashboardCommandMenu", () => {
  it("projects links from the authorized navigation model and drops statuses", () => {
    const groups = getDashboardCommandGroups(navigation())

    expect(groups.flatMap((group) => group.items)).toEqual([
      expect.objectContaining({ id: "dashboard", href: "/en/dashboard" }),
      expect.objectContaining({ id: "shopBrowse", href: "/en/shop" }),
    ])
    expect(JSON.stringify(groups)).not.toContain("Seller workspace")
  })

  it("opens with Ctrl+K, navigates an available result, and closes", async () => {
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")

    render(
      <DashboardCommandMenu
        dictionary={dictionary}
        navigation={navigation()}
        direction="ltr"
      />
    )

    const trigger = screen.getByRole("button", {
      name: dictionary.dashboardOpenCommandMenu,
    })
    expect(trigger).toHaveAttribute("aria-keyshortcuts", "Meta+K Control+K")

    fireEvent.keyDown(document, { key: "k", ctrlKey: true })
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText(dictionary.dashboardCommandSearch)
    ).toHaveFocus()
    expect(screen.queryByText("Seller workspace")).not.toBeInTheDocument()

    await user.click(screen.getByText("Browse Shop"))
    expect(routerPush).toHaveBeenCalledWith("/en/shop")
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
  })
})
