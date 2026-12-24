import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { DashboardSessionRecovery } from "@/components/jnbk/dashboard/dashboard-session-recovery"
import { getMarketplaceWorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { getDashboardRouteMetadata } from "@/lib/i18n/dashboard-route-metadata"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"
import { getProviderDashboardState } from "@/lib/providers/dashboard-presentation"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getDashboardRouteMetadata(params, "servicesWorkspace")
}

export default async function DashboardServicesWorkspacePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()

  const [dictionary, access] = await Promise.all([
    getDictionary(locale),
    getWorkspaceAccess(),
  ])

  if (access.status !== "authenticated") {
    return (
      <DashboardSessionRecovery
        destination={`/${locale}/dashboard`}
        label={dictionary.dashboardSessionRecovery}
      />
    )
  }

  if (isFirstLoginRegistrationRequired(access.principal.onboardingState)) {
    redirect(`/${locale}/onboarding`)
  }

  const summary = await getMarketplaceWorkspaceSummaryV1(locale)
  const providerState = getProviderDashboardState(summary)

  if (providerState === "ACTIVE") {
    redirect(`/${locale}/dashboard/services/provider/gigs`)
  }

  if (providerState === "NOT_STARTED" || providerState === "IN_PROGRESS") {
    redirect(`/${locale}/dashboard/services/provider/onboarding`)
  }

  redirect(`/${locale}/services`)
}
