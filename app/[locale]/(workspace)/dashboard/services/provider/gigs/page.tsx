import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { DashboardSessionRecovery } from "@/components/jnbk/dashboard/dashboard-session-recovery"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { ServicesManagementContent } from "@/components/jnbk/services/services-management-content"
import { selectServicesManagementCopy } from "@/components/jnbk/services/services-management-copy"
import { selectServiceStateCopy } from "@/components/jnbk/services/service-state-copy"
import {
  isServiceOwnerListState,
  type ServiceOwnerListState,
} from "@/components/jnbk/services/services-api-client"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { getDashboardRouteMetadata } from "@/lib/i18n/dashboard-route-metadata"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"
import { listServiceAuthoringCategories } from "@/lib/services/gigs/authoring-catalog"
import { resolvePrivateServiceDraftPublishedReleaseRefs } from "@/lib/services/gigs/private-draft-runtime"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getDashboardRouteMetadata(params, "servicesProviderGigs")
}

function readListState(value: string | string[] | undefined): ServiceOwnerListState {
  const candidate = Array.isArray(value) ? value[0] : value
  return candidate !== undefined && isServiceOwnerListState(candidate)
    ? candidate
    : "DRAFT"
}

/**
 * Category labels for the table, resolved from the published taxonomy so the
 * list shows real names instead of canonical keys.
 */
function loadCategoryLabels(
  locale: "ar" | "en"
): Readonly<Record<string, string>> {
  const releaseRefs = resolvePrivateServiceDraftPublishedReleaseRefs()
  const labels: Record<string, string> = {}
  for (const category of listServiceAuthoringCategories(
    releaseRefs.taxonomy.id,
    locale
  )) {
    labels[category.key] = category.label
  }
  return Object.freeze(labels)
}

export default async function ServicesProviderGigsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams])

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

  return (
    <WorkspacePage
      title={dictionary.servicesProviderGigsTitle}
      description={dictionary.servicesProviderGigsDescription}
      hideHeader
    >
      <ServicesManagementContent
        locale={locale}
        copy={selectServicesManagementCopy(dictionary)}
        stateCopy={selectServiceStateCopy(dictionary)}
        activeState={readListState(query.state)}
        categoryLabels={loadCategoryLabels(locale)}
      />
    </WorkspacePage>
  )
}
