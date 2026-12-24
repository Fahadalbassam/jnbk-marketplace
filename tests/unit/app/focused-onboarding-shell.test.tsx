import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/en/onboarding",
}))

import { FocusedOnboardingShell } from "@/components/jnbk/onboarding/focused-onboarding-shell"
import OnboardingLayout from "@/app/[locale]/(onboarding)/layout"
import { getDictionary } from "@/lib/i18n/get-dictionary"

describe("focused onboarding shell regression", () => {
  it.each(["en", "ar"] as const)(
    "preserves registration shell controls for %s",
    async (locale) => {
      const dictionary = await getDictionary(locale)

      const extracted = await FocusedOnboardingShell({
        locale,
        dictionary,
        children: (
          <main
            id="main-content"
            className="mx-auto flex w-full max-w-[38rem] flex-1 items-start px-5 pt-8 pb-10 sm:px-6 sm:pt-10 sm:pb-4"
          >
            Registration
          </main>
        ),
      })
      render(extracted)

      const layout = await OnboardingLayout({
        params: Promise.resolve({ locale }),
        children: (
          <main
            id="main-content"
            className="mx-auto flex w-full max-w-[38rem] flex-1 items-start px-5 pt-8 pb-10 sm:px-6 sm:pt-10 sm:pb-4"
          >
            Registration
          </main>
        ),
      })
      render(layout)

      expect(
        screen.getAllByRole("link", { name: dictionary.wordmarkAlt })
      ).toHaveLength(2)
      expect(
        screen.getAllByRole("link", { name: dictionary.onboardingSignOut })
      ).toHaveLength(2)
      expect(screen.getAllByText("Registration")).toHaveLength(2)
      expect(document.querySelectorAll('[class*="max-w-[38rem]"]')).not.toHaveLength(0)
    }
  )
})
