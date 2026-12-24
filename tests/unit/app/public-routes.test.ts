import { existsSync, readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { getDictionary } from "@/lib/i18n/get-dictionary"
import { getDirection } from "@/lib/i18n/locales"
import {
  getPublicRouteMetadata,
  type PublicRouteId,
} from "@/lib/i18n/public-route-metadata"

const routes = ["shop", "services", "about", "cart"] as const
const locales = ["en", "ar"] as const

describe("localized public route shells", () => {
  it.each(routes)("provides one dynamic locale page for %s", (route) => {
    const path = `app/[locale]/(public)/${route}/page.tsx`

    expect(existsSync(path)).toBe(true)

    const source = readFileSync(path, "utf8")

    expect(source).toContain("isLocale")
    expect(source).toContain("notFound()")
    expect(source).toContain("getPublicRouteMetadata")
    expect(source).not.toMatch(/fetch\(|auth0|useSession|getSession|\/api\//i)
  })

  it.each(
    locales.flatMap((locale) => routes.map((route) => ({ locale, route })))
  )(
    "generates localized metadata for /$locale/$route",
    async ({ locale, route }) => {
      const dictionary = await getDictionary(locale)
      const metadata = await getPublicRouteMetadata(
        Promise.resolve({ locale }),
        route as PublicRouteId
      )
      const expectedTitles: Record<PublicRouteId, string> = {
        shop: dictionary.shopMetadataTitle,
        services: dictionary.servicesMetadataTitle,
        about: dictionary.aboutMetadataTitle,
        cart: dictionary.cartMetadataTitle,
      }

      expect(metadata.title).toBe(expectedTitles[route])
      expect(metadata.description).toBeTruthy()
      expect(metadata.alternates).toEqual({
        canonical: `/${locale}/${route}`,
        languages: {
          en: `/en/${route}`,
          ar: `/ar/${route}`,
        },
      })
    }
  )

  it("separates common locale providers from public chrome ownership", () => {
    const layout = readFileSync("app/[locale]/layout.tsx", "utf8")
    const publicLayout = readFileSync(
      "app/[locale]/(public)/layout.tsx",
      "utf8"
    )

    expect(getDirection("en")).toBe("ltr")
    expect(getDirection("ar")).toBe("rtl")
    expect(layout).toContain("AppDirectionProvider")
    expect(layout).toContain("getDirection(locale)")
    expect(layout).toContain("DiscoveryCartProvider")
    expect(layout).not.toContain("JNBKPublicHeader")
    expect(layout).not.toContain("JNBKPublicFooter")
    expect(publicLayout).toContain("JNBKPublicHeader")
    expect(publicLayout).toContain("JNBKPublicFooter")
    expect(existsSync("app/[locale]/(public)/shop/layout.tsx")).toBe(false)
    expect(existsSync("app/[locale]/(public)/services/layout.tsx")).toBe(false)
    expect(existsSync("app/[locale]/(public)/about/layout.tsx")).toBe(false)
    expect(existsSync("app/[locale]/(public)/cart/layout.tsx")).toBe(false)
  })

  it("gives onboarding a focused route-group shell without public chrome", () => {
    const onboardingLayoutPath = "app/[locale]/(onboarding)/layout.tsx"
    const onboardingPagePath = "app/[locale]/(onboarding)/onboarding/page.tsx"

    expect(existsSync(onboardingLayoutPath)).toBe(true)
    expect(existsSync(onboardingPagePath)).toBe(true)
    expect(existsSync("app/[locale]/(public)/onboarding/page.tsx")).toBe(false)

    const onboardingLayout = readFileSync(onboardingLayoutPath, "utf8")
    const focusedShell = readFileSync(
      "components/jnbk/onboarding/focused-onboarding-shell.tsx",
      "utf8"
    )

    expect(onboardingLayout).toContain("FocusedOnboardingShell")
    expect(focusedShell).toContain("ThemeAwareJNBKWordmark")
    expect(focusedShell).toContain("LocaleControl")
    expect(focusedShell).toContain("onboardingSignOut")
    expect(onboardingLayout).not.toContain("JNBKPublicHeader")
    expect(onboardingLayout).not.toContain("JNBKPublicFooter")
  })

  it("keeps technical routes unprefixed and proxy behavior unchanged", () => {
    const proxy = readFileSync("proxy.ts", "utf8")

    expect(proxy).toContain('pathname.startsWith("/auth/")')
    expect(proxy).toContain("shouldBypassLocaleProxy")
    expect(existsSync("middleware.ts")).toBe(false)
    expect(existsSync("app/api")).toBe(true)
    expect(existsSync("app/[locale]/api")).toBe(false)
  })

  it("exposes all eight localized destinations through the dynamic route contract", () => {
    expect(
      locales.flatMap((locale) => routes.map((route) => `/${locale}/${route}`))
    ).toEqual([
      "/en/shop",
      "/en/services",
      "/en/about",
      "/en/cart",
      "/ar/shop",
      "/ar/services",
      "/ar/about",
      "/ar/cart",
    ])
  })
})
