import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import {
  THEME_DEFAULT,
  THEME_OPTIONS,
  THEME_STORAGE_KEY,
} from "@/lib/theme/constants"
import {
  getThemeRootClassName,
  readThemePreferenceFromCookie,
  resolveTheme,
} from "@/lib/theme/resolve-theme"
import { THEME_STORAGE_SYNC_SCRIPT } from "@/lib/theme/theme-storage-sync"

describe("theme constants", () => {
  it("defaults to dark on first visit", () => {
    expect(THEME_DEFAULT).toBe("dark")
  })

  it("exposes dark, light, and system options", () => {
    expect(THEME_OPTIONS).toEqual(["dark", "light", "system"])
  })

  it("uses a namespaced storage key", () => {
    expect(THEME_STORAGE_KEY).toBe("jnbk-theme")
    expect(THEME_STORAGE_KEY).not.toBe("theme")
  })
})

describe("resolveTheme", () => {
  it("defaults to dark without a stored preference", () => {
    expect(resolveTheme(undefined, null)).toBe("dark")
  })

  it("honors explicit light and dark preferences", () => {
    expect(resolveTheme("light", null)).toBe("light")
    expect(resolveTheme("dark", null)).toBe("dark")
  })

  it("resolves historical system preference to dark", () => {
    expect(resolveTheme("system", "light")).toBe("dark")
    expect(resolveTheme("system", "dark")).toBe("dark")
  })

  it("falls back to dark for invalid or missing system hints", () => {
    expect(resolveTheme("system", null)).toBe("dark")
    expect(resolveTheme("invalid", "light")).toBe("dark")
  })

  it("renders the SSR-resolved theme class without making light dark", () => {
    expect(getThemeRootClassName("antialiased font-test", "dark")).toContain(
      "dark"
    )
    expect(getThemeRootClassName("antialiased font-test", "light")).not.toContain(
      "dark"
    )
  })
})

describe("theme storage bootstrap", () => {
  function runBootstrap(cookie: string) {
    const values = new Map<string, string>()
    const document = { cookie }
    const localStorage = {
      setItem(key: string, value: string) {
        values.set(key, value)
      },
    }

    new Function("document", "localStorage", THEME_STORAGE_SYNC_SCRIPT)(
      document,
      localStorage
    )

    return values
  }

  it("uses the existing storage key and accepts only light/dark", () => {
    expect(runBootstrap(`${THEME_STORAGE_KEY}=dark`).get(THEME_STORAGE_KEY)).toBe(
      "dark"
    )
    expect(runBootstrap(`${THEME_STORAGE_KEY}=light`).get(THEME_STORAGE_KEY)).toBe(
      "light"
    )
    expect(runBootstrap(`${THEME_STORAGE_KEY}=system`).has(THEME_STORAGE_KEY)).toBe(
      false
    )
  })

  it("cannot inject arbitrary cookie text into localStorage", () => {
    const values = runBootstrap(
      `${THEME_STORAGE_KEY}=dark%22%3Balert%281%29%3B%22`
    )

    expect(values.has(THEME_STORAGE_KEY)).toBe(false)
    expect(THEME_STORAGE_SYNC_SCRIPT).toContain(
      `localStorage.setItem("${THEME_STORAGE_KEY}",v)`
    )
  })
})

describe("readThemePreferenceFromCookie", () => {
  it("reads a valid theme cookie", () => {
    expect(
      readThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=light; Path=/`)
    ).toBe("light")
  })

  it("ignores malformed cookie values", () => {
    expect(
      readThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=not-a-theme`)
    ).toBeUndefined()
  })

  it("does not throw on malformed percent-encoded cookie values", () => {
    expect(() =>
      readThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=%E0%A4%A`)
    ).not.toThrow()
    expect(
      readThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=%E0%A4%A`)
    ).toBeUndefined()
  })

  it("keeps valid dark, light, and system cookie values", () => {
    expect(readThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=dark`)).toBe(
      "dark"
    )
    expect(readThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=light`)).toBe(
      "light"
    )
    expect(readThemePreferenceFromCookie(`${THEME_STORAGE_KEY}=system`)).toBe(
      "system"
    )
  })
})

describe("globals.css semantic tokens", () => {
  const css = readFileSync("app/globals.css", "utf8")

  const requiredTokens = [
    "--surface-page",
    "--surface-raised",
    "--action-primary",
    "--focus-ring",
    "--touch-target-min",
    "--glass-fallback-surface",
    "--motion-fast",
    "--font-size-body",
  ]

  it.each(requiredTokens)("defines %s", (token) => {
    expect(css).toContain(token)
  })

  it("maps shadcn aliases to semantic tokens", () => {
    expect(css).toContain("--background: var(--surface-page)")
    expect(css).toContain("--primary: var(--action-primary)")
    expect(css).toContain("--ring: var(--focus-ring)")
  })

  it("includes accessibility preference blocks", () => {
    expect(css).toContain("prefers-reduced-motion")
    expect(css).toContain("prefers-reduced-transparency")
    expect(css).toContain("forced-colors")
    expect(css).toContain("prefers-contrast: more")
  })

  it("sets minimum touch target to 44px", () => {
    expect(css).toContain("--touch-target-min: 2.75rem")
  })

  it("avoids self-referential font theme variables", () => {
    expect(css).not.toContain("--font-sans: var(--font-sans)")
    expect(css).toContain("--font-geist-sans")
    expect(css).toContain("--font-noto-sans-arabic")
    expect(css).toContain("--font-geist-mono")
  })
})

describe("theme provider source", () => {
  const source = readFileSync("components/theme-provider.tsx", "utf8")

  it("does not register a global keyboard shortcut", () => {
    expect(source).not.toContain("keydown")
    expect(source).not.toContain("ThemeHotkey")
  })

  it("persists preference with the namespaced storage key", () => {
    expect(source).toContain("storageKey={THEME_STORAGE_KEY}")
    expect(source).toContain("defaultTheme={THEME_DEFAULT}")
    expect(source).toContain("disableTransitionOnChange")
  })

  it("syncs theme preference to a cookie for CSP-safe SSR", () => {
    expect(source).toContain("writeThemeCookie")
    expect(source).toContain("document.cookie")
  })
})

describe("CSP-safe theme boundary", () => {
  it("does not ship an inline blocking script component", () => {
    expect(() => readFileSync("components/theme-blocking-script.tsx", "utf8")).toThrow()
  })

  it("resolves theme on the server from cookies", () => {
    const layout = readFileSync("app/layout.tsx", "utf8")
    expect(layout).toContain("getServerResolvedTheme")
    expect(layout).toContain("__html: THEME_STORAGE_SYNC_SCRIPT")
    expect(layout).not.toContain("ThemeBlockingScript")
  })

  it("uses a server-rendered bootstrap instead of next/script beforeInteractive", () => {
    const layout = readFileSync("app/layout.tsx", "utf8")
    expect(layout).toContain('id="jnbk-theme-storage-sync"')
    expect(layout).toContain("dangerouslySetInnerHTML")
    expect(layout).not.toContain("from \"next/script\"")
    expect(layout).not.toContain('strategy="beforeInteractive"')
  })

  it("keeps the root layout server-renderable", () => {
    const layout = readFileSync("app/layout.tsx", "utf8")
    expect(layout).toContain("export default async function RootLayout")
    expect(layout).toContain("<html")
    expect(layout).toContain("getServerResolvedTheme")
    expect(layout).toContain("style={{ colorScheme: resolvedTheme }}")
  })
})

describe("font configuration", () => {
  const source = readFileSync("lib/fonts.ts", "utf8")

  it("loads Geist for English and Geist Mono for technical text", () => {
    expect(source).toContain("Geist")
    expect(source).toContain("Geist_Mono")
  })

  it("loads Noto Sans Arabic for Arabic UI", () => {
    expect(source).toContain("Noto_Sans_Arabic")
    expect(source).toContain('subsets: ["arabic"]')
  })

  it("does not assign Latin-only font as Arabic truth", () => {
    expect(source).not.toContain("Noto_Sans(")
  })
})
