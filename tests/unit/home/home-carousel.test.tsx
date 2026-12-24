import { readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import { HomeCarousel } from "@/components/jnbk/home/home-carousel"
import {
  PATTERN_MARK_ON_DARK,
  PATTERN_MARK_ON_LIGHT,
} from "@/lib/brand/pattern-mark-paths"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const UNSUPPORTED_CLAIMS =
  /buy now|checkout|pay now|free shipping|buyer protection|escrow|refund guarantee|order now|verified seller|verified provider|discount|rating/i

beforeAll(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  )
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      root = null
      rootMargin = "0px"
      thresholds = [0]

      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
  )
})

afterAll(() => {
  vi.unstubAllGlobals()
})

describe("HomeCarousel", () => {
  it("uses the installed shadcn Carousel hierarchy without custom mechanics or autoplay", () => {
    const source = readFileSync(
      "components/jnbk/home/home-carousel.tsx",
      "utf8"
    )

    expect(source).toContain('from "@/components/ui/carousel"')
    expect(source).toContain("<Carousel")
    expect(source).toContain("<CarouselContent")
    expect(source).toContain("<CarouselItem")
    expect(source).toContain("<CarouselPrevious")
    expect(source).toContain("<CarouselNext")
    expect(source).toContain('data-home-carousel-autoplay="off"')
    expect(source).toContain("direction,")
    expect(source).toContain('render={<Link href={slide.href} role="link" />}')
    expect(source).not.toMatch(
      /useEmblaCarousel|setInterval|setTimeout|Autoplay|asChild/
    )
    expect(source).not.toContain('from "next/image"')
    expect(source).not.toMatch(/jnbk-wordmark-on-(light|dark)/)
  })

  it("replaces the right logo with a subtle theme-aware pattern background that fades toward bottom-left", async () => {
    const dictionary = await getDictionary("en")
    const { container } = render(<HomeCarousel copy={dictionary} locale="en" />)
    const source = readFileSync(
      "components/jnbk/home/home-carousel.tsx",
      "utf8"
    )
    const patternLayer = container.querySelector<HTMLElement>(
      "[data-home-carousel-pattern]"
    )
    const pattern = patternLayer?.querySelector("[data-image-pattern-mode]")
    const lightPatternImages = patternLayer?.querySelectorAll(
      '[data-image-pattern-theme="light"]'
    )
    const darkPatternImages = patternLayer?.querySelectorAll(
      '[data-image-pattern-theme="dark"]'
    )
    const maskStyle = patternLayer?.getAttribute("style") ?? ""

    expect(patternLayer).toBeTruthy()
    expect(patternLayer).toHaveAttribute("aria-hidden", "true")
    expect(patternLayer).toHaveAttribute(
      "data-home-carousel-pattern-fade",
      "top-right-to-bottom-left"
    )
    expect(patternLayer).toHaveClass(
      "pointer-events-none",
      "absolute",
      "inset-0",
      "z-0",
      "opacity-[0.05]",
      "dark:opacity-[0.055]"
    )
    expect(source).toContain("linear-gradient(to bottom left")
    expect(maskStyle).toContain("linear-gradient(left")
    expect(maskStyle).toContain("black 0%")
    expect(maskStyle).toContain("transparent 100%")
    expect(pattern).toHaveAttribute("data-image-pattern-mode", "exact")
    expect(lightPatternImages?.length).toBeGreaterThan(0)
    expect(darkPatternImages?.length).toBeGreaterThan(0)
    expect(lightPatternImages?.[0]).toHaveAttribute(
      "src",
      PATTERN_MARK_ON_LIGHT
    )
    expect(darkPatternImages?.[0]).toHaveAttribute("src", PATTERN_MARK_ON_DARK)
    expect(
      container.querySelector('img[src*="jnbk-wordmark"]')
    ).not.toBeInTheDocument()
    expect(container.querySelector('[data-slot="carousel"]')).toHaveClass(
      "relative",
      "z-10"
    )
    expect(source).not.toMatch(/bg-black|backgroundImage|rotate|animation/i)
  })

  it("renders only live internal destinations with localized 44px controls", async () => {
    const dictionary = await getDictionary("en")
    const { container } = render(<HomeCarousel copy={dictionary} locale="en" />)

    expect(container.querySelector("[data-home-carousel]")).toHaveAttribute(
      "data-home-carousel-legacy-classification",
      "REUSE_PRESENTATION_REBUILD_DATA"
    )
    expect(container.querySelector("[data-home-carousel]")).toHaveAttribute(
      "data-home-carousel-legacy-source",
      "pivot/trust-discovery-platform@a7436c65acbc75ee8783777d14f6421d71a85b4a:app/components/HomeBannerCarousel.tsx"
    )
    expect(container.querySelector('[data-slot="carousel"]')).toHaveAttribute(
      "dir",
      "ltr"
    )
    const destinationLinks = Array.from(
      container.querySelectorAll<HTMLAnchorElement>(
        "[data-home-carousel-slide] a[href]"
      )
    )

    expect(
      destinationLinks.map((link) => ({
        href: link.getAttribute("href"),
        role: link.getAttribute("role"),
      }))
    ).toEqual([
      { href: "/en/shop", role: "link" },
      { href: "/en/services", role: "link" },
      { href: "/en/about", role: "link" },
    ])
    expect(
      screen.getByRole("link", { name: dictionary.homeCarouselShopAction })
    ).toHaveAttribute("href", "/en/shop")
    expect(
      screen.queryByRole("link", {
        name: dictionary.homeCarouselServicesAction,
      })
    ).not.toBeInTheDocument()
    expect(
      container.querySelector('[data-home-carousel-slide="services"]')
    ).toHaveAttribute("inert")
    expect(
      container.querySelector('[data-home-carousel-slide="about"]')
    ).toHaveAttribute("aria-hidden", "true")
    expect(
      screen.getByRole("button", { name: dictionary.homeCarouselPrevious })
    ).toHaveClass("size-11")
    expect(
      screen.getByRole("button", { name: dictionary.homeCarouselNext })
    ).toHaveClass("size-11")
    expect(
      container.querySelector('[data-home-carousel-slide="shop"]')
    ).toHaveAttribute("aria-label", "Highlight 1 of 3: Shop discovery")
    expect(
      container.querySelector("[data-home-carousel-status]")
    ).toHaveTextContent("Highlight 1 of 3")
    expect(container.textContent).not.toMatch(UNSUPPORTED_CLAIMS)
  })

  it("passes Arabic direction to the carousel and preserves localized routes", async () => {
    const dictionary = await getDictionary("ar")
    const { container } = render(<HomeCarousel copy={dictionary} locale="ar" />)

    expect(container.querySelector('[data-slot="carousel"]')).toHaveAttribute(
      "dir",
      "rtl"
    )
    expect(
      screen.getByRole("link", { name: dictionary.homeCarouselShopAction })
    ).toHaveAttribute("href", "/ar/shop")
    expect(
      screen.getByRole("button", { name: dictionary.homeCarouselPrevious })
    ).toHaveAttribute("title", dictionary.homeCarouselPrevious)
    expect(
      screen.getByRole("button", { name: dictionary.homeCarouselNext })
    ).toHaveAttribute("title", dictionary.homeCarouselNext)
    expect(
      container.querySelector("[data-home-carousel-status]")
    ).toHaveTextContent("العنصر 1 من 3")
    expect(container.textContent).not.toMatch(UNSUPPORTED_CLAIMS)
    expect(container.textContent).not.toMatch(
      /الدفع|الشحن|الضمان|خصم|تقييم|موثّق|اطلب الآن/
    )
  })
})
