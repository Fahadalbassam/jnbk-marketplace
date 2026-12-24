"use client"

import { usePathname } from "next/navigation"
import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { LocaleControl } from "@/components/jnbk/public-header/locale-control"
import { PublicMobileNavLinks } from "@/components/jnbk/public-header/public-nav-links"
import { ViewerAction } from "@/components/jnbk/public-header/viewer-action"
import { ThemeControl } from "@/components/jnbk/public-header/theme-control"
import type { Dictionary } from "@/lib/i18n/dictionary"
import { getDirection, type Locale } from "@/lib/i18n/locales"
import type { ResolvedTheme } from "@/lib/theme/resolve-theme"
import { DiscoveryCartButton } from "@/features/discovery-cart/cart-button"
import { MenuIcon } from "lucide-react"
import type { ViewerPresentation } from "@/features/viewer/types"

export function MobileHeaderSheet({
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
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const pathname = usePathname()
  const direction = getDirection(locale)
  const sheetSide = direction === "rtl" ? "left" : "right"

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)

        if (!nextOpen) {
          triggerRef.current?.focus()
        }
      }}
    >
      <SheetTrigger
        render={
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon"
            className="min-h-11 min-w-11 text-foreground lg:hidden"
            aria-label={dictionary.openMenu}
          />
        }
      >
        <MenuIcon aria-hidden="true" />
      </SheetTrigger>
      <SheetContent
        side={sheetSide}
        className="w-[min(100vw-1rem,20rem)] pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        <SheetHeader>
          <SheetTitle>{dictionary.navPrimaryLabel}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-6 px-6">
          <PublicMobileNavLinks
            locale={locale}
            dictionary={dictionary}
            pathname={pathname}
            onNavigate={() => setOpen(false)}
          />
          <div className="flex items-center gap-2">
            <DiscoveryCartButton locale={locale} dictionary={dictionary} />
            <LocaleControl locale={locale} dictionary={dictionary} />
            <ThemeControl
              dictionary={dictionary}
              resolvedTheme={resolvedTheme}
            />
          </div>
          <ViewerAction
            viewer={viewer}
            locale={locale}
            dictionary={dictionary}
            signInHref={signInHref}
          />
        </div>
      </SheetContent>
    </Sheet>
  )
}
