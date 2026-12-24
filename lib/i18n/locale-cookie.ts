import { LOCALE_COOKIE_KEY } from "@/lib/i18n/constants"
import { isLocale, type Locale } from "@/lib/i18n/locales"

export const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365

export function buildLocaleCookieValue(locale: Locale): string {
  return locale
}

export function buildLocaleCookieString(locale: Locale): string {
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : ""

  return `${LOCALE_COOKIE_KEY}=${encodeURIComponent(locale)}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`
}

export function writeLocaleCookie(locale: Locale): void {
  if (typeof document === "undefined") {
    return
  }

  document.cookie = buildLocaleCookieString(locale)
}

export function parseLocaleCookieValue(value: string | undefined): Locale | undefined {
  if (!value) {
    return undefined
  }

  try {
    const decoded = decodeURIComponent(value)

    if (isLocale(decoded)) {
      return decoded
    }
  } catch {
    return undefined
  }

  return undefined
}
