import "server-only"

import type {
  WorkspaceSummaryAvailabilityV1,
  WorkspaceSummaryV1,
} from "@/lib/account/marketplace-workspace-summary"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { getProviderDashboardState } from "@/lib/providers/dashboard-presentation"

export type DashboardNavigationIcon =
  | "dashboard"
  | "profile"
  | "settings"
  | "security"
  | "addresses"
  | "notifications"
  | "messages"
  | "shop"
  | "services"

export type DashboardNavigationLinkId =
  | "dashboard"
  | "shopBrowse"
  | "servicesBrowse"
  | "servicesProviderOnboarding"
  | "servicesProviderGigs"
  | "profile"
  | "settings"
  | "security"
  | "addresses"
  | "notifications"
  | "messages"

export type DashboardNavigationStatusId = "shopSeller" | "servicesProvider"

export type DashboardNavigationLinkItem = Readonly<{
  kind: "link"
  id: DashboardNavigationLinkId
  label: string
  icon: DashboardNavigationIcon
  href: string
  activeMatch?: "exact" | "descendants"
}>

export type DashboardNavigationStatusItem = Readonly<{
  kind: "status"
  id: DashboardNavigationStatusId
  label: string
  icon: DashboardNavigationIcon
  availability: WorkspaceSummaryAvailabilityV1
  workspaceAvailability: WorkspaceSummaryAvailabilityV1
  availabilityLabel: string
}>

export type DashboardNavigationItem =
  DashboardNavigationLinkItem | DashboardNavigationStatusItem

export type DashboardNavigationSection = Readonly<{
  id:
    | "shopBuying"
    | "shopSelling"
    | "servicesHiring"
    | "servicesProviding"
    | "settingsGeneral"
  label: string
  items: readonly DashboardNavigationItem[]
}>

export type DashboardNavigationFlatGroup = Readonly<{
  kind: "flat"
  id: "overview" | "account"
  label: string | null
  items: readonly DashboardNavigationItem[]
}>

export type DashboardNavigationCollapsibleGroup = Readonly<{
  kind: "collapsible"
  id: "shop" | "services" | "settings"
  label: string
  icon: "shop" | "services" | "settings"
  sections: readonly DashboardNavigationSection[]
}>

export type DashboardNavigationGroup =
  DashboardNavigationFlatGroup | DashboardNavigationCollapsibleGroup

/**
 * This server-only allowlist is the capability boundary for rendered
 * navigation. The client receives safe current-route links plus finite
 * availability classifications, never principal data, grant evidence, or
 * disabled hrefs.
 */
export function buildDashboardNavigation(
  locale: Locale,
  dictionary: Dictionary,
  summary: WorkspaceSummaryV1
): readonly DashboardNavigationGroup[] {
  const base = `/${locale}/dashboard`
  const providerState = getProviderDashboardState(summary)

  const providerItem: DashboardNavigationLinkItem | null =
    providerState === "NOT_STARTED"
      ? Object.freeze({
          kind: "link",
          id: "servicesProviderOnboarding",
          href: `${base}/services/provider/onboarding`,
          label: dictionary.dashboardProviderSetupEntryTitle,
          icon: "services",
        })
      : providerState === "IN_PROGRESS"
        ? Object.freeze({
            kind: "link",
            id: "servicesProviderOnboarding",
            href: `${base}/services/provider/onboarding`,
            label: dictionary.profileCenterProviderResume,
            icon: "services",
          })
        : providerState === "ACTIVE"
          ? Object.freeze({
              kind: "link",
              id: "servicesProviderGigs",
              href: `${base}/services/provider/gigs`,
              label: dictionary.servicesProviderGigsTitle,
              icon: "services",
              activeMatch: "descendants",
            })
          : null

  const servicesSections: DashboardNavigationSection[] = [
    Object.freeze({
      id: "servicesHiring",
      label: dictionary.dashboardServicesHiring,
      items: Object.freeze([
        Object.freeze({
          kind: "link",
          id: "servicesBrowse",
          href: `/${locale}/services`,
          label: dictionary.dashboardBrowseServices,
          icon: "services",
        }),
      ]),
    }),
  ]

  if (providerItem) {
    servicesSections.push(
      Object.freeze({
        id: "servicesProviding",
        label: dictionary.dashboardServicesProviding,
        items: Object.freeze([providerItem]),
      })
    )
  }

  return Object.freeze([
    Object.freeze({
      kind: "flat",
      id: "overview",
      label: null,
      items: Object.freeze([
        Object.freeze({
          kind: "link",
          id: "dashboard",
          href: base,
          label: dictionary.navDashboard,
          icon: "dashboard",
        }),
        Object.freeze({
          kind: "link",
          id: "messages",
          href: `${base}/messages`,
          label: dictionary.dashboardInboxTitle,
          icon: "messages",
        }),
      ]),
    }),
    Object.freeze({
      kind: "collapsible",
      id: "shop",
      label: dictionary.navShop,
      icon: "shop",
      sections: Object.freeze([
        Object.freeze({
          id: "shopBuying",
          label: dictionary.dashboardShopBuying,
          items: Object.freeze([
            Object.freeze({
              kind: "link",
              id: "shopBrowse",
              href: `/${locale}/shop`,
              label: dictionary.dashboardBrowseProducts,
              icon: "shop",
            }),
          ]),
        }),
      ]),
    }),
    Object.freeze({
      kind: "collapsible",
      id: "services",
      label: dictionary.navServices,
      icon: "services",
      sections: Object.freeze(servicesSections),
    }),
    Object.freeze({
      kind: "flat",
      id: "account",
      label: dictionary.dashboardNavAccount,
      items: Object.freeze([
        Object.freeze({
          kind: "link",
          id: "profile",
          href: `${base}/profile`,
          label: dictionary.navAccountProfile,
          icon: "profile",
        }),
      ]),
    }),
    Object.freeze({
      kind: "collapsible",
      id: "settings",
      label: dictionary.dashboardSettingsTitle,
      icon: "settings",
      sections: Object.freeze([
        Object.freeze({
          id: "settingsGeneral",
          label: "",
          items: Object.freeze([
            Object.freeze({
              kind: "link",
              id: "settings",
              href: `${base}/settings`,
              label: dictionary.dashboardSettingsOverview,
              icon: "settings",
            }),
            Object.freeze({
              kind: "link",
              id: "security",
              href: `${base}/settings/security`,
              label: dictionary.navAccountSecurity,
              icon: "security",
            }),
            Object.freeze({
              kind: "link",
              id: "addresses",
              href: `${base}/settings/addresses`,
              label: dictionary.navAccountAddresses,
              icon: "addresses",
            }),
            Object.freeze({
              kind: "link",
              id: "notifications",
              href: `${base}/settings/notifications`,
              label: dictionary.navAccountNotifications,
              icon: "notifications",
            }),
          ]),
        }),
      ]),
    }),
  ])
}
