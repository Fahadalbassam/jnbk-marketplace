import "server-only"

import { headers } from "next/headers"

import { LOCALE_REQUEST_HEADER } from "@/lib/i18n/constants"
import { defaultLocale, isLocale, type Locale } from "@/lib/i18n/locales"

export async function getRequestLocale(): Promise<Locale> {
  const headerStore = await headers()
  const locale = headerStore.get(LOCALE_REQUEST_HEADER)

  if (locale && isLocale(locale)) {
    return locale
  }

  return defaultLocale
}
