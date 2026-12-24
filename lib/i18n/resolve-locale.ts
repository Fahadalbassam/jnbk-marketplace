import type { NextRequest } from "next/server"

import { LOCALE_COOKIE_KEY } from "@/lib/i18n/constants"
import {
  defaultLocale,
  isLocale,
  type Locale,
} from "@/lib/i18n/locales"
type LocaleRequestLike = {
  cookies: {
    get(name: string): { value: string; name: string } | undefined
  }
  headers: {
    get(name: string): string | null
  }
}

function parseAcceptLanguage(header: string | null): Locale | undefined {
  if (!header) {
    return undefined
  }

  const candidates = header
    .split(",")
    .map((part) => {
      const [languageTag, qualityPart] = part.trim().split(";q=")
      const quality = qualityPart ? Number.parseFloat(qualityPart) : 1
      const primary = languageTag?.trim().split("-")[0]?.toLowerCase()

      return {
        primary,
        quality: Number.isFinite(quality) ? quality : 0,
      }
    })
    .filter(
      (candidate): candidate is { primary: string; quality: number } =>
        Boolean(candidate.primary) && candidate.quality > 0
    )
    .sort((left, right) => right.quality - left.quality)

  for (const candidate of candidates) {
    if (candidate.primary === "ar" && isLocale("ar")) {
      return "ar"
    }

    if (candidate.primary === "en" && isLocale("en")) {
      return "en"
    }
  }

  return undefined
}

export function resolveLocale(request: LocaleRequestLike | NextRequest): Locale {
  const cookieValue = request.cookies.get(LOCALE_COOKIE_KEY)?.value

  if (cookieValue && isLocale(cookieValue)) {
    return cookieValue
  }

  const fromHeader = parseAcceptLanguage(request.headers.get("accept-language"))

  if (fromHeader) {
    return fromHeader
  }

  return defaultLocale
}

export function resolveLocaleFromCookieValue(
  cookieValue: string | undefined
): Locale | undefined {
  if (cookieValue && isLocale(cookieValue)) {
    return cookieValue
  }

  return undefined
}
