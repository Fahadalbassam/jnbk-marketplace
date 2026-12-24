"use client"

import { usePathname } from "next/navigation"

import { Button } from "@/components/ui/button"
import type { Dictionary } from "@/lib/i18n/dictionary"
import { writeLocaleCookie } from "@/lib/i18n/locale-cookie"
import type { Locale } from "@/lib/i18n/locales"
import { switchLocalePath } from "@/lib/navigation/public-nav"

function resolveLocaleNavigationPath(
  pathname: string,
  targetLocale: Locale
): string | null {
  const switchedPath = switchLocalePath(pathname, targetLocale)

  if (switchedPath) {
    return switchedPath
  }

  return `/${targetLocale}`
}

export function LocaleControl({
  locale,
  dictionary,
}: {
  locale: Locale
  dictionary: Pick<
    Dictionary,
    "localeSwitchToArabic" | "localeSwitchToEnglish"
  >
}) {
  const pathname = usePathname()
  const targetLocale: Locale = locale === "en" ? "ar" : "en"
  const visibleLabel = locale === "en" ? "ع" : "EN"
  const ariaLabel =
    locale === "en"
      ? dictionary.localeSwitchToArabic
      : dictionary.localeSwitchToEnglish

  function handleClick() {
    const nextPath = resolveLocaleNavigationPath(pathname, targetLocale)

    if (!nextPath) {
      return
    }

    writeLocaleCookie(targetLocale)
    window.location.assign(nextPath)
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      type="button"
      className="min-h-11 min-w-11 shrink-0 text-sm font-medium text-foreground"
      aria-label={ariaLabel}
      onClick={handleClick}
    >
      <span className="leading-none">{visibleLabel}</span>
    </Button>
  )
}
