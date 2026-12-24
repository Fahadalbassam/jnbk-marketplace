import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { AccountSecurityContent } from "@/components/jnbk/account/account-security-content"
import { DashboardSessionRecovery } from "@/components/jnbk/dashboard/dashboard-session-recovery"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { loadCredentialMethodData } from "@/lib/account/page-data"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { loadConfig } from "@/lib/config"
import { getDashboardRouteMetadata } from "@/lib/i18n/dashboard-route-metadata"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getDashboardRouteMetadata(params, "security")
}

export default async function DashboardSecurityPage({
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

  const config = loadConfig()
  const credentialMethod = await loadCredentialMethodData(access.principal)

  return (
    <WorkspacePage
      title={dictionary.accountSecurityTitle}
      description={dictionary.accountSecurityDescription}
    >
      <AccountSecurityContent
        locale={locale}
        dictionary={dictionary}
        credentialMethod={credentialMethod}
        auth0Config={config.auth0.enabled ? config.auth0 : null}
      />
    </WorkspacePage>
  )
}
