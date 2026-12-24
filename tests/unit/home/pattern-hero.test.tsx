import { readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { PatternHero } from "@/components/jnbk/home/pattern-hero"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const APPROVED_EN = {
  eyebrow: "Products and services",
  headline: "Find what you need. Know who you're dealing with.",
  description:
    "JNBK brings listings, services, and provider profiles into one place so people can discover and connect directly.",
}

const APPROVED_AR = {
  eyebrow: "منتجات وخدمات",
  headline: "اعثر على ما تحتاجه واعرف من تتعامل معه.",
  description:
    "يجمع JNBK الإعلانات والخدمات وملفات مقدمي الخدمات في مكان واحد لتسهيل الاكتشاف والتواصل المباشر.",
}

const UNSUPPORTED_CLAIMS = [
  /checkout/i,
  /payment/i,
  /escrow/i,
  /shipping/i,
  /refund/i,
  /guarantee/i,
  /verified/i,
  /trusted seller/i,
  /best/i,
  /free shipping/i,
  /discount/i,
]

describe("PatternHero", () => {
  it("renders approved English copy with dictionary parity", async () => {
    const dictionary = await getDictionary("en")

    expect(dictionary.homeHeroEyebrow).toBe(APPROVED_EN.eyebrow)
    expect(dictionary.homeHeroHeadline).toBe(APPROVED_EN.headline)
    expect(dictionary.homeHeroDescription).toBe(APPROVED_EN.description)

    const { container } = render(
      <PatternHero dictionary={dictionary} locale="en" />
    )

    expect(screen.getByText(APPROVED_EN.eyebrow)).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      APPROVED_EN.headline
    )
    expect(screen.getByText(APPROVED_EN.description)).toBeInTheDocument()
    expect(container.querySelector('[data-hero-canvas="theme"]')).toBeTruthy()
    expect(container.querySelector("form")).toBeNull()
    expect(container.querySelector("a")).toBeNull()
    expect(container.querySelector("button")).toBeNull()
  })

  it("renders approved Arabic copy with logical alignment", async () => {
    const dictionary = await getDictionary("ar")

    expect(dictionary.homeHeroEyebrow).toBe(APPROVED_AR.eyebrow)
    expect(dictionary.homeHeroHeadline).toBe(APPROVED_AR.headline)
    expect(dictionary.homeHeroDescription).toBe(APPROVED_AR.description)

    const { container } = render(
      <PatternHero dictionary={dictionary} locale="ar" />
    )

    expect(screen.getByText(APPROVED_AR.eyebrow)).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      APPROVED_AR.headline
    )
    expect(screen.getByText(APPROVED_AR.description)).toBeInTheDocument()

    const foreground = container.querySelector(".text-end")
    expect(foreground).toBeTruthy()
  })

  it("keeps the subtle hero watermark behind readable copy", async () => {
    const dictionary = await getDictionary("en")
    const { container } = render(
      <PatternHero dictionary={dictionary} locale="en" />
    )

    const hero = container.querySelector(
      '[data-hero-canvas="theme"]'
    ) as HTMLElement
    const pattern = hero.querySelector("[data-jnbk-hero-pattern]")
    const foreground = hero.querySelector('[data-slot="card"]')

    expect(pattern).toBeTruthy()
    expect(foreground).toBeTruthy()
    expect(hero.className).toContain("overflow-hidden")
    expect(hero.className).toContain("bg-transparent")
    expect(hero.className).not.toContain("bg-[#0b0b0c]")
    expect(foreground).toHaveClass("bg-card", "border-border")
    expect(foreground).not.toHaveClass("backdrop-blur")
    expect(
      hero.querySelector('[data-jnbk-hero-pattern-theme="light"]')
    ).toHaveAttribute("src", "/jnbk-brand/jnbk-pattern-mark-on-light.png")
    expect(
      hero.querySelector('[data-jnbk-hero-pattern-theme="dark"]')
    ).toHaveAttribute("src", "/jnbk-brand/jnbk-pattern-mark-on-dark.png")
  })

  it("uses semantic dark/light surfaces and an opaque reduced-transparency fallback", () => {
    const source = readFileSync("components/jnbk/home/pattern-hero.tsx", "utf8")
    const globalStyles = readFileSync("app/globals.css", "utf8")

    expect(source).toContain("bg-transparent")
    expect(source).toContain("bg-card")
    expect(source).toContain("text-card-foreground")
    expect(source).toContain("border-border")
    expect(source).toContain("prefers-reduced-transparency:reduce")
    expect(source).not.toMatch(/#0b0b0c|backdrop-blur|bg-black/)
    expect(globalStyles).toMatch(
      /html\s*\{[\s\S]*?overflow-x:\s*clip;[\s\S]*?\}/
    )
  })

  it("avoids unsupported commercial claims in hero dictionary strings", async () => {
    const en = await getDictionary("en")
    const ar = await getDictionary("ar")
    const copy = [
      en.homeHeroEyebrow,
      en.homeHeroHeadline,
      en.homeHeroDescription,
      ar.homeHeroEyebrow,
      ar.homeHeroHeadline,
      ar.homeHeroDescription,
    ].join("\n")

    for (const pattern of UNSUPPORTED_CLAIMS) {
      expect(copy).not.toMatch(pattern)
    }
  })

  it("retains PatternHero without using it as the primary Home introduction", () => {
    const source = readFileSync("components/jnbk/home/pattern-hero.tsx", "utf8")
    const pageSource = readFileSync("app/[locale]/(public)/page.tsx", "utf8")

    expect(source).not.toMatch(/fetch\(|auth0|signIn|useSession|getSession/i)
    expect(source).not.toMatch(/<form|<a |<button|search/i)
    expect(pageSource).toContain("HomeCarousel")
    expect(pageSource).not.toContain("PatternHero")
    expect(pageSource).not.toContain("FoundationPlaceholder")
    expect(pageSource).not.toContain("auth0")
  })

  it("keeps the public shell outside PatternHero", () => {
    const layoutSource = readFileSync(
      "app/[locale]/(public)/layout.tsx",
      "utf8"
    )
    const pageSource = readFileSync("app/[locale]/(public)/page.tsx", "utf8")

    expect(layoutSource).toContain("JNBKPublicHeader")
    expect(layoutSource).not.toContain("PatternHero")
    expect(layoutSource).toContain("JNBKPublicFooter")
    expect(pageSource).not.toContain("PatternHero")
    expect(pageSource).toContain("FeaturedPreviewSections")
  })
})

describe("Home regression guards", () => {
  it("keeps binary locale and theme controls in header source", () => {
    const localeSource = readFileSync(
      "components/jnbk/public-header/locale-control.tsx",
      "utf8"
    )
    const themeSource = readFileSync(
      "components/jnbk/public-header/theme-control.tsx",
      "utf8"
    )

    expect(localeSource).toContain('"ع"')
    expect(localeSource).toContain('"EN"')
    expect(localeSource).not.toContain("DropdownMenu")
    expect(themeSource).not.toContain("DropdownMenu")
    expect(themeSource).toContain("Sun")
    expect(themeSource).toContain("Moon")
  })

  it("keeps proxy.ts as the sole request boundary", () => {
    expect(() => readFileSync("middleware.ts", "utf8")).toThrow()
    expect(readFileSync("proxy.ts", "utf8")).toContain(
      "export async function proxy"
    )
  })
})
