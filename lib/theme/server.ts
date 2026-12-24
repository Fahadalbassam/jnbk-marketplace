import { cookies, headers } from "next/headers"

import { THEME_STORAGE_KEY } from "@/lib/theme/constants"
import {
  readThemePreferenceFromCookie,
  resolveTheme,
  type ResolvedTheme,
} from "@/lib/theme/resolve-theme"

export async function getServerResolvedTheme(): Promise<ResolvedTheme> {
  const cookieStore = await cookies()
  const headerStore = await headers()
  const storedPreference =
    cookieStore.get(THEME_STORAGE_KEY)?.value ??
    readThemePreferenceFromCookie(headerStore.get("cookie"))
  const prefersColorScheme = headerStore.get("sec-ch-prefers-color-scheme")

  return resolveTheme(storedPreference, prefersColorScheme)
}
