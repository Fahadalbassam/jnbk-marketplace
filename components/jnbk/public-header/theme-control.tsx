"use client"

import * as React from "react"
import { useTheme } from "next-themes"

import { Button } from "@/components/ui/button"
import type { Dictionary } from "@/lib/i18n/dictionary"
import { THEME_DEFAULT, type PublicThemeOption } from "@/lib/theme/constants"
import type { ResolvedTheme } from "@/lib/theme/resolve-theme"
import { MoonIcon, SunIcon } from "lucide-react"

function normalizePublicTheme(value: string | undefined): PublicThemeOption {
  if (value === "light") {
    return "light"
  }

  return THEME_DEFAULT
}

export function ThemeControl({
  dictionary,
  resolvedTheme,
}: {
  dictionary: Pick<
    Dictionary,
    "themeSwitchToDark" | "themeSwitchToLight"
  >
  resolvedTheme: ResolvedTheme
}) {
  const { theme, setTheme } = useTheme()
  const hydratedTheme = React.useSyncExternalStore(
    () => () => {},
    () => theme,
    () => undefined
  )

  React.useEffect(() => {
    if (theme === "system") {
      setTheme("dark")
    }
  }, [theme, setTheme])

  const activeTheme = normalizePublicTheme(
    hydratedTheme ?? resolvedTheme ?? THEME_DEFAULT
  )
  const switchingToLight = activeTheme === "dark"
  const ActionIcon = switchingToLight ? SunIcon : MoonIcon
  const ariaLabel = switchingToLight
    ? dictionary.themeSwitchToLight
    : dictionary.themeSwitchToDark

  return (
    <Button
      variant="ghost"
      size="icon"
      type="button"
      className="min-h-11 min-w-11 shrink-0 text-foreground"
      aria-label={ariaLabel}
      onClick={() => setTheme(switchingToLight ? "light" : "dark")}
    >
      <span suppressHydrationWarning>
        <ActionIcon aria-hidden="true" />
      </span>
    </Button>
  )
}
