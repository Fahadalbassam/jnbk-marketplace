import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { AccountAddressesContent } from "@/components/jnbk/account/account-addresses-content"
import { DashboardSessionRecovery } from "@/components/jnbk/dashboard/dashboard-session-recovery"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { loadAccountAddressesData } from "@/lib/account/page-data"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { getDashboardRouteMetadata } from "@/lib/i18n/dashboard-route-metadata"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getDashboardRouteMetadata(params, "addresses")
}

export default async function DashboardAddressesPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  if (!isLocale(locale)) {
    notFound()
  }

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

  const [buyerAddresses, sellerAddresses] = await Promise.all([
    loadAccountAddressesData(access.principal, "buyer_destination"),
    loadAccountAddressesData(access.principal, "seller_origin"),
  ])

  return (
    <WorkspacePage
      title={dictionary.accountAddressesTitle}
      description={dictionary.accountAddressesDescription}
    >
      <AccountAddressesContent
        dictionary={dictionary}
        buyerAddresses={buyerAddresses}
        sellerAddresses={sellerAddresses}
      />
    </WorkspacePage>
  )
}
