import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import {
  AccountProfileContent,
  type AccountProfileCopy,
  type AccountProfileViewV1,
} from "@/components/jnbk/account/account-profile-content"
import { DashboardSessionRecovery } from "@/components/jnbk/dashboard/dashboard-session-recovery"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { getMarketplaceWorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"
import { loadAccountProfileData } from "@/lib/account/page-data"
import { loadActiveProviderProfilePageData } from "@/lib/providers/profile/page-data"
import { createProviderActiveProfileEditorCopy } from "@/lib/providers/profile/presentation"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { getDashboardRouteMetadata } from "@/lib/i18n/dashboard-route-metadata"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import type { Dictionary } from "@/lib/i18n/dictionary"
import { isLocale } from "@/lib/i18n/locales"

const PROFILE_COPY_KEYS = Object.freeze([
  "accountProfileTitle",
  "accountProfileDescription",
  "accountProfileAvatar",
  "accountProfileDisplayName",
  "accountProfileBio",
  "accountProfileLocale",
  "accountProfileEmptyBio",
  "accountProfileSave",
  "accountProfileSaving",
  "accountProfileSaved",
  "accountProfileSaveError",
  "accountProfileVersionConflict",
  "dashboardSetupCompleteCount",
  "dashboardUnavailable",
  "dashboardStateActive",
  "dashboardStateCandidate",
  "dashboardStateComingLater",
  "dashboardStateNotSetUp",
  "dashboardStatePolicyUnavailable",
  "dashboardStateRestricted",
  "dashboardWorkspaceUnavailableDescription",
  "navAccountAddresses",
  "navAccountSecurity",
  "navSettings",
  "profileCenterAboutDescription",
  "profileCenterAboutTitle",
  "profileCenterComplete",
  "profileCenterIncomplete",
  "profileCenterProviderDisabledDescription",
  "profileCenterProviderEnabledDescription",
  "profileCenterProviderComingSoon",
  "profileCenterProviderSetup",
  "profileCenterProviderResume",
  "profileCenterProviderTitle",
  "profileCenterProviderEditorUnavailableTitle",
  "profileCenterProviderEditorUnavailableDescription",
  "retry",
  "profileCenterQuickLinksTitle",
  "profileCenterSellerDisabledDescription",
  "profileCenterSellerEnabledDescription",
  "profileCenterSetupDescription",
  "profileCenterSetupTitle",
  "profileCenterPreviewProfile",
  "profilePreviewDescription",
  "profileCenterProfileDetailsTitle",
  "profileCenterProfileVisibility",
  "profileCenterMarketplaceProfilesTitle",
  "profileCenterProvidingServices",
  "profileCenterSellingProducts",
  "dashboardProfileReadiness",
  "dashboardProfileNeedsAttentionDescription",
  "dashboardCredentialReadiness",
  "dashboardBuyerAddressReadiness",
  "dashboardAddressMissingDescription",
  "dashboardNotificationReadiness",
  "dashboardNotificationsMissingDescription",
  "dashboardOpenProfile",
  "dashboardOpenSecurity",
  "dashboardOpenAddresses",
  "dashboardOpenNotifications",
  "dashboardNoNeedsAttention",
  "credentialMethodPassword",
  "credentialMethodGoogle",
  "credentialMethodApple",
  "credentialMethodMicrosoft",
  "credentialMethodPasskey",
  "credentialMethodFederated",
  "credentialMethodUnknown",
] as const satisfies readonly (keyof AccountProfileCopy)[])

function selectProfileCopy(dictionary: Dictionary): AccountProfileCopy {
  return Object.freeze(
    Object.fromEntries(PROFILE_COPY_KEYS.map((key) => [key, dictionary[key]]))
  ) as AccountProfileCopy
}

function selectProfileView(
  profile: Awaited<ReturnType<typeof loadAccountProfileData>>
): AccountProfileViewV1 | null {
  if (!profile) return null
  return Object.freeze({
    displayName: profile.displayName,
    bio: profile.bio,
    avatarUrl: profile.avatarUrl,
    locale: profile.locale,
    version: profile.version,
  })
}

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getDashboardRouteMetadata(params, "profile")
}

export default async function DashboardProfilePage({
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

  const [profileData, summary] = await Promise.all([
    loadAccountProfileData(access.principal),
    getMarketplaceWorkspaceSummaryV1(locale),
  ])
  const activeProviderProfile = await loadActiveProviderProfilePageData(
    access.principal,
    locale
  )
  const profile = selectProfileView(profileData)
  const profileCopy = selectProfileCopy(dictionary)
  const providerEditorCopy = createProviderActiveProfileEditorCopy(dictionary)

  return (
    <WorkspacePage
      title={dictionary.accountProfileTitle}
      description={dictionary.accountProfileDescription}
      hideHeader
    >
      <AccountProfileContent
        locale={locale}
        dictionary={profileCopy}
        profile={profile}
        activeProviderEditor={activeProviderProfile?.editor ?? null}
        activeProviderBootstrap={activeProviderProfile?.bootstrap ?? null}
        providerEditorCopy={providerEditorCopy}
        workspace={{
          profileCompletionState: summary.profile.completionState,
          setupProgress: summary.setupProgress,
          sellerAuthority: summary.shopSeller.authority,
          providerAuthority: summary.servicesProvider.authority,
          needsAttention: summary.needsAttention.map((task) => task.id),
          credentialMethod: summary.credential.method,
        }}
      />
    </WorkspacePage>
  )
}
