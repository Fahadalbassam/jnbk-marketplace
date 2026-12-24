import Link from "next/link"

import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  navigationMenuTriggerStyle,
} from "@/components/ui/navigation-menu"
import type { Dictionary } from "@/lib/i18n/dictionary"
import { getNavLabel } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { getEnabledPublicNavRoutes } from "@/lib/navigation/public-nav"
import type { NavRouteDescriptor } from "@/lib/navigation/types"
import { cn } from "@/lib/utils"

function isCurrentRoute(
  pathname: string,
  locale: Locale,
  href: string
): boolean {
  return (
    pathname === href ||
    (href !== `/${locale}` && pathname.startsWith(`${href}/`))
  )
}

function mapEnabledRoutes(locale: Locale) {
  return getEnabledPublicNavRoutes(locale)
}

/**
 * Desktop website navigation — official shadcn NavigationMenu composition only.
 */
export function PublicDesktopNav({
  locale,
  dictionary,
  pathname,
}: {
  locale: Locale
  dictionary: Dictionary
  pathname: string
}) {
  const routes = mapEnabledRoutes(locale)

  return (
    <NavigationMenu className="max-w-none justify-start">
      <NavigationMenuList>
        {routes.map((route) => (
          <PublicNavMenuItem
            key={route.id}
            route={route}
            dictionary={dictionary}
            pathname={pathname}
            locale={locale}
          />
        ))}
      </NavigationMenuList>
    </NavigationMenu>
  )
}

/**
 * Mobile sheet navigation — same official NavigationMenu hierarchy; vertical list layout only.
 */
export function PublicMobileNavLinks({
  locale,
  dictionary,
  pathname,
  onNavigate,
}: {
  locale: Locale
  dictionary: Dictionary
  pathname: string
  onNavigate?: () => void
}) {
  const routes = mapEnabledRoutes(locale)

  return (
    <NavigationMenu className="max-w-none justify-start">
      <NavigationMenuList className="flex-col items-stretch gap-1">
        {routes.map((route) => (
          <NavigationMenuItem key={route.id} className="w-full">
            <PublicNavMenuLink
              route={route}
              dictionary={dictionary}
              pathname={pathname}
              locale={locale}
              onNavigate={onNavigate}
              linkClassName="min-h-11 w-full justify-start"
            />
          </NavigationMenuItem>
        ))}
      </NavigationMenuList>
    </NavigationMenu>
  )
}

function PublicNavMenuItem({
  route,
  dictionary,
  pathname,
  locale,
  onNavigate,
}: {
  route: NavRouteDescriptor
  dictionary: Dictionary
  pathname: string
  locale: Locale
  onNavigate?: () => void
}) {
  return (
    <NavigationMenuItem>
      <PublicNavMenuLink
        route={route}
        dictionary={dictionary}
        pathname={pathname}
        locale={locale}
        onNavigate={onNavigate}
      />
    </NavigationMenuItem>
  )
}

function PublicNavMenuLink({
  route,
  dictionary,
  pathname,
  locale,
  onNavigate,
  linkClassName,
}: {
  route: NavRouteDescriptor
  dictionary: Dictionary
  pathname: string
  locale: Locale
  onNavigate?: () => void
  linkClassName?: string
}) {
  const href = route.href
  const isCurrent = isCurrentRoute(pathname, locale, href)

  return (
    <NavigationMenuLink
      data-active={isCurrent ? "true" : undefined}
      render={
        <Link
          href={href}
          onClick={onNavigate}
          aria-current={isCurrent ? "page" : undefined}
          className={cn(linkClassName)}
        />
      }
      className={cn(
        navigationMenuTriggerStyle(),
        "text-foreground hover:text-foreground",
        isCurrent && "bg-muted/60 text-foreground"
      )}
    >
      {getNavLabel(dictionary, route.labelKey)}
    </NavigationMenuLink>
  )
}
