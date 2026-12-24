import { notFound, redirect } from "next/navigation"

import { DashboardSessionRecovery } from "@/components/jnbk/dashboard/dashboard-session-recovery"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { ServiceEditorShell } from "@/components/jnbk/services/service-editor-shell"
import { selectServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
import { selectServiceLifecycleCopy } from "@/components/jnbk/services/service-lifecycle-copy"
import { selectServiceStateCopy } from "@/components/jnbk/services/service-state-copy"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"
import { listServiceAuthoringCategories } from "@/lib/services/gigs/authoring-catalog"
import type { ServiceAuthoringCatalog } from "@/lib/services/gigs/authoring-catalog-types"
import { resolvePrivateServiceDraftPublishedReleaseRefs } from "@/lib/services/gigs/private-draft-runtime"

/**
 * Resolves the selectable category index once on the server.
 *
 * The index is the same for every draft on a given published taxonomy, so it
 * ships with the page instead of costing a round trip. The category-specific
 * option set is fetched per draft from the owner-scoped catalog route, which
 * reads the exact releases that draft is pinned to.
 */
function loadCategoryIndex(locale: "ar" | "en"): ServiceAuthoringCatalog {
  const releaseRefs = resolvePrivateServiceDraftPublishedReleaseRefs()
  return Object.freeze({
    locale,
    categories: listServiceAuthoringCategories(releaseRefs.taxonomy.id, locale),
    category: null,
  })
}

export default async function ServiceEditorPage({
  params,
}: {
  params: Promise<{ locale: string; serviceId: string }>
}) {
  const { locale, serviceId } = await params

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
        destination={`/${locale}/dashboard/services/provider/gigs`}
        label={dictionary.dashboardSessionRecovery}
      />
    )
  }

  if (isFirstLoginRegistrationRequired(access.principal.onboardingState)) {
    redirect(`/${locale}/onboarding`)
  }

  return (
    <WorkspacePage
      title={dictionary.servicesEditorTitle}
      description=""
      hideHeader
    >
      <ServiceEditorShell
        serviceId={serviceId}
        locale={locale}
        copy={selectServiceEditorCopy(dictionary)}
        lifecycleCopy={selectServiceLifecycleCopy(dictionary)}
        stateCopy={selectServiceStateCopy(dictionary)}
        initialCatalog={loadCategoryIndex(locale)}
      />
    </WorkspacePage>
  )
}
