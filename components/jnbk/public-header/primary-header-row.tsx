"use client"

import { usePathname } from "next/navigation"

import { LocaleControl } from "@/components/jnbk/public-header/locale-control"
import { PublicDesktopNav } from "@/components/jnbk/public-header/public-nav-links"
import { ViewerAction } from "@/components/jnbk/public-header/viewer-action"
import { ThemeAwareJNBKWordmark } from "@/components/jnbk/public-header/theme-aware-jnbk-wordmark"
import { ThemeControl } from "@/components/jnbk/public-header/theme-control"
import { MobileHeaderSheet } from "@/components/jnbk/public-header/mobile-header-sheet"
import { DiscoveryCartButton } from "@/features/discovery-cart/cart-button"
import { HEADER_BROWSE_SEARCH_SLOT_ID } from "@/components/jnbk/public-header/browse-search-portal"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import type { ResolvedTheme } from "@/lib/theme/resolve-theme"
import type { ViewerPresentation } from "@/features/viewer/types"

export function PrimaryHeaderRow({
  locale,
  dictionary,
  signInHref,
  resolvedTheme,
  viewer,
}: {
  locale: Locale
  dictionary: Dictionary
  signInHref: string
  resolvedTheme: ResolvedTheme
  viewer: ViewerPresentation
}) {
  const pathname = usePathname()
  const isBrowseRoute = /^\/(en|ar)\/(shop|services)(\/|$)/.test(pathname)

  return (
    <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:gap-6">
      <ThemeAwareJNBKWordmark locale={locale} dictionary={dictionary} />

      <nav
        aria-label={dictionary.navPrimaryLabel}
        className="hidden shrink-0 lg:block"
      >
        <PublicDesktopNav
          locale={locale}
          dictionary={dictionary}
          pathname={pathname}
        />
      </nav>

      <div
        id={HEADER_BROWSE_SEARCH_SLOT_ID}
        className={
          isBrowseRoute
            ? "min-w-0 flex-1 px-1 sm:px-2"
            : "hidden"
        }
        data-header-browse-search-slot=""
      />

      <div className="ms-auto flex shrink-0 items-center gap-1">
        <div className="hidden items-center gap-1 lg:flex">
          <DiscoveryCartButton locale={locale} dictionary={dictionary} />
          <LocaleControl locale={locale} dictionary={dictionary} />
          <ThemeControl dictionary={dictionary} resolvedTheme={resolvedTheme} />
          <ViewerAction
            viewer={viewer}
            locale={locale}
            dictionary={dictionary}
            signInHref={signInHref}
          />
        </div>
        <MobileHeaderSheet
          locale={locale}
          dictionary={dictionary}
          signInHref={signInHref}
          resolvedTheme={resolvedTheme}
          viewer={viewer}
        />
      </div>
    </div>
  )
}
