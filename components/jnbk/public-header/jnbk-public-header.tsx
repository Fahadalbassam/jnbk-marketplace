import { PrimaryHeaderRow } from "@/components/jnbk/public-header/primary-header-row"
import { SkipLink } from "@/components/jnbk/public-header/skip-link"
import { buildSignInUrl } from "@/lib/auth/sign-in-url"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { getServerResolvedTheme } from "@/lib/theme/server"
import type { ViewerPresentation } from "@/features/viewer/types"

export async function JNBKPublicHeader({
  locale,
  dictionary,
  viewer,
}: {
  locale: Locale
  dictionary: Dictionary
  viewer: ViewerPresentation
}) {
  const signInHref = buildSignInUrl(locale)
  const resolvedTheme = await getServerResolvedTheme()

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background supports-[backdrop-filter]:bg-background/95 supports-[backdrop-filter]:backdrop-blur-sm">
      <SkipLink dictionary={dictionary} />
      <PrimaryHeaderRow
        locale={locale}
        dictionary={dictionary}
        signInHref={signInHref}
        resolvedTheme={resolvedTheme}
        viewer={viewer}
      />
    </header>
  )
}
