import { notFound, redirect } from "next/navigation"

import { DashboardSignInGate } from "@/components/jnbk/dashboard/dashboard-sign-in-gate"
import { DashboardAuthUnavailable } from "@/components/jnbk/dashboard/dashboard-auth-unavailable"
import {
  DashboardWorkspaceShell,
  type DashboardShellCopy,
} from "@/components/jnbk/dashboard/dashboard-workspace-shell"
import { getMarketplaceWorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"
import { buildDashboardNavigation } from "@/lib/navigation/dashboard-nav"
import { getServerResolvedTheme } from "@/lib/theme/server"

export default async function DashboardLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode
  params: Promise<{ locale: string }>
}>) {
  const { locale } = await params

  if (!isLocale(locale)) {
    notFound()
  }

  const [dictionary, access, resolvedTheme] = await Promise.all([
    getDictionary(locale),
    getWorkspaceAccess(),
    getServerResolvedTheme(),
  ])

  if (access.status === "guest") {
    return <DashboardSignInGate locale={locale} dictionary={dictionary} />
  }

  if (access.status === "unavailable") {
    return <DashboardAuthUnavailable locale={locale} dictionary={dictionary} />
  }

  if (isFirstLoginRegistrationRequired(access.principal.onboardingState)) {
    redirect(`/${locale}/onboarding`)
  }

  const workspaceSummary = await getMarketplaceWorkspaceSummaryV1(locale)
  const navigation = buildDashboardNavigation(
    locale,
    dictionary,
    workspaceSummary
  )
  const shellCopy: DashboardShellCopy = {
    skipToContent: dictionary.skipToContent,
    navDashboard: dictionary.navDashboard,
    dashboardNavLabel: dictionary.dashboardNavLabel,
    dashboardBackToPublic: dictionary.dashboardBackToPublic,
    dashboardPinNavigation: dictionary.dashboardPinNavigation,
    dashboardUnpinNavigation: dictionary.dashboardUnpinNavigation,
    dashboardOpenNavigation: dictionary.dashboardOpenNavigation,
    dashboardCloseNavigation: dictionary.dashboardCloseNavigation,
    dashboardOpenCommandMenu: dictionary.dashboardOpenCommandMenu,
    dashboardCommandMenuTitle: dictionary.dashboardCommandMenuTitle,
    dashboardCommandMenuDescription: dictionary.dashboardCommandMenuDescription,
    dashboardCommandSearch: dictionary.dashboardCommandSearch,
    dashboardCommandEmpty: dictionary.dashboardCommandEmpty,
    dashboardAccountMenu: dictionary.dashboardAccountMenu,
    dashboardSignedIn: dictionary.dashboardSignedIn,
    dashboardSignOut: dictionary.dashboardSignOut,
    localeSwitchToArabic: dictionary.localeSwitchToArabic,
    localeSwitchToEnglish: dictionary.localeSwitchToEnglish,
    themeSwitchToDark: dictionary.themeSwitchToDark,
    themeSwitchToLight: dictionary.themeSwitchToLight,
  }

  return (
    <DashboardWorkspaceShell
      locale={locale}
      dictionary={shellCopy}
      navigation={navigation}
      resolvedTheme={resolvedTheme}
    >
      {children}
    </DashboardWorkspaceShell>
  )
}
