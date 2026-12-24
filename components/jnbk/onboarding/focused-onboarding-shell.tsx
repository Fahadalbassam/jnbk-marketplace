import { LocaleControl } from "@/components/jnbk/public-header/locale-control"
import { SkipLink } from "@/components/jnbk/public-header/skip-link"
import { ThemeAwareJNBKWordmark } from "@/components/jnbk/public-header/theme-aware-jnbk-wordmark"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

export type FocusedOnboardingShellCopy = Readonly<
  Pick<
    Dictionary,
    | "wordmarkAlt"
    | "localeSwitchToArabic"
    | "localeSwitchToEnglish"
    | "onboardingSignOut"
    | "skipToContent"
  >
>

export function FocusedOnboardingShell({
  locale,
  dictionary,
  children,
}: Readonly<{
  locale: Locale
  dictionary: FocusedOnboardingShellCopy
  children: React.ReactNode
}>) {
  const localeControlCopy = Object.freeze({
    localeSwitchToArabic: dictionary.localeSwitchToArabic,
    localeSwitchToEnglish: dictionary.localeSwitchToEnglish,
  })

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <SkipLink dictionary={dictionary} />
      <header className="shrink-0">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-4 sm:px-8 sm:py-5">
          <ThemeAwareJNBKWordmark
            locale={locale}
            dictionary={dictionary as Dictionary}
          />
          <div className="flex items-center gap-2 sm:gap-3">
            <LocaleControl locale={locale} dictionary={localeControlCopy} />
            <a
              href={`/auth/logout?returnTo=%2F${locale}`}
              data-auth-logout=""
              className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {dictionary.onboardingSignOut}
            </a>
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  )
}
