import { readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleControl } from "@/components/jnbk/public-header/locale-control"
import { ThemeControl } from "@/components/jnbk/public-header/theme-control"
import type { Dictionary } from "@/lib/i18n/get-dictionary"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { LOCALE_COOKIE_KEY } from "@/lib/i18n/constants"
import { PUBLIC_THEME_OPTIONS } from "@/lib/theme/constants"
import { resolveTheme } from "@/lib/theme/resolve-theme"

const assign = vi.fn()
const setTheme = vi.fn()
const themeState = { theme: "dark" as "dark" | "light" }
const navState = { pathname: "/en" }

vi.mock("next/navigation", () => ({
  usePathname: () => navState.pathname,
}))

vi.mock("next-themes", () => ({
  useTheme: () => ({
    theme: themeState.theme,
    resolvedTheme: themeState.theme,
    setTheme,
  }),
}))

const dictionaryEnPromise = getDictionary("en")
const dictionaryArPromise = getDictionary("ar")

describe("binary header controls", () => {
  let dictionaryEn: Dictionary
  let dictionaryAr: Dictionary
  let fetchSpy: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    dictionaryEn = await dictionaryEnPromise
    dictionaryAr = await dictionaryArPromise
    themeState.theme = "dark"
    navState.pathname = "/en"
    setTheme.mockReset()
    assign.mockReset()
    fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)
    vi.stubGlobal("location", { assign: assign })
    document.cookie = ""
  })

  it("locale control uses official Button without DropdownMenu", () => {
    const source = readFileSync(
      "components/jnbk/public-header/locale-control.tsx",
      "utf8"
    )

    render(<LocaleControl locale="en" dictionary={dictionaryEn} />)

    const button = screen.getByRole("button", {
      name: dictionaryEn.localeSwitchToArabic,
    })

    expect(button).toHaveAttribute("data-slot", "button")
    expect(button).toHaveClass("min-h-11", "min-w-11")
    expect(button).not.toHaveAttribute("aria-pressed")
    expect(source).not.toContain("DropdownMenu")
    expect(source).not.toContain("asChild")
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("theme control uses official Button without DropdownMenu", () => {
    const source = readFileSync(
      "components/jnbk/public-header/theme-control.tsx",
      "utf8"
    )

    render(<ThemeControl dictionary={dictionaryEn} resolvedTheme="dark" />)

    const button = screen.getByRole("button", {
      name: dictionaryEn.themeSwitchToLight,
    })

    expect(button).toHaveAttribute("data-slot", "button")
    expect(button).toHaveClass("min-h-11", "min-w-11")
    expect(source).not.toContain("DropdownMenu")
    expect(source).not.toContain("themeSystem")
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("renders visible ع on English and navigates to bounded /ar path", async () => {
    const user = userEvent.setup()

    render(<LocaleControl locale="en" dictionary={dictionaryEn} />)

    expect(
      screen.getByRole("button", { name: "Switch to Arabic" })
    ).toHaveTextContent("ع")

    await user.click(
      screen.getByRole("button", { name: dictionaryEn.localeSwitchToArabic })
    )

    expect(document.cookie).toContain(`${LOCALE_COOKIE_KEY}=ar`)
    expect(assign).toHaveBeenCalledWith("/ar")
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
  })

  it("renders visible EN on Arabic with Arabic switch label", async () => {
    const user = userEvent.setup()
    navState.pathname = "/ar"

    render(<LocaleControl locale="ar" dictionary={dictionaryAr} />)

    expect(
      screen.getByRole("button", { name: dictionaryAr.localeSwitchToEnglish })
    ).toHaveTextContent("EN")

    await user.click(
      screen.getByRole("button", { name: dictionaryAr.localeSwitchToEnglish })
    )

    expect(document.cookie).toContain(`${LOCALE_COOKIE_KEY}=en`)
    expect(assign).toHaveBeenCalledWith("/en")
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("keeps the focused onboarding route when switching locale", async () => {
    const user = userEvent.setup()
    navState.pathname = "/en/onboarding"

    render(<LocaleControl locale="en" dictionary={dictionaryEn} />)

    await user.click(
      screen.getByRole("button", { name: dictionaryEn.localeSwitchToArabic })
    )

    expect(assign).toHaveBeenCalledWith("/ar/onboarding")
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("dark theme shows Sun action and switches to light without fetch", async () => {
    const user = userEvent.setup()

    const { container } = render(
      <ThemeControl dictionary={dictionaryEn} resolvedTheme="dark" />
    )

    expect(
      screen.getByRole("button", { name: dictionaryEn.themeSwitchToLight })
    ).toBeInTheDocument()
    expect(container.querySelector(".lucide-sun")).not.toBeNull()
    expect(screen.queryByRole("menu")).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: dictionaryEn.themeSwitchToLight })
    )

    expect(setTheme).toHaveBeenCalledWith("light")
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(PUBLIC_THEME_OPTIONS).toEqual(["dark", "light"])
  })

  it("light theme shows Moon action and switches to dark", async () => {
    const user = userEvent.setup()
    themeState.theme = "light"

    const { container } = render(
      <ThemeControl dictionary={dictionaryEn} resolvedTheme="light" />
    )

    expect(
      screen.getByRole("button", { name: dictionaryEn.themeSwitchToDark })
    ).toBeInTheDocument()
    expect(container.querySelector(".lucide-moon")).not.toBeNull()

    await user.click(
      screen.getByRole("button", { name: dictionaryEn.themeSwitchToDark })
    )

    expect(setTheme).toHaveBeenCalledWith("dark")
  })

  it("historical system theme still resolves to dark default", () => {
    expect(resolveTheme("system", "light")).toBe("dark")
  })
})

describe("light theme surface hierarchy", () => {
  const css = readFileSync("app/globals.css", "utf8")

  it("uses pure white page canvas and eggshell raised surfaces", () => {
    expect(css).toContain("--surface-page: oklch(1 0 0)")
    expect(css).toContain("--surface-raised: oklch(0.96 0.025 85)")
    expect(css).toContain("--popover: var(--surface-overlay)")
    expect(css).not.toContain("--surface-page: oklch(0.97 0.012 85)")
  })

  it("keeps dark theme block intact", () => {
    expect(css).toContain(".dark {")
    expect(css).toMatch(/\.dark\s*\{[\s\S]*--surface-page:\s*oklch\(0\.12/)
  })
})

describe("generated dropdown menu primitive", () => {
  it("remains in the shadcn catalog for other features", () => {
    expect(() =>
      readFileSync("components/ui/dropdown-menu.tsx", "utf8")
    ).not.toThrow()
  })

  it("is not used by binary locale or theme controls", () => {
    const localeSource = readFileSync(
      "components/jnbk/public-header/locale-control.tsx",
      "utf8"
    )
    const themeSource = readFileSync(
      "components/jnbk/public-header/theme-control.tsx",
      "utf8"
    )

    expect(localeSource).not.toContain("dropdown-menu")
    expect(themeSource).not.toContain("dropdown-menu")
  })
})

describe("official button primitive", () => {
  it("remains unchanged for header controls", () => {
    const source = readFileSync("components/ui/button.tsx", "utf8")

    expect(source).toContain("ButtonPrimitive")
    expect(source).toContain('data-slot="button"')
  })
})
