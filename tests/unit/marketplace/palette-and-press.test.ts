import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import {
  MARKETPLACE_CART_PRESS_SOURCE,
  MARKETPLACE_PRESS_FEEDBACK_CLASS,
} from "@/components/jnbk/marketplace/press-feedback"

describe("scoped marketplace palette and press feedback", () => {
  const css = readFileSync("app/globals.css", "utf8")

  it("locks white-over-cool-gray light marketplace surfaces", () => {
    expect(css).toContain("--marketplace-page-canvas: hsl(240 7% 96.4%)")
    expect(css).toContain("--marketplace-card: hsl(0 0% 100%)")
    expect(css).toContain("--marketplace-card-foreground: hsl(240 10% 3.9%)")
    expect(css).toContain("--marketplace-secondary: hsl(240 6% 92.8%)")
    expect(css).toContain("--marketplace-inset: hsl(240 6% 90.8%)")
    expect(css).toContain("--marketplace-border: hsl(240 7% 81.5%)")
    expect(css).toContain("--marketplace-border-strong: hsl(240 7% 76%)")
    expect(css).toContain("--marketplace-primary-action: hsl(240 5.9% 10%)")
    expect(css).toContain(
      "--marketplace-primary-action-foreground: hsl(0 0% 98%)"
    )
    expect(css).toContain(".marketplace-page-canvas")
    expect(css).toContain(".marketplace-card,")
    expect(css).toContain(".marketplace-sidebar-card,")
    expect(css).toContain(".marketplace-popover")
  })

  it("locks dark navy/charcoal cards and the legacy shadow hierarchy", () => {
    expect(css).toContain("--marketplace-page-canvas: hsl(222 17% 9%)")
    expect(css).toContain("--marketplace-card: hsl(223 15% 13%)")
    expect(css).toContain("--marketplace-border: hsl(223 12% 28%)")
    expect(css).toContain("0 18px 45px")
    expect(css).toContain("hsl(240 10% 3.9% / 0.09)")
    expect(css).toContain("0 10px 28px")
    expect(css).toContain("hsl(240 10% 3.9% / 0.06)")
    expect(css).toContain("0 1px 2px rgba(0, 0, 0, 0.42)")
    expect(css).toContain("0 12px 30px rgba(0, 0, 0, 0.22)")
  })

  it("keeps warm foundation tokens while overriding forced-color semantics", () => {
    expect(css).toContain("--surface-raised: oklch(0.96 0.025 85)")
    expect(css).toContain("--action-primary: oklch(0.52 0.17 42)")
    expect(css).toContain("--marketplace-page-canvas: Canvas")
    expect(css).toContain("--marketplace-card: Canvas")
    expect(css).toContain("--marketplace-card-foreground: CanvasText")
  })

  it("records the bounded fallback and disables transforms for reduced motion", () => {
    expect(MARKETPLACE_CART_PRESS_SOURCE).toContain(
      "no cart press transform was found"
    )
    expect(MARKETPLACE_PRESS_FEEDBACK_CLASS).toContain(
      "motion-safe:duration-100"
    )
    expect(MARKETPLACE_PRESS_FEEDBACK_CLASS).toContain("motion-safe:ease-out")
    expect(MARKETPLACE_PRESS_FEEDBACK_CLASS).toContain(
      "motion-safe:active:scale-[0.94]"
    )
    expect(MARKETPLACE_PRESS_FEEDBACK_CLASS).toContain(
      "motion-reduce:transform-none"
    )
    expect(MARKETPLACE_PRESS_FEEDBACK_CLASS).toContain(
      "active:not-aria-[haspopup]:translate-y-0"
    )
    expect(MARKETPLACE_PRESS_FEEDBACK_CLASS).not.toMatch(
      /rotate|animate-|infinite|bounce/
    )
  })

  it("applies the same press contract to listing, header, and detail cart controls", () => {
    const sources = [
      "components/jnbk/marketplace/listing-card.tsx",
      "features/discovery-cart/cart-button.tsx",
      "components/jnbk/marketplace/listing-detail-cart-action.tsx",
    ].map((path) => readFileSync(path, "utf8"))

    for (const source of sources) {
      expect(source).toContain("MARKETPLACE_PRESS_FEEDBACK_CLASS")
      expect(source).not.toMatch(/rotate|animate-(?:spin|bounce|pulse)/)
    }
  })

  it("keeps ordinary marketplace actions free of orange and global primary fills", () => {
    const source = [
      "components/jnbk/marketplace/listing-card.tsx",
      "components/jnbk/marketplace/service-card.tsx",
      "components/jnbk/marketplace/listing-detail.tsx",
      "components/jnbk/marketplace/service-detail.tsx",
      "features/discovery-cart/cart-button.tsx",
      "features/discovery-cart/cart-page.tsx",
    ]
      .map((path) => readFileSync(path, "utf8"))
      .join("\n")

    expect(source).not.toMatch(
      /bg-primary|text-primary(?:-foreground)?|orange|brand/
    )
  })
})
