import Link from "next/link"

import { ThemeAwareJNBKWordmark } from "@/components/jnbk/public-header/theme-aware-jnbk-wordmark"
import { SkipLink } from "@/components/jnbk/public-header/skip-link"
import { Button } from "@/components/ui/button"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

export function DashboardAuthUnavailable({
  locale,
  dictionary,
}: {
  locale: Locale
  dictionary: Dictionary
}) {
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
        <section className="w-full max-w-md space-y-4 rounded-xl border border-border bg-popover p-5 text-popover-foreground">
          <div className="space-y-1">
            <h1 className="font-heading text-base font-medium">
              {dictionary.authenticationUnavailableTitle}
            </h1>
            <p className="text-sm text-muted-foreground">
              {dictionary.authenticationUnavailableDescription}
            </p>
          </div>
          <Button
            nativeButton={false}
            render={<Link href={`/${locale}`} />}
            variant="outline"
            size="lg"
            className="min-h-11"
          >
            {dictionary.navHome}
          </Button>
        </section>
      </main>
    </div>
  )
}
