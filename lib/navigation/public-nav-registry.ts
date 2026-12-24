import type { NavDescriptor } from "@/lib/navigation/types"

/** Full registry including disabled entries for future routes. */
export const PUBLIC_NAV_REGISTRY: readonly NavDescriptor[] = [
  {
    kind: "route",
    id: "nav.home",
    labelKey: "nav.home",
    href: "/{locale}",
    enabled: true,
  },
  {
    kind: "route",
    id: "nav.shop",
    labelKey: "nav.shop",
    href: "/{locale}/shop",
    enabled: true,
  },
  {
    kind: "route",
    id: "nav.services",
    labelKey: "nav.services",
    href: "/{locale}/services",
    enabled: true,
  },
  {
    kind: "route",
    id: "nav.about",
    labelKey: "nav.about",
    href: "/{locale}/about",
    enabled: true,
  },
  {
    kind: "group",
    id: "nav.categories",
    labelKey: "nav.categories",
    enabled: false,
    children: [
      {
        kind: "route",
        id: "nav.categories.shop",
        labelKey: "nav.categories.shop",
        href: "/{locale}/shop/categories",
        enabled: false,
      },
      {
        kind: "route",
        id: "nav.categories.services",
        labelKey: "nav.categories.services",
        href: "/{locale}/services/skills",
        enabled: false,
      },
    ],
  },
  {
    kind: "group",
    id: "nav.trust",
    labelKey: "nav.trust",
    enabled: false,
    children: [
      {
        kind: "route",
        id: "nav.trust.shop",
        labelKey: "nav.trust.shop",
        href: "/{locale}/shop/trust-safety",
        enabled: false,
      },
      {
        kind: "route",
        id: "nav.trust.services",
        labelKey: "nav.trust.services",
        href: "/{locale}/services/trust-safety",
        enabled: false,
      },
    ],
  },
  {
    kind: "route",
    id: "nav.providers",
    labelKey: "nav.providers",
    href: "/{locale}/providers",
    enabled: false,
  },
  {
    kind: "route",
    id: "nav.saved",
    labelKey: "nav.saved",
    href: "/{locale}/dashboard/shop/watchlist",
    enabled: false,
  },
  {
    kind: "route",
    id: "nav.messages",
    labelKey: "nav.messages",
    href: "/{locale}/dashboard/messages",
    enabled: false,
  },
] as const
