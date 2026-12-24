import { describe, expect, it } from "vitest"

import { LOCALE_COOKIE_KEY } from "@/lib/i18n/constants"
import { locales } from "@/lib/i18n/locales"
import { resolveLocale, resolveLocaleFromCookieValue } from "@/lib/i18n/resolve-locale"

function createRequest({
  cookie,
  acceptLanguage,
}: {
  cookie?: string
  acceptLanguage?: string
}) {
  return {
    cookies: {
      get(name: string) {
        if (name !== LOCALE_COOKIE_KEY || !cookie) {
          return undefined
        }

        return { name: LOCALE_COOKIE_KEY, value: cookie }
      },
    },
    headers: {
      get(name: string) {
        if (name.toLowerCase() === "accept-language") {
          return acceptLanguage ?? null
        }

        return null
      },
    },
  }
}

describe("locale allowlist", () => {
  it("supports exactly en and ar", () => {
    expect(locales).toEqual(["en", "ar"])
  })
})

describe("resolveLocale", () => {
  it("selects a valid cookie locale", () => {
    expect(resolveLocale(createRequest({ cookie: "ar" }))).toBe("ar")
  })

  it("falls back when the cookie locale is invalid", () => {
    expect(
      resolveLocale(
        createRequest({ cookie: "fr", acceptLanguage: "en-US,en;q=0.9" })
      )
    ).toBe("en")
  })

  it("prefers Arabic from Accept-Language", () => {
    expect(
      resolveLocale(createRequest({ acceptLanguage: "ar-SA,ar;q=0.9,en;q=0.8" }))
    ).toBe("ar")
  })

  it("prefers English from Accept-Language", () => {
    expect(
      resolveLocale(createRequest({ acceptLanguage: "en-US,en;q=0.9" }))
    ).toBe("en")
  })

  it("defaults to en without cookie or supported language", () => {
    expect(resolveLocale(createRequest({}))).toBe("en")
    expect(resolveLocale(createRequest({ acceptLanguage: "fr-FR,fr;q=0.9" }))).toBe(
      "en"
    )
  })
})

describe("resolveLocaleFromCookieValue", () => {
  it("normalizes only allowlisted locales", () => {
    expect(resolveLocaleFromCookieValue("ar")).toBe("ar")
    expect(resolveLocaleFromCookieValue("https://evil.example")).toBeUndefined()
  })
})
