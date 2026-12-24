import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { getDictionary } from "@/lib/i18n/get-dictionary"
import { locales } from "@/lib/i18n/locales"

describe("server dictionaries", () => {
  it.each(locales)(
    "covers foundation and metadata keys for %s",
    async (locale) => {
      const dictionary = await getDictionary(locale)

      expect(dictionary.foundationTitle.length).toBeGreaterThan(0)
      expect(dictionary.foundationInitialized.length).toBeGreaterThan(0)
      expect(dictionary.foundationNoProductUi.length).toBeGreaterThan(0)
      expect(dictionary.metadataTitle.length).toBeGreaterThan(0)
      expect(dictionary.metadataDescription.length).toBeGreaterThan(0)
      expect(dictionary.skipToContent.length).toBeGreaterThan(0)
      expect(dictionary.homeHeroEyebrow.length).toBeGreaterThan(0)
      expect(dictionary.homeHeroHeadline.length).toBeGreaterThan(0)
      expect(dictionary.homeHeroDescription.length).toBeGreaterThan(0)
      expect(dictionary.homeCarouselLabel.length).toBeGreaterThan(0)
      expect(dictionary.homeCarouselPrevious.length).toBeGreaterThan(0)
      expect(dictionary.homeCarouselNext.length).toBeGreaterThan(0)
      expect(dictionary.homeCarouselShopTitle.length).toBeGreaterThan(0)
      expect(dictionary.homeCarouselServicesTitle.length).toBeGreaterThan(0)
      expect(dictionary.homeCarouselAboutTitle.length).toBeGreaterThan(0)
      expect(dictionary.navAbout.length).toBeGreaterThan(0)
      expect(dictionary.navCart.length).toBeGreaterThan(0)
      expect(dictionary.viewCart.length).toBeGreaterThan(0)
      expect(dictionary.previewLoadingLabel.length).toBeGreaterThan(0)
      expect(dictionary.footerDescription.length).toBeGreaterThan(0)
      expect(dictionary.cartDisclaimer.length).toBeGreaterThan(0)
    }
  )

  it("uses genuine Arabic copy for ar", async () => {
    const dictionary = await getDictionary("ar")

    expect(dictionary.foundationInitialized).toContain("تم")
    expect(dictionary.metadataDescription).toMatch(/[\u0600-\u06FF]/)
    expect(dictionary.cartDisclaimer).toBe(
      "العناصر في هذه السلة محفوظة للرجوع إليها، ويتم الاتفاق على الشراء والتوصيل مباشرةً مع البائعين."
    )
  })

  it("uses approved safe Home metadata wording", async () => {
    const english = await getDictionary("en")
    const arabic = await getDictionary("ar")

    expect(english.metadataDescription).toBe(
      "JNBK brings listings, services, and provider profiles into one place so people can discover and connect directly."
    )
    expect(arabic.metadataDescription).toBe(
      "يجمع JNBK الإعلانات والخدمات وملفات مقدمي الخدمات في مكان واحد لتسهيل الاكتشاف والتواصل المباشر."
    )
    expect(english.metadataDescription).not.toMatch(/discovery marketplace/i)
    expect(arabic.metadataDescription).not.toMatch(/سوق اكتشاف/)
    expect(english.metadataDescription).not.toMatch(
      /checkout|escrow|protected payments|shipping|refunds|guarantees|verified deals/i
    )
    expect(arabic.metadataDescription).not.toMatch(
      /الدفع|الضمان|الشحن|الاسترداد|الضمانات|صفقات موثقة/
    )
  })
})

describe("localized public shell", () => {
  it("renders server lang and dir from the locale proxy header", () => {
    const layout = readFileSync("app/layout.tsx", "utf8")

    expect(layout).toContain("getRequestLocale")
    expect(layout).toContain("lang={locale}")
    expect(layout).toContain("dir={direction}")
    expect(layout).not.toContain("LocaleProvider")
  })

  it("wraps locale routes with Base UI DirectionProvider", () => {
    const layout = readFileSync("app/[locale]/layout.tsx", "utf8")

    expect(layout).toContain("AppDirectionProvider")
    expect(layout).toContain("direction={getDirection(locale)}")
  })

  it("does not use client document lang/dir mutation as source of truth", () => {
    const rootLayout = readFileSync("app/layout.tsx", "utf8")
    const localeLayout = readFileSync("components/locale-provider.tsx", "utf8")

    expect(rootLayout).not.toContain("LocaleProvider")
    expect(localeLayout).toContain("document.documentElement.lang")
  })

  it("keeps auth proxy handling scoped to /auth", () => {
    const proxy = readFileSync("proxy.ts", "utf8")

    expect(proxy).toContain('pathname.startsWith("/auth/")')
    expect(proxy).toContain("handleAuthProxyRequest")
    expect(proxy).toContain("/auth/:path*")
  })

  it("excludes technical routes from locale proxy handling", () => {
    const proxy = readFileSync("proxy.ts", "utf8")

    expect(proxy).toContain("shouldBypassLocaleProxy")
    expect(proxy).toContain("favicon[.]ico$|api(?:/|$)")
  })

  it("renders HomeCarousel on localized routes", () => {
    const page = readFileSync("app/[locale]/(public)/page.tsx", "utf8")

    expect(page).toContain("HomeCarousel")
    expect(page).not.toContain("PatternHero")
    expect(page).not.toContain("FoundationPlaceholder")
    expect(page).not.toContain("auth0")
  })
})
