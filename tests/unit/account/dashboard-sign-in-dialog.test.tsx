import { readFileSync } from "node:fs"

import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DashboardSignInDialog } from "@/components/jnbk/dashboard/dashboard-sign-in-dialog"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const routerReplace = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: routerReplace }),
}))

beforeEach(() => {
  routerReplace.mockReset()
})

afterEach(() => {
  document.documentElement.dir = "ltr"
})

describe("Dashboard guest sign-in Dialog", () => {
  it("uses a native Auth0 login anchor without a Next navigation path", () => {
    const source = readFileSync(
      "components/jnbk/dashboard/dashboard-sign-in-dialog.tsx",
      "utf8"
    )

    expect(source).toContain("render={<a href={signInHref} />}")
    expect(source).not.toContain('from "next/link"')
    expect(source).not.toContain("router.push")
  })

  it("uses the installed Dialog contract and safely routes every dismissal", async () => {
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")

    render(
      <DashboardSignInDialog
        title={dictionary.accountSignInRequiredTitle}
        description={dictionary.accountSignInRequiredDescription}
        signInLabel={dictionary.signIn}
        backLabel={dictionary.dashboardBackToPublic}
        signInHref="/auth/login?returnTo=%2Fen%2Fdashboard"
        homeHref="/en"
      />
    )

    const dialog = screen.getByRole("dialog", {
      name: dictionary.accountSignInRequiredTitle,
    })
    expect(dialog).toHaveAttribute("aria-modal", "true")
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(document.querySelector("[data-slot='dialog-content']")).toBe(dialog)
    expect(document.querySelector("[data-slot='card']")).toBeNull()
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: dictionary.accountSignInRequiredTitle,
      })
    ).toBeInTheDocument()
    expect(
      screen.getByText(dictionary.accountSignInRequiredDescription)
    ).toBeInTheDocument()

    const signIn = screen.getByText(dictionary.signIn).closest("a")
    expect(signIn).toHaveAttribute(
      "href",
      "/auth/login?returnTo=%2Fen%2Fdashboard"
    )

    await waitFor(() => {
      expect(dialog).toContainElement(document.activeElement as HTMLElement | null)
    })

    const dialogPortal = dialog.closest("[data-slot='dialog-portal']")
    expect(dialogPortal).not.toBeNull()

    for (let index = 0; index < 4; index += 1) {
      await user.tab()
      expect(dialogPortal).toContainElement(
        document.activeElement as HTMLElement | null
      )
    }

    await user.keyboard("{Escape}")
    await waitFor(() => {
      expect(routerReplace).toHaveBeenLastCalledWith("/en")
    })
    expect(screen.getByRole("dialog")).toBeInTheDocument()

    routerReplace.mockClear()
    await user.click(
      screen.getByRole("button", {
        name: dictionary.dashboardBackToPublic,
      })
    )
    await waitFor(() => {
      expect(routerReplace).toHaveBeenLastCalledWith("/en")
    })
    expect(screen.getByRole("dialog")).toBeInTheDocument()

    routerReplace.mockClear()
    const overlay = document.querySelector("[data-slot='dialog-overlay']")
    expect(overlay).not.toBeNull()
    fireEvent.pointerDown(overlay!, {
      button: 0,
      isPrimary: true,
      pointerType: "mouse",
    })
    fireEvent.click(overlay!)
    await waitFor(() => {
      expect(routerReplace).toHaveBeenLastCalledWith("/en")
    })
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("renders Arabic copy, RTL direction, and the localized return path", async () => {
    document.documentElement.dir = "rtl"
    const dictionary = await getDictionary("ar")

    render(
      <DashboardSignInDialog
        title={dictionary.accountSignInRequiredTitle}
        description={dictionary.accountSignInRequiredDescription}
        signInLabel={dictionary.signIn}
        backLabel={dictionary.dashboardBackToPublic}
        signInHref="/auth/login?returnTo=%2Far%2Fdashboard"
        homeHref="/ar"
      />
    )

    expect(document.documentElement).toHaveAttribute("dir", "rtl")
    expect(
      screen.getByRole("dialog", {
        name: dictionary.accountSignInRequiredTitle,
      })
    ).toBeInTheDocument()
    expect(screen.getByText(dictionary.signIn).closest("a")).toHaveAttribute(
      "href",
      "/auth/login?returnTo=%2Far%2Fdashboard"
    )
    expect(
      screen.getByRole("button", {
        name: dictionary.dashboardBackToPublic,
      })
    ).toBeInTheDocument()
  })
})
