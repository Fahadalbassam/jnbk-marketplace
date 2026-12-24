import "server-only"

import { sanitizeReturnPath } from "@/lib/auth/return-path"
import type { Locale } from "@/lib/i18n/locales"

export function buildSignInUrl(
  locale: Locale,
  returnTo: string = `/${locale}`
): string {
  const safeReturnTo = sanitizeReturnPath(returnTo)
  const params = new URLSearchParams({ returnTo: safeReturnTo })

  return `/auth/login?${params.toString()}`
}
