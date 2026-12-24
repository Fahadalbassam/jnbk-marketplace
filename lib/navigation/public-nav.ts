import { PUBLIC_NAV_REGISTRY } from "@/lib/navigation/public-nav-registry"
import type { NavDescriptor, NavRouteDescriptor } from "@/lib/navigation/types"
import { isNavGroup } from "@/lib/navigation/types"
import type { Locale } from "@/lib/i18n/locales"
import { isLocale } from "@/lib/i18n/locales"

export function resolveNavHref(template: string, locale: Locale): string {
  return template.replace("{locale}", locale)
}

function filterEnabledDescriptors(
  descriptors: readonly NavDescriptor[]
): NavDescriptor[] {
  const enabled: NavDescriptor[] = []

  for (const descriptor of descriptors) {
    if (!descriptor.enabled) {
      continue
    }

    if (isNavGroup(descriptor)) {
      const children = filterEnabledDescriptors(descriptor.children)

      if (children.length === 0) {
        continue
      }

      enabled.push({ ...descriptor, children })
      continue
    }

    enabled.push(descriptor)
  }

  return enabled
}

export function getEnabledPublicNavDescriptors(): NavDescriptor[] {
  return filterEnabledDescriptors(PUBLIC_NAV_REGISTRY)
}

export function getEnabledPublicNavRoutes(
  locale: Locale
): NavRouteDescriptor[] {
  return getEnabledPublicNavDescriptors()
    .flatMap((descriptor) => {
      if (isNavGroup(descriptor)) {
        return descriptor.children.filter(
          (child): child is NavRouteDescriptor =>
            child.kind === "route" && child.enabled
        )
      }

      return descriptor.kind === "route" ? [descriptor] : []
    })
    .map((route) => ({
      ...route,
      href: resolveNavHref(route.href, locale),
    }))
}

export function hasEnabledSearchRoute(): boolean {
  return PUBLIC_NAV_REGISTRY.some(
    (descriptor) =>
      descriptor.kind === "route" &&
      descriptor.enabled &&
      descriptor.id === "nav.search"
  )
}

export function switchLocalePath(
  pathname: string,
  targetLocale: Locale
): string | null {
  const segments = pathname.split("/").filter(Boolean)

  if (segments.length === 0) {
    return `/${targetLocale}`
  }

  if (!isLocale(segments[0])) {
    return null
  }

  segments[0] = targetLocale

  return `/${segments.join("/")}`
}
