import {
  THEME_DEFAULT,
  THEME_OPTIONS,
  THEME_STORAGE_KEY,
  type ThemeOption,
} from "@/lib/theme/constants"

export type ResolvedTheme = "dark" | "light"

export function getThemeRootClassName(
  baseClassName: string,
  resolvedTheme: ResolvedTheme
): string {
  return [baseClassName, resolvedTheme === "dark" ? "dark" : null]
    .filter((className): className is string => Boolean(className))
    .join(" ")
}

export function isThemeOption(value: string): value is ThemeOption {
  return (THEME_OPTIONS as readonly string[]).includes(value)
}

function safeDecodeURIComponent(value: string): string | undefined {
  try {
    return decodeURIComponent(value)
  } catch {
    return undefined
  }
}

/**
 * Resolves a stored theme preference to a concrete light/dark class for SSR.
 * Historical `system` values normalize to the dark default.
 */
export function resolveTheme(
  storedPreference: string | undefined,
  prefersColorScheme?: string | null
): ResolvedTheme {
  void prefersColorScheme
  if (storedPreference === "light" || storedPreference === "dark") {
    return storedPreference
  }

  if (storedPreference === "system") {
    return THEME_DEFAULT
  }

  return THEME_DEFAULT
}

export function readThemePreferenceFromCookie(
  cookieHeader: string | null | undefined
): string | undefined {
  if (!cookieHeader) {
    return undefined
  }

  const prefix = `${THEME_STORAGE_KEY}=`

  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim()

    if (trimmed.startsWith(prefix)) {
      const rawValue = trimmed.slice(prefix.length)
      const value = safeDecodeURIComponent(rawValue)

      if (value && isThemeOption(value)) {
        return value
      }

      return undefined
    }
  }

  return undefined
}
