import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import {
  AccountNotificationsContent,
  type AccountNotificationsCopy,
} from "@/components/jnbk/account/account-notifications-content"
import { DashboardSessionRecovery } from "@/components/jnbk/dashboard/dashboard-session-recovery"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { loadNotificationPreferencesData } from "@/lib/account/page-data"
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
  return getDashboardRouteMetadata(params, "notifications")
}

export default async function DashboardNotificationsPage({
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

  const preferences = await loadNotificationPreferencesData(access.principal)
  const notificationCopy: AccountNotificationsCopy = {
    accountNotificationsTitle: dictionary.accountNotificationsTitle,
    accountNotificationsDescription:
      dictionary.accountNotificationsDescription,
    accountNotificationsInApp: dictionary.accountNotificationsInApp,
    accountNotificationsTransactionalEmail:
      dictionary.accountNotificationsTransactionalEmail,
    accountNotificationsSecurityAlerts:
      dictionary.accountNotificationsSecurityAlerts,
    accountNotificationsShopOrders: dictionary.accountNotificationsShopOrders,
    accountNotificationsShopPayments:
      dictionary.accountNotificationsShopPayments,
    accountNotificationsShopShipping:
      dictionary.accountNotificationsShopShipping,
    accountNotificationsShopRefunds:
      dictionary.accountNotificationsShopRefunds,
    accountNotificationsShopSettlement:
      dictionary.accountNotificationsShopSettlement,
    accountNotificationsServicesInquiry:
      dictionary.accountNotificationsServicesInquiry,
    accountNotificationsServicesMessages:
      dictionary.accountNotificationsServicesMessages,
    accountNotificationsMarketing: dictionary.accountNotificationsMarketing,
    accountNotificationsGeneralGroup:
      dictionary.accountNotificationsGeneralGroup,
    accountNotificationsShopGroup:
      dictionary.accountNotificationsShopGroup,
    accountNotificationsServicesGroup:
      dictionary.accountNotificationsServicesGroup,
    accountNotificationsOptionalGroup:
      dictionary.accountNotificationsOptionalGroup,
    accountNotificationsSecurityRequired:
      dictionary.accountNotificationsSecurityRequired,
    accountNotificationsSaving: dictionary.accountNotificationsSaving,
    accountNotificationsSaved: dictionary.accountNotificationsSaved,
    accountNotificationsSaveError:
      dictionary.accountNotificationsSaveError,
    accountNotificationsVersionConflict:
      dictionary.accountNotificationsVersionConflict,
  }

  return (
    <WorkspacePage
      title={dictionary.accountNotificationsTitle}
      description={dictionary.accountNotificationsDescription}
    >
      <AccountNotificationsContent
        dictionary={notificationCopy}
        preferences={preferences}
      />
    </WorkspacePage>
  )
}
