"use client"

import * as React from "react"

import type { Direction, Locale } from "@/lib/i18n/locales"
import { defaultLocale, getDirection } from "@/lib/i18n/locales"

type LocaleContextValue = {
  locale: Locale
  direction: Direction
  setLocale: (locale: Locale) => void
}

const LocaleContext = React.createContext<LocaleContextValue | null>(null)

export function LocaleProvider({
  children,
  initialLocale = defaultLocale,
}: {
  children: React.ReactNode
  initialLocale?: Locale
}) {
  const [locale, setLocale] = React.useState<Locale>(initialLocale)
  const direction = getDirection(locale)

  React.useEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = direction
  }, [direction, locale])

  const value = React.useMemo(
    () => ({ locale, direction, setLocale }),
    [direction, locale]
  )

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  )
}

export function useLocale() {
  const context = React.useContext(LocaleContext)

  if (!context) {
    throw new Error("useLocale must be used within LocaleProvider")
  }

  return context
}
