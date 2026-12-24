import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import type { ReactNode } from "react"

import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MobileHeaderSheet } from "@/components/jnbk/public-header/mobile-header-sheet"
import { PrimaryHeaderRow } from "@/components/jnbk/public-header/primary-header-row"
import { PublicDesktopNav } from "@/components/jnbk/public-header/public-nav-links"
import { ThemeAwareJNBKWordmark } from "@/components/jnbk/public-header/theme-aware-jnbk-wordmark"
import { DiscoveryCartProvider } from "@/features/discovery-cart/cart-provider"
import { PUBLIC_THEME_OPTIONS } from "@/lib/theme/constants"
import { resolveTheme } from "@/lib/theme/resolve-theme"
import type { Dictionary } from "@/lib/i18n/get-dictionary"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const push = vi.fn()
const setTheme = vi.fn()

vi.mock("next/navigation", () => ({
  usePathname: () => "/en",
  useRouter: () => ({ push }),
}))

vi.mock("next-themes", () => ({
  useTheme: () => ({
    theme: "dark",
    resolvedTheme: "dark",
    setTheme,
  }),
}))

const dictionaryPromise = getDictionary("en")

function renderWithCart(ui: ReactNode) {
  return render(<DiscoveryCartProvider>{ui}</DiscoveryCartProvider>)
}

describe("public header UI", () => {
  let dictionary: Dictionary

  beforeEach(async () => {
    dictionary = await dictionaryPromise
    push.mockReset()
    setTheme.mockReset()
  })

  it("links the logo to the current locale home", async () => {
    render(<ThemeAwareJNBKWordmark locale="en" dictionary={dictionary} />)

    expect(
      screen.getByRole("link", { name: dictionary.wordmarkAlt })
    ).toHaveAttribute("href", "/en")
  })

  it("renders both theme wordmarks with correct production URLs", async () => {
    const { container } = render(
      <ThemeAwareJNBKWordmark locale="en" dictionary={dictionary} />
    )

    const images = container.querySelectorAll("header img, a img")

    expect(images).toHaveLength(2)
    expect(images[0]).toHaveAttribute(
      "src",
      "/jnbk-brand/jnbk-wordmark-on-dark.png"
    )
    expect(images[1]).toHaveAttribute(
      "src",
      "/jnbk-brand/jnbk-wordmark-on-light.png"
    )
    expect(images[0]?.getAttribute("width")).toBe("425")
    expect(images[0]?.getAttribute("height")).toBe("327")
  })

  it("renders desktop navigation with official shadcn NavigationMenu composition", async () => {
    const source = readFileSync(
      "components/jnbk/public-header/public-nav-links.tsx",
      "utf8"
    )
    const navMenuSource = readFileSync(
      "components/ui/navigation-menu.tsx",
      "utf8"
    )

    const { container } = render(
      <PublicDesktopNav locale="en" dictionary={dictionary} pathname="/en" />
    )

    expect(
      container.querySelector('[data-slot="navigation-menu"]')
    ).not.toBeNull()
    expect(
      container.querySelector('[data-slot="navigation-menu-list"]')
    ).not.toBeNull()
    expect(
      container.querySelector('[data-slot="navigation-menu-item"]')
    ).not.toBeNull()
    expect(
      container.querySelector('[data-slot="navigation-menu-link"]')
    ).not.toBeNull()
    expect(container.querySelector("ul.flex.flex-col")).toBeNull()

    const homeLink = screen.getByRole("link", { name: dictionary.navHome })

    expect(homeLink).toHaveAttribute("href", "/en")
    expect(homeLink).toHaveAttribute("aria-current", "page")
    expect(
      screen.getByRole("link", { name: dictionary.navShop })
    ).toHaveAttribute("href", "/en/shop")
    expect(
      screen.getByRole("link", { name: dictionary.navServices })
    ).toHaveAttribute("href", "/en/services")
    expect(
      screen.getByRole("link", { name: dictionary.navAbout })
    ).toHaveAttribute("href", "/en/about")
    expect(source).toContain("render={")
    expect(source).toContain("navigationMenuTriggerStyle()")
    expect(source).not.toContain("asChild")
    expect(source).not.toContain("shadow-[inset")
    expect(source).toContain("text-foreground")
    expect(source).toContain("bg-muted/60")
    expect(source).not.toMatch(/text-primary|bg-primary|orange|brand/)
    expect(navMenuSource).toContain("navigationMenuTriggerStyle")
  })

  it("limits public theme to dark/light binary toggle without dropdown", async () => {
    const source = readFileSync(
      "components/jnbk/public-header/theme-control.tsx",
      "utf8"
    )

    expect(PUBLIC_THEME_OPTIONS).toEqual(["dark", "light"])
    expect(source).toContain('setTheme(switchingToLight ? "light" : "dark")')
    expect(source).not.toContain("DropdownMenu")
    expect(source).not.toContain("themeSystem")
    expect(resolveTheme("system", "light")).toBe("dark")
  })

  it("renders 44px minimum controls in the desktop header row", async () => {
    const { container } = renderWithCart(
      <PrimaryHeaderRow
        locale="en"
        dictionary={dictionary}
        signInHref="/auth/login?returnTo=%2Fen"
        resolvedTheme="dark"
        viewer={{ status: "guest" }}
      />
    )

    const controls = container.querySelectorAll(".min-h-11.min-w-11")

    expect(controls.length).toBeGreaterThanOrEqual(2)
  })

  it("does not render a search form", async () => {
    renderWithCart(
      <PrimaryHeaderRow
        locale="en"
        dictionary={dictionary}
        signInHref="/auth/login?returnTo=%2Fen"
        resolvedTheme="dark"
        viewer={{ status: "guest" }}
      />
    )

    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
    expect(screen.queryByRole("search")).not.toBeInTheDocument()
  })

  it("renders route-backed desktop destinations and an icon-only neutral cart popover trigger", async () => {
    const { container } = renderWithCart(
      <PrimaryHeaderRow
        locale="en"
        dictionary={dictionary}
        signInHref="/auth/login?returnTo=%2Fen"
        resolvedTheme="dark"
        viewer={{ status: "guest" }}
      />
    )

    for (const destination of [
      dictionary.navHome,
      dictionary.navShop,
      dictionary.navServices,
      dictionary.navAbout,
    ]) {
      expect(
        screen.getByRole("link", { name: destination })
      ).toBeInTheDocument()
    }

    const trigger = screen.getByRole("button", { name: "Cart, 0 items" })

    expect(trigger).toHaveAttribute("data-header-cart-trigger")
    expect(trigger.textContent).toBe("")
    expect(trigger.querySelector(".lucide-shopping-cart")).not.toBeNull()
    expect(container.querySelector("[data-cart-count]")).toBeNull()
  })

  it("uses the foreground/background inverse for Sign In", async () => {
    renderWithCart(
      <PrimaryHeaderRow
        locale="en"
        dictionary={dictionary}
        signInHref="/auth/login?returnTo=%2Fen"
        resolvedTheme="dark"
        viewer={{ status: "guest" }}
      />
    )

    expect(screen.getByText(dictionary.signIn).closest("a")).toHaveClass(
      "bg-foreground",
      "text-background"
    )
  })

  it("renders Auth0 Sign In as a native full-document anchor", async () => {
    const source = readFileSync(
      "components/jnbk/public-header/sign-in-action.tsx",
      "utf8"
    )
    renderWithCart(
      <PrimaryHeaderRow
        locale="en"
        dictionary={dictionary}
        signInHref="/auth/login?returnTo=%2Fen"
        resolvedTheme="dark"
        viewer={{ status: "guest" }}
      />
    )
    const signIn = screen.getByText(dictionary.signIn).closest("a")

    expect(signIn).not.toBeNull()
    expect(signIn?.tagName).toBe("A")
    expect(signIn).toHaveAttribute(
      "href",
      "/auth/login?returnTo=%2Fen"
    )
    expect(source).toContain("render={<a href={signInHref} />}")
    expect(source).not.toContain('from "next/link"')
    expect(source).not.toContain("router.push")
  })

  it("server-projected authenticated state replaces Sign In with a PII-free account menu", async () => {
    const user = userEvent.setup()
    const { container } = renderWithCart(
      <PrimaryHeaderRow
        locale="en"
        dictionary={dictionary}
        signInHref="/auth/login?returnTo=%2Fen"
        resolvedTheme="dark"
        viewer={{ status: "authenticated" }}
      />
    )

    expect(
      screen.queryByRole("link", { name: dictionary.signIn })
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Account menu" }))

    expect(await screen.findByText("Signed in")).toBeInTheDocument()
    const logout = await screen.findByRole("menuitem", { name: "Sign out" })
    expect(logout).toHaveAttribute("href", "/auth/logout")
    expect(logout).toHaveAttribute("data-auth-logout")
    expect(container.textContent).not.toMatch(
      /@|auth0|identity|onboarding|userId|accountState/i
    )
  })

  it.each(["en", "ar"] as const)(
    "renders a neutral %s unavailable viewer without login or account controls",
    async (locale) => {
      const localizedDictionary = await getDictionary(locale)
      const { container } = renderWithCart(
        <PrimaryHeaderRow
          locale={locale}
          dictionary={localizedDictionary}
          signInHref={`/auth/login?returnTo=%2F${locale}`}
          resolvedTheme="dark"
          viewer={{ status: "unavailable" }}
        />
      )

      expect(
        screen.queryByRole("status", {
          name: localizedDictionary.authenticationUnavailableTitle,
        })
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText(localizedDictionary.authenticationUnavailableTitle)
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole("link", { name: localizedDictionary.signIn })
      ).not.toBeInTheDocument()
      expect(container.querySelector("[data-auth-logout]")).toBeNull()
      expect(container.textContent).not.toMatch(
        /@|auth0|identity|onboarding|userId|accountState/i
      )
    }
  )

  it("opens the mobile sheet from the menu trigger and restores focus on close", async () => {
    const user = userEvent.setup()

    renderWithCart(
      <MobileHeaderSheet
        locale="en"
        dictionary={dictionary}
        signInHref="/auth/login?returnTo=%2Fen"
        resolvedTheme="dark"
        viewer={{ status: "guest" }}
      />
    )

    const trigger = screen.getByRole("button", { name: dictionary.openMenu })
    await user.click(trigger)

    expect(screen.getByRole("dialog")).toBeInTheDocument()
    for (const destination of [
      dictionary.navHome,
      dictionary.navShop,
      dictionary.navServices,
      dictionary.navAbout,
    ]) {
      expect(
        screen.getByRole("link", { name: destination })
      ).toBeInTheDocument()
    }
    const cartTrigger = screen.getByRole("button", { name: "Cart, 0 items" })
    expect(cartTrigger.textContent).toBe("")
    expect(cartTrigger).toHaveAttribute("data-header-cart-trigger")

    await user.keyboard("{Escape}")

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it("uses the same authenticated account state inside the mobile Sheet", async () => {
    const user = userEvent.setup()
    renderWithCart(
      <MobileHeaderSheet
        locale="ar"
        dictionary={await getDictionary("ar")}
        signInHref="/auth/login?returnTo=%2Far"
        resolvedTheme="dark"
        viewer={{ status: "authenticated" }}
      />
    )

    await user.click(
      screen.getByRole("button", {
        name: (await getDictionary("ar")).openMenu,
      })
    )
    expect(
      screen.queryByRole("link", {
        name: (await getDictionary("ar")).signIn,
      })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "قائمة الحساب" })
    ).toBeInTheDocument()
  })
})

describe("brand originals remain unchanged", () => {
  it("keeps owner Brand source dimensions and bytes separate from cropped production copies", () => {
    function hash(path: string) {
      return createHash("sha256").update(readFileSync(path)).digest("hex")
    }

    const ownerDark = hash("public/Brand/jnbk-wordmark-source-white.png")
    const ownerLight = hash("public/Brand/jnbk-wordmark-source.png")
    const productionDark = hash("public/jnbk-brand/jnbk-wordmark-on-dark.png")
    const productionLight = hash("public/jnbk-brand/jnbk-wordmark-on-light.png")

    expect(productionDark).not.toBe(ownerDark)
    expect(productionLight).not.toBe(ownerLight)
  })
})

describe("header does not alter proxy behavior", () => {
  it("keeps proxy.ts as the sole request boundary", () => {
    const proxy = readFileSync("proxy.ts", "utf8")

    expect(proxy).toContain('pathname.startsWith("/auth/")')
    expect(proxy).toContain("shouldBypassLocaleProxy")
    expect(() => readFileSync("middleware.ts", "utf8")).toThrow()
  })
})
