import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  locale: "en",
}))

vi.mock("next/navigation", () => ({
  useParams: () => ({ locale: mocks.locale }),
}))

import WorkspaceError from "@/app/[locale]/(workspace)/error"

describe("localized workspace error boundary", () => {
  beforeEach(() => {
    mocks.locale = "en"
  })

  it.each([
    {
      locale: "en",
      title: "Dashboard could not be loaded",
      retry: "Try again",
      home: "Home",
    },
    {
      locale: "ar",
      title: "تعذر تحميل لوحة التحكم",
      retry: "حاول مرة أخرى",
      home: "الرئيسية",
    },
  ])(
    "renders safe recovery actions for $locale",
    async ({ locale, title, retry, home }) => {
      const user = userEvent.setup()
      const unstableRetry = vi.fn()
      mocks.locale = locale

      render(
        <WorkspaceError
          error={
            Object.assign(new Error("private identity mongodb secret"), {
              digest: "private-digest",
            })
          }
          unstable_retry={unstableRetry}
        />
      )

      expect(
        screen.getByRole("heading", { level: 1, name: title })
      ).toBeInTheDocument()
      expect(screen.getAllByRole("main")).toHaveLength(1)
      expect(screen.getByRole("button", { name: home })).toHaveAttribute(
        "href",
        `/${locale}`
      )
      expect(screen.queryByRole("link", { name: /sign in/i })).toBeNull()
      expect(document.body.textContent).not.toMatch(
        /private identity|mongodb|private-digest|userId|auth0/i
      )
      expect(
        document.querySelector("[data-dashboard-desktop-sidebar]")
      ).toBeNull()

      await user.click(screen.getByRole("button", { name: retry }))
      expect(unstableRetry).toHaveBeenCalledTimes(1)
    }
  )
})
