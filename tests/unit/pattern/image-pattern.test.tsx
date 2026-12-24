import { readFileSync } from "node:fs"

import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import styles from "@/components/jnbk/pattern/image-pattern.module.css"
import {
  computeEffectiveColumns,
  computePerspectiveOpacity,
  computePerspectiveScale,
  ImagePattern,
} from "@/components/jnbk/pattern/image-pattern"
import {
  PATTERN_DARK_OPACITY_DECREASE,
  PATTERN_DARK_TOP_OPACITY,
  PATTERN_CELL_HEIGHT,
  PATTERN_CELL_WIDTH,
  PATTERN_COLUMN_COUNT,
  PATTERN_LIGHT_OPACITY_DECREASE,
  PATTERN_LIGHT_TOP_OPACITY,
  PATTERN_MARK_ON_DARK,
  PATTERN_MARK_ON_LIGHT,
  PATTERN_PERSPECTIVE_END_SCALE,
  PATTERN_PERSPECTIVE_MAX_SCALE,
  PATTERN_PERSPECTIVE_MIN_SCALE,
  PATTERN_PERSPECTIVE_START_SCALE,
  PATTERN_ROW_COUNT,
  PATTERN_ROW_SHIFT,
} from "@/lib/brand/pattern-mark-paths"

describe("ImagePattern", () => {
  it("retains the reusable decorative exact-grid mode", () => {
    const { container } = render(
      <ImagePattern
        src={PATTERN_MARK_ON_LIGHT}
        imageWidth={PATTERN_CELL_WIDTH}
        imageHeight={PATTERN_CELL_HEIGHT}
        rows={PATTERN_ROW_COUNT}
        columns={PATTERN_COLUMN_COUNT}
        rowShift={PATTERN_ROW_SHIFT}
      />
    )

    const root = container.firstElementChild as HTMLElement

    expect(root).toHaveAttribute("aria-hidden", "true")
    expect(root.className).toContain(styles.viewport)
    expect(root).toHaveAttribute("data-image-pattern-mode", "exact")
    expect(root).toHaveAttribute("data-image-pattern-effective-columns", "15")

    const css = readFileSync(
      "components/jnbk/pattern/image-pattern.module.css",
      "utf8"
    )
    expect(css).toContain("pointer-events: none")
    expect(css).toContain("user-select: none")
    expect(css).toContain("overflow: hidden")

    expect(root.style.getPropertyValue("--image-pattern-width")).toBe("170px")
    expect(root.style.getPropertyValue("--image-pattern-height")).toBe("220px")
    expect(root.style.getPropertyValue("--image-pattern-row-shift")).toBe(
      "100px"
    )

    const rows = container.querySelectorAll("[data-image-pattern-row]")
    expect(rows).toHaveLength(6)

    const rowIndexes = Array.from(rows).map((row) =>
      Number(row.getAttribute("data-image-pattern-row"))
    )
    expect(rowIndexes).toEqual([0, 1, 2, 3, 4, 5])

    rows.forEach((row, index) => {
      expect((row as HTMLElement).style.marginInlineStart).toBe(
        `${(index - (PATTERN_ROW_COUNT - 1)) * PATTERN_ROW_SHIFT}px`
      )
    })

    const images = container.querySelectorAll("img")
    expect(images.length).toBe(15 * PATTERN_ROW_COUNT)

    images.forEach((image) => {
      expect(image).toHaveAttribute("alt", "")
      expect(image).toHaveAttribute("draggable", "false")
      expect(image).toHaveAttribute("width", "170")
      expect(image).toHaveAttribute("height", "220")
      expect(image).toHaveAttribute("src", PATTERN_MARK_ON_LIGHT)
      expect(image).toHaveAttribute("data-image-pattern-theme", "shared")
    })

    const tiles = container.querySelectorAll("[data-image-pattern-scale]")
    expect(tiles).toHaveLength(15 * PATTERN_ROW_COUNT)
    expect(
      Array.from(tiles).every(
        (tile) => tile.getAttribute("data-image-pattern-scale") === "1"
      )
    ).toBe(true)
  })

  it("renders both theme sources for CSS-only selection", () => {
    const { container } = render(
      <ImagePattern
        darkSrc={PATTERN_MARK_ON_DARK}
        lightSrc={PATTERN_MARK_ON_LIGHT}
        imageWidth={PATTERN_CELL_WIDTH}
        imageHeight={PATTERN_CELL_HEIGHT}
      />
    )

    const lightImages = container.querySelectorAll(
      '[data-image-pattern-theme="light"]'
    )
    const darkImages = container.querySelectorAll(
      '[data-image-pattern-theme="dark"]'
    )
    const css = readFileSync(
      "components/jnbk/pattern/image-pattern.module.css",
      "utf8"
    )
    const source = readFileSync(
      "components/jnbk/pattern/image-pattern.tsx",
      "utf8"
    )

    expect(lightImages).toHaveLength(15 * PATTERN_ROW_COUNT)
    expect(darkImages).toHaveLength(15 * PATTERN_ROW_COUNT)
    expect(lightImages[0]).toHaveAttribute("src", PATTERN_MARK_ON_LIGHT)
    expect(darkImages[0]).toHaveAttribute("src", PATTERN_MARK_ON_DARK)
    expect(css).toContain(":global(.dark) .lightSource")
    expect(css).toContain(":global(.dark) .darkSource")
    expect(source).not.toMatch(/useTheme|useEffect|matchMedia|window\./)
  })

  it("applies deterministic perspective scales that decrease toward bottom-right", () => {
    const { container } = render(
      <ImagePattern
        darkSrc={PATTERN_MARK_ON_DARK}
        lightSrc={PATTERN_MARK_ON_LIGHT}
        imageWidth={PATTERN_CELL_WIDTH}
        imageHeight={PATTERN_CELL_HEIGHT}
        rows={PATTERN_ROW_COUNT}
        columns={PATTERN_COLUMN_COUNT}
        rowShift={PATTERN_ROW_SHIFT}
        perspective
        perspectiveStartScale={PATTERN_PERSPECTIVE_START_SCALE}
        perspectiveEndScale={PATTERN_PERSPECTIVE_END_SCALE}
      />
    )
    const root = container.firstElementChild as HTMLElement
    const rows = Array.from(
      container.querySelectorAll("[data-image-pattern-row]")
    )
    const firstRowScales = Array.from(
      rows[0]!.querySelectorAll("[data-image-pattern-scale]")
    ).map((tile) => Number(tile.getAttribute("data-image-pattern-scale")))
    const lastRowScales = Array.from(
      rows.at(-1)!.querySelectorAll("[data-image-pattern-scale]")
    ).map((tile) => Number(tile.getAttribute("data-image-pattern-scale")))
    const topLeft = firstRowScales[0]!
    const topRight = firstRowScales.at(-1)!
    const bottomLeft = lastRowScales[0]!
    const bottomRight = lastRowScales.at(-1)!

    expect(root).toHaveAttribute("data-image-pattern-mode", "perspective")
    expect(topLeft).toBe(PATTERN_PERSPECTIVE_START_SCALE)
    expect(topRight).toBeCloseTo(0.592, 3)
    expect(bottomLeft).toBeCloseTo(0.448, 3)
    expect(bottomRight).toBe(PATTERN_PERSPECTIVE_END_SCALE)
    expect(topLeft).toBeGreaterThan(topRight)
    expect(topRight).toBeGreaterThan(bottomRight)
    expect(topLeft).toBeGreaterThan(bottomLeft)
    expect(topLeft).toBeGreaterThanOrEqual(0.68)
    expect(topLeft).toBeLessThanOrEqual(0.76)
    expect(bottomRight).toBeGreaterThanOrEqual(0.28)
    expect(bottomRight).toBeLessThanOrEqual(0.36)
    expect(
      firstRowScales.every((scale, index) => {
        return index === 0 || scale <= firstRowScales[index - 1]!
      })
    ).toBe(true)
    expect(
      lastRowScales.every((scale, index) => {
        return index === 0 || scale <= lastRowScales[index - 1]!
      })
    ).toBe(true)
    expect(bottomLeft).toBeLessThan(topLeft)
  })

  it("applies deterministic theme-specific opacity that fades by row", () => {
    const { container } = render(
      <ImagePattern
        darkSrc={PATTERN_MARK_ON_DARK}
        lightSrc={PATTERN_MARK_ON_LIGHT}
        imageWidth={PATTERN_CELL_WIDTH}
        imageHeight={PATTERN_CELL_HEIGHT}
        rows={PATTERN_ROW_COUNT}
        columns={PATTERN_COLUMN_COUNT}
        rowShift={PATTERN_ROW_SHIFT}
        perspective
      />
    )
    const rows = Array.from(
      container.querySelectorAll("[data-image-pattern-row]")
    )
    const firstRow = rows[0] as HTMLElement
    const lastRow = rows.at(-1) as HTMLElement

    expect(firstRow).toHaveAttribute(
      "data-image-pattern-light-opacity",
      String(PATTERN_LIGHT_TOP_OPACITY)
    )
    expect(lastRow).toHaveAttribute("data-image-pattern-light-opacity", "0.025")
    expect(firstRow).toHaveAttribute(
      "data-image-pattern-dark-opacity",
      String(PATTERN_DARK_TOP_OPACITY)
    )
    expect(lastRow).toHaveAttribute("data-image-pattern-dark-opacity", "0.035")
    expect(Number(lastRow.dataset.imagePatternLightOpacity)).toBeLessThan(
      Number(firstRow.dataset.imagePatternLightOpacity)
    )
    expect(Number(lastRow.dataset.imagePatternDarkOpacity)).toBeLessThan(
      Number(firstRow.dataset.imagePatternDarkOpacity)
    )
    expect(
      computePerspectiveOpacity({
        rowIndex: PATTERN_ROW_COUNT - 1,
        rows: PATTERN_ROW_COUNT,
        topOpacity: PATTERN_LIGHT_TOP_OPACITY,
        opacityDecrease: PATTERN_LIGHT_OPACITY_DECREASE,
      })
    ).toBe(0.025)
    expect(
      computePerspectiveOpacity({
        rowIndex: PATTERN_ROW_COUNT - 1,
        rows: PATTERN_ROW_COUNT,
        topOpacity: PATTERN_DARK_TOP_OPACITY,
        opacityDecrease: PATTERN_DARK_OPACITY_DECREASE,
      })
    ).toBe(0.035)
  })

  it("clamps perspective values and retains sufficient offscreen coverage", () => {
    const effectiveColumns = computeEffectiveColumns(
      PATTERN_COLUMN_COUNT,
      PATTERN_ROW_COUNT,
      PATTERN_ROW_SHIFT,
      PATTERN_CELL_WIDTH
    )
    const maximumShift = (PATTERN_ROW_COUNT - 1) * PATTERN_ROW_SHIFT

    expect(
      computePerspectiveScale({
        rowIndex: 0,
        visibleColumnIndex: 0,
        rows: PATTERN_ROW_COUNT,
        columns: effectiveColumns,
        startScale: 2,
        endScale: 0,
      })
    ).toBe(PATTERN_PERSPECTIVE_MAX_SCALE)
    expect(
      computePerspectiveScale({
        rowIndex: PATTERN_ROW_COUNT - 1,
        visibleColumnIndex: effectiveColumns - 1,
        rows: PATTERN_ROW_COUNT,
        columns: effectiveColumns,
        startScale: 2,
        endScale: 0,
      })
    ).toBe(PATTERN_PERSPECTIVE_MIN_SCALE)
    expect(effectiveColumns * PATTERN_CELL_WIDTH).toBeGreaterThanOrEqual(
      1440 + maximumShift
    )

    const { container } = render(
      <ImagePattern
        src={PATTERN_MARK_ON_LIGHT}
        imageWidth={PATTERN_CELL_WIDTH}
        imageHeight={PATTERN_CELL_HEIGHT}
        rows={PATTERN_ROW_COUNT}
        columns={PATTERN_COLUMN_COUNT}
        rowShift={PATTERN_ROW_SHIFT}
      />
    )
    const rowOffsets = Array.from(
      container.querySelectorAll("[data-image-pattern-row]")
    ).map((row) =>
      Number.parseInt((row as HTMLElement).style.marginInlineStart)
    )

    expect(rowOffsets[0]).toBe(-maximumShift)
    expect(rowOffsets.at(-1)).toBe(0)
    expect(
      rowOffsets.every((offset, index) => {
        return (
          index === 0 || offset - rowOffsets[index - 1]! === PATTERN_ROW_SHIFT
        )
      })
    ).toBe(true)
  })

  it("keeps physical LTR progression, transparent canvas, zero gaps, and no rotation or animation", () => {
    const css = readFileSync(
      "components/jnbk/pattern/image-pattern.module.css",
      "utf8"
    )
    const source = readFileSync(
      "components/jnbk/pattern/image-pattern.tsx",
      "utf8"
    )

    expect(css).toContain("gap: 0")
    expect(css).toContain("direction: ltr")
    expect(css).toContain("background: transparent")
    expect(css).toContain("transform: scale(var(--image-pattern-tile-scale))")
    expect(css).not.toMatch(/animation|rotate|parallax/i)
    expect(source).not.toMatch(/animation|rotate|parallax|random/i)
    expect(source).not.toMatch(/from ["']next\/image["']/)
    expect(source).not.toMatch(/<Image[\s/>]/)
    expect(source).not.toMatch(/mirror|translate/i)
  })
})
