import type { DashboardNavigationLinkItem } from "@/lib/navigation/dashboard-nav"

export function isDashboardNavigationItemActive(
  pathname: string,
  item: DashboardNavigationLinkItem
): boolean {
  const normalizedPathname = pathname.split(/[?#]/, 1)[0]
  const normalizedHref = item.href.split(/[?#]/, 1)[0]

  return item.activeMatch === "descendants"
    ? normalizedPathname === normalizedHref ||
        normalizedPathname.startsWith(`${normalizedHref}/`)
    : normalizedPathname === normalizedHref
}
