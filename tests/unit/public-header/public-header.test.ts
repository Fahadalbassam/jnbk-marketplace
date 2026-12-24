import { existsSync, readFileSync } from "node:fs"
import { createHash } from "node:crypto"

import { describe, expect, it } from "vitest"

import { buildSignInUrl } from "@/lib/auth/sign-in-url"
import {
  WORDMARK_INTRINSIC_HEIGHT,
  WORDMARK_INTRINSIC_WIDTH,
  WORDMARK_ON_DARK,
  WORDMARK_ON_LIGHT,
  WORDMARK_PATHS,
} from "@/lib/brand/wordmark-paths"
import {
  buildLocaleCookieString,
  LOCALE_COOKIE_MAX_AGE_SECONDS,
} from "@/lib/i18n/locale-cookie"
import { LOCALE_COOKIE_KEY } from "@/lib/i18n/constants"
import { shouldBypassLocaleProxy } from "@/lib/i18n/locale-proxy"
import {
  getEnabledPublicNavDescriptors,
  hasEnabledSearchRoute,
  switchLocalePath,
} from "@/lib/navigation/public-nav"
import { PUBLIC_NAV_REGISTRY } from "@/lib/navigation/public-nav-registry"
import { PUBLIC_THEME_OPTIONS, THEME_OPTIONS } from "@/lib/theme/constants"
import { isThemeOption, resolveTheme } from "@/lib/theme/resolve-theme"

const OWNER_DARK_SOURCE = "public/Brand/jnbk-wordmark-source-white.png"
const OWNER_LIGHT_SOURCE = "public/Brand/jnbk-wordmark-source.png"
const PRODUCTION_DARK = "public/jnbk-brand/jnbk-wordmark-on-dark.png"
const PRODUCTION_LIGHT = "public/jnbk-brand/jnbk-wordmark-on-light.png"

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

describe("public navigation descriptors", () => {
  it("enables only route-backed public destinations", () => {
    const enabled = getEnabledPublicNavDescriptors()

    expect(enabled.every((descriptor) => descriptor.enabled)).toBe(true)
    expect(enabled.map((descriptor) => descriptor.id)).toEqual([
      "nav.home",
      "nav.shop",
      "nav.services",
      "nav.about",
    ])
    expect(
      enabled.some((descriptor) => descriptor.id === "nav.providers")
    ).toBe(false)
  })

  it("retains disabled entries in the registry for future routes", () => {
    expect(
      PUBLIC_NAV_REGISTRY.some(
        (item) => item.id === "nav.categories" && !item.enabled
      )
    ).toBe(true)
    expect(
      PUBLIC_NAV_REGISTRY.some(
        (item) => item.id === "nav.messages" && !item.enabled
      )
    ).toBe(true)
  })

  it("does not infer a search control from discovery route availability", () => {
    expect(hasEnabledSearchRoute()).toBe(false)
  })
})

describe("locale switching", () => {
  it("accepts only en and ar locale paths", () => {
    expect(switchLocalePath("/en", "ar")).toBe("/ar")
    expect(switchLocalePath("/ar", "en")).toBe("/en")
    expect(switchLocalePath("/en/shop", "ar")).toBe("/ar/shop")
    expect(
      switchLocalePath(
        "/en/shop/posts/preview-listing-desk-organizer",
        "ar"
      )
    ).toBe("/ar/shop/posts/preview-listing-desk-organizer")
    expect(
      switchLocalePath(
        "/ar/services/posts/preview-service-product-photography",
        "en"
      )
    ).toBe("/en/services/posts/preview-service-product-photography")
  })

  it("rejects arbitrary or external paths", () => {
    expect(switchLocalePath("/fr", "en")).toBeNull()
    expect(switchLocalePath("https://evil.example", "en")).toBeNull()
    expect(switchLocalePath("/auth/login", "ar")).toBeNull()
  })

  it("uses bounded locale cookie attributes", () => {
    const cookie = buildLocaleCookieString("ar")

    expect(cookie).toContain(`${LOCALE_COOKIE_KEY}=ar`)
    expect(cookie).toContain("Path=/")
    expect(cookie).toContain("SameSite=Lax")
    expect(cookie).toContain(`Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}`)
  })
})

describe("theme control contract", () => {
  it.each(["dark", "light", "system"])("accepts stored %s", (value) => {
    expect(isThemeOption(value)).toBe(true)
  })

  it("rejects arbitrary theme values", () => {
    expect(isThemeOption("sepia")).toBe(false)
    expect(isThemeOption("")).toBe(false)
    expect(THEME_OPTIONS).toEqual(["dark", "light", "system"])
    expect(PUBLIC_THEME_OPTIONS).toEqual(["dark", "light"])
  })

  it("normalizes historical system preference to dark", () => {
    expect(resolveTheme("system", "light")).toBe("dark")
    expect(resolveTheme("system", "dark")).toBe("dark")
    expect(resolveTheme("system", null)).toBe("dark")
  })
})

describe("sign-in entry", () => {
  it("returns locale-bounded internal returnTo only", () => {
    expect(buildSignInUrl("en")).toBe("/auth/login?returnTo=%2Fen")
    expect(buildSignInUrl("ar")).toBe("/auth/login?returnTo=%2Far")
    expect(buildSignInUrl("en")).not.toContain("http")
    expect(buildSignInUrl("en")).not.toContain("//")
  })
})

describe("brand wordmarks", () => {
  it("uses the unique jnbk-brand production paths only", () => {
    expect(WORDMARK_ON_DARK).toBe("/jnbk-brand/jnbk-wordmark-on-dark.png")
    expect(WORDMARK_ON_LIGHT).toBe("/jnbk-brand/jnbk-wordmark-on-light.png")
    expect(WORDMARK_PATHS.every((path) => !path.startsWith("/brand/"))).toBe(
      true
    )
    expect(
      WORDMARK_PATHS.every((path) => path.startsWith("/jnbk-brand/"))
    ).toBe(true)
  })

  it("keeps admitted production files on disk as valid cropped derivatives", () => {
    expect(existsSync(PRODUCTION_DARK)).toBe(true)
    expect(existsSync(PRODUCTION_LIGHT)).toBe(true)

    const darkDimensions = readPngDimensions(PRODUCTION_DARK)
    const lightDimensions = readPngDimensions(PRODUCTION_LIGHT)

    expect(darkDimensions.width).toBe(WORDMARK_INTRINSIC_WIDTH)
    expect(darkDimensions.height).toBe(WORDMARK_INTRINSIC_HEIGHT)
    expect(lightDimensions.width).toBe(WORDMARK_INTRINSIC_WIDTH)
    expect(lightDimensions.height).toBe(WORDMARK_INTRINSIC_HEIGHT)
    expect(darkDimensions.width).toBeGreaterThan(0)
    expect(darkDimensions.height).toBeGreaterThan(0)
    expect(lightDimensions.width).toBeGreaterThan(0)
    expect(lightDimensions.height).toBeGreaterThan(0)

    expect(hashFile(PRODUCTION_DARK)).not.toBe(hashFile(OWNER_DARK_SOURCE))
    expect(hashFile(PRODUCTION_LIGHT)).not.toBe(hashFile(OWNER_LIGHT_SOURCE))
  })

  it("leaves owner Brand source files unchanged", () => {
    expect(existsSync(OWNER_DARK_SOURCE)).toBe(true)
    expect(existsSync(OWNER_LIGHT_SOURCE)).toBe(true)
    expect(readPngDimensions(OWNER_DARK_SOURCE)).toEqual({
      width: 606,
      height: 387,
    })
    expect(readPngDimensions(OWNER_LIGHT_SOURCE)).toEqual({
      width: 606,
      height: 387,
    })
  })

  it("does not retain the conflicting public/brand production copies", () => {
    expect(existsSync("public/brand/jnbk-wordmark-on-dark.png")).toBe(false)
    expect(existsSync("public/brand/jnbk-wordmark-on-light.png")).toBe(false)
  })

  it.each([WORDMARK_ON_DARK, WORDMARK_ON_LIGHT])(
    "bypasses locale proxy for static wordmark %s",
    (pathname) => {
      expect(shouldBypassLocaleProxy(pathname)).toBe(true)
    }
  )
})
