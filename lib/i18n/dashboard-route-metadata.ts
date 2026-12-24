import "server-only"

import type { Metadata } from "next"

import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

export type DashboardRouteId =
  | "overview"
  | "profile"
  | "settings"
  | "security"
  | "addresses"
  | "notifications"
  | "messages"
  | "shopWorkspace"
  | "servicesWorkspace"
  | "servicesProviderGigs"

const ROUTE_SUFFIX: Record<DashboardRouteId, string> = {
  overview: "/dashboard",
  profile: "/dashboard/profile",
  settings: "/dashboard/settings",
  messages: "/dashboard/messages",
  security: "/dashboard/settings/security",
  addresses: "/dashboard/settings/addresses",
  notifications: "/dashboard/settings/notifications",
  shopWorkspace: "/dashboard/shop",
  servicesWorkspace: "/dashboard/services",
  servicesProviderGigs: "/dashboard/services/provider/gigs",
}

export async function getDashboardRouteMetadata(
  params: Promise<{ locale: string }>,
  route: DashboardRouteId
): Promise<Metadata> {
  const { locale } = await params

  if (!isLocale(locale)) {
    return {}
  }

  const dictionary = await getDictionary(locale)
  const titleMap: Record<DashboardRouteId, string> = {
    overview: dictionary.accountOverviewMetadataTitle,
    profile: dictionary.accountProfileMetadataTitle,
    settings: dictionary.dashboardSettingsMetadataTitle,
    messages: dictionary.inboxMetadataTitle,
    security: dictionary.accountSecurityMetadataTitle,
    addresses: dictionary.accountAddressesMetadataTitle,
    notifications: dictionary.accountNotificationsMetadataTitle,
    shopWorkspace: dictionary.dashboardShopWorkspaceTitle,
    servicesWorkspace: dictionary.dashboardServicesWorkspaceTitle,
    servicesProviderGigs: dictionary.servicesProviderGigsTitle,
  }
  const descriptionMap: Record<DashboardRouteId, string> = {
    overview: dictionary.accountOverviewMetadataDescription,
    profile: dictionary.accountProfileMetadataDescription,
    settings: dictionary.dashboardSettingsMetadataDescription,
    messages: dictionary.inboxMetadataDescription,
    security: dictionary.accountSecurityMetadataDescription,
    addresses: dictionary.accountAddressesMetadataDescription,
    notifications: dictionary.accountNotificationsMetadataDescription,
    shopWorkspace: dictionary.dashboardShopWorkspaceDescription,
    servicesWorkspace: dictionary.dashboardServicesWorkspaceDescription,
    servicesProviderGigs: dictionary.servicesProviderGigsDescription,
  }
  const suffix = ROUTE_SUFFIX[route]

  return {
    title: titleMap[route],
    description: descriptionMap[route],
    alternates: {
      canonical: `/${locale}${suffix}`,
      languages: {
        en: `/en${suffix}`,
        ar: `/ar${suffix}`,
      },
    },
    robots: {
      index: false,
      follow: false,
    },
  }
}
