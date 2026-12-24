import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  computeHeroPatternImagesPerRow,
  JnbkHeroPattern,
} from "@/components/jnbk/pattern/jnbk-hero-pattern"
import {
  HERO_PATTERN_MARK_ON_DARK,
  HERO_PATTERN_MARK_ON_LIGHT,
} from "@/lib/brand/pattern-mark-paths"

describe("JnbkHeroPattern", () => {
  it("renders theme-aware repeated logo images with approved geometry", () => {
    const { container } = render(
      <JnbkHeroPattern
        imageWidth={54}
        imageHeight={68}
        rowShift={32}
        opacity={0.1}
        rows={7}
        columns={24}
      />
    )

    const viewport = container.querySelector("[data-jnbk-hero-pattern]")
    const lightImages = container.querySelectorAll(
      '[data-jnbk-hero-pattern-theme="light"]'
    )
    const darkImages = container.querySelectorAll(
      '[data-jnbk-hero-pattern-theme="dark"]'
    )
    const rows = container.querySelectorAll("[data-jnbk-hero-pattern-row]")

    expect(viewport).toBeTruthy()
    expect(viewport).toHaveAttribute("aria-hidden", "true")
    expect(rows).toHaveLength(7)
    expect(lightImages).toHaveLength(7 * 38)
    expect(darkImages).toHaveLength(7 * 38)

    for (const image of lightImages) {
      expect(image).toHaveAttribute("src", HERO_PATTERN_MARK_ON_LIGHT)
      expect(image).toHaveAttribute("alt", "")
      expect(image).toHaveAttribute("draggable", "false")
      expect(image).toHaveAttribute("width", "54")
      expect(image).toHaveAttribute("height", "68")
    }

    for (const image of darkImages) {
      expect(image).toHaveAttribute("src", HERO_PATTERN_MARK_ON_DARK)
      expect(image).toHaveAttribute("alt", "")
      expect(image).toHaveAttribute("draggable", "false")
    }
  })

  it("computes enough images per row to cover progressive row shifts", () => {
    expect(
      computeHeroPatternImagesPerRow({
        columns: 24,
        rows: 7,
        rowShift: 32,
        imageWidth: 54,
      })
    ).toBe(38)

    const { container } = render(
      <JnbkHeroPattern rows={7} columns={24} rowShift={32} imageWidth={54} />
    )

    expect(container.querySelectorAll("img")).toHaveLength(7 * 38 * 2)
  })

  it("does not rotate or transform individual images", () => {
    const { container } = render(<JnbkHeroPattern />)
    const image = container.querySelector("img")

    expect(image).toBeTruthy()
    expect(image?.style.transform).toBe("")
    expect(image?.getAttribute("style")).toBeNull()
  })
})
