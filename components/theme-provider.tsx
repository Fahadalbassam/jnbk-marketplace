"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes"

import {
  THEME_DEFAULT,
  THEME_STORAGE_KEY,
  type ThemeOption,
} from "@/lib/theme/constants"
import { isThemeOption } from "@/lib/theme/resolve-theme"

const THEME_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365

function writeThemeCookie(theme: ThemeOption) {
  const secure = window.location.protocol === "https:" ? "; Secure" : ""

  document.cookie = `${THEME_STORAGE_KEY}=${encodeURIComponent(theme)}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`
}

function ThemeCookieSync() {
  const { theme, resolvedTheme } = useTheme()

  React.useEffect(() => {
    if (!theme || !isThemeOption(theme)) {
      return
    }

    writeThemeCookie(theme)
  }, [theme])

  React.useEffect(() => {
    if (!resolvedTheme) {
      return
    }

    document.documentElement.style.colorScheme = resolvedTheme
  }, [resolvedTheme])

  return null
}

function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme={THEME_DEFAULT}
      enableSystem
      storageKey={THEME_STORAGE_KEY}
      disableTransitionOnChange
      forcedTheme={undefined}
      {...props}
    >
      <ThemeCookieSync />
      {children}
    </NextThemesProvider>
  )
}

export { ThemeProvider }
