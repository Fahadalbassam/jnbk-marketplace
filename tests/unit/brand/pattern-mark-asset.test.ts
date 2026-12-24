import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"

import sharp from "sharp"
import { describe, expect, it } from "vitest"

import {
  PATTERN_CELL_HEIGHT,
  PATTERN_CELL_WIDTH,
  PATTERN_MARK_ON_DARK,
  PATTERN_MARK_ON_DARK_SOURCE_HEIGHT,
  PATTERN_MARK_ON_DARK_SOURCE_WIDTH,
  PATTERN_MARK_ON_LIGHT,
  PATTERN_MARK_ON_LIGHT_SOURCE_HEIGHT,
  PATTERN_MARK_ON_LIGHT_SOURCE_WIDTH,
  PATTERN_MARK_PATHS,
} from "@/lib/brand/pattern-mark-paths"
import { shouldBypassLocaleProxy } from "@/lib/i18n/locale-proxy"

const ASSETS = [
  {
    surface: "dark",
    ownerSource: "public/Brand/jnbk-second-logo-cropped-transparent.png",
    productionAsset: "public/jnbk-brand/jnbk-pattern-mark-on-dark.png",
    publicPath: PATTERN_MARK_ON_DARK,
    width: PATTERN_MARK_ON_DARK_SOURCE_WIDTH,
    height: PATTERN_MARK_ON_DARK_SOURCE_HEIGHT,
    hash: "aa581de6040f16400786aa0c3fc8b0263832fb57c17cafb92edf481dbcf51c68",
  },
  {
    surface: "light",
    ownerSource: "public/Brand/jnbk-logo-trimmed.png",
    productionAsset: "public/jnbk-brand/jnbk-pattern-mark-on-light.png",
    publicPath: PATTERN_MARK_ON_LIGHT,
    width: PATTERN_MARK_ON_LIGHT_SOURCE_WIDTH,
    height: PATTERN_MARK_ON_LIGHT_SOURCE_HEIGHT,
    hash: "c212999ee98e2c4a142576aa2b8a80659c01131d597112b45ea59a3bde9070db",
  },
] as const

function hashFile(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function readPngDimensions(path: string): { width: number; height: number } {
  const buffer = readFileSync(path)
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  }
}

function readPngColorType(path: string): number {
  return readFileSync(path)[25]
}

describe("pattern mark asset admission", () => {
  it("uses distinct Linux-safe theme-specific production paths", () => {
    expect(PATTERN_MARK_ON_DARK).toBe(
      "/jnbk-brand/jnbk-pattern-mark-on-dark.png"
    )
    expect(PATTERN_MARK_ON_LIGHT).toBe(
      "/jnbk-brand/jnbk-pattern-mark-on-light.png"
    )
    expect(PATTERN_MARK_PATHS).toHaveLength(2)
    expect(
      PATTERN_MARK_PATHS.every((path) => path.startsWith("/jnbk-brand/"))
    ).toBe(true)
    expect(
      PATTERN_MARK_PATHS.every((path) => path === path.toLowerCase())
    ).toBe(true)
  })

  it.each(ASSETS)(
    "keeps the $surface-surface asset as a valid RGBA PNG",
    ({ productionAsset, width, height }) => {
      expect(existsSync(productionAsset)).toBe(true)

      const buffer = readFileSync(productionAsset)
      const signature = buffer.subarray(0, 8).toString("hex").toUpperCase()

      expect(signature).toBe("89504E470D0A1A0A")
      expect(readPngDimensions(productionAsset)).toEqual({ width, height })
      expect(readPngColorType(productionAsset)).toBe(6)
    }
  )

  it.each(ASSETS)(
    "preserves the $surface-surface owner bytes by exact copy",
    ({ ownerSource, productionAsset, hash, width, height }) => {
      expect(existsSync(ownerSource)).toBe(true)
      expect(hashFile(ownerSource)).toBe(hash)
      expect(hashFile(productionAsset)).toBe(hash)
      expect(readPngDimensions(ownerSource)).toEqual({ width, height })
    }
  )

  it.each(ASSETS)(
    "retains transparent pixels in the $surface-surface asset",
    async ({ productionAsset }) => {
      const { data } = await sharp(productionAsset)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      const alpha = Array.from(
        { length: data.length / 4 },
        (_, pixel) => data[pixel * 4 + 3]!
      )

      expect(alpha.some((value) => value === 0)).toBe(true)
      expect(alpha.some((value) => value > 0)).toBe(true)
    }
  )

  it("retains white artwork for dark surfaces and black artwork for light surfaces", async () => {
    const darkPixels = await sharp(ASSETS[0].productionAsset)
      .ensureAlpha()
      .raw()
      .toBuffer()
    const lightPixels = await sharp(ASSETS[1].productionAsset)
      .ensureAlpha()
      .raw()
      .toBuffer()
    const hasOpaqueWhite = Array.from(
      { length: darkPixels.length / 4 },
      (_, pixel) => pixel * 4
    ).some(
      (index) =>
        darkPixels[index]! > 240 &&
        darkPixels[index + 1]! > 240 &&
        darkPixels[index + 2]! > 240 &&
        darkPixels[index + 3]! > 200
    )
    const hasOpaqueBlack = Array.from(
      { length: lightPixels.length / 4 },
      (_, pixel) => pixel * 4
    ).some(
      (index) =>
        lightPixels[index]! < 20 &&
        lightPixels[index + 1]! < 20 &&
        lightPixels[index + 2]! < 20 &&
        lightPixels[index + 3]! > 200
    )

    expect(hasOpaqueWhite).toBe(true)
    expect(hasOpaqueBlack).toBe(true)
  })

  it("locks display cell geometry independently from both source files", () => {
    expect(PATTERN_CELL_WIDTH).toBe(170)
    expect(PATTERN_CELL_HEIGHT).toBe(220)
    expect(PATTERN_MARK_ON_DARK_SOURCE_WIDTH).not.toBe(PATTERN_CELL_WIDTH)
    expect(PATTERN_MARK_ON_DARK_SOURCE_HEIGHT).not.toBe(PATTERN_CELL_HEIGHT)
    expect(PATTERN_MARK_ON_LIGHT_SOURCE_WIDTH).toBe(PATTERN_CELL_WIDTH)
    expect(PATTERN_MARK_ON_LIGHT_SOURCE_HEIGHT).toBe(PATTERN_CELL_HEIGHT)
  })

  it.each(ASSETS)("bypasses locale proxy for $publicPath", ({ publicPath }) => {
    expect(shouldBypassLocaleProxy(publicPath)).toBe(true)
  })
})
