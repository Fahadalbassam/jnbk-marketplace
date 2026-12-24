import { DashboardSignInDialog } from "@/components/jnbk/dashboard/dashboard-sign-in-dialog"
import { ThemeAwareJNBKWordmark } from "@/components/jnbk/public-header/theme-aware-jnbk-wordmark"
import { SkipLink } from "@/components/jnbk/public-header/skip-link"
import { buildSignInUrl } from "@/lib/auth/sign-in-url"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

export function DashboardSignInGate({
  locale,
  dictionary,
}: {
  locale: Locale
  dictionary: Dictionary
}) {
  const signInHref = buildSignInUrl(locale, `/${locale}/dashboard`)
  const homeHref = `/${locale}`

  return (
    <div className="marketplace-page-canvas flex min-h-dvh flex-col">
      <SkipLink dictionary={dictionary} />
      <header className="flex h-12 shrink-0 items-center border-b border-border bg-background px-3">
        <ThemeAwareJNBKWordmark locale={locale} dictionary={dictionary} />
      </header>
      <main
        id="main-content"
        className="flex flex-1 items-center justify-center px-4 py-10"
      >
        <DashboardSignInDialog
          title={dictionary.accountSignInRequiredTitle}
          description={dictionary.accountSignInRequiredDescription}
          signInLabel={dictionary.signIn}
          backLabel={dictionary.dashboardBackToPublic}
          signInHref={signInHref}
          homeHref={homeHref}
        />
      </main>
    </div>
  )
}
