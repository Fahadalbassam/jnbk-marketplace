import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import {
  AccountProfilePreviewContent,
  type AccountProfilePreviewViewV1,
} from "@/components/jnbk/account/account-profile-preview-content"
import { JNBKEmptyState } from "@/components/jnbk/jnbk-empty-state"
import { loadAccountProfileData } from "@/lib/account/page-data"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { buildSignInUrl } from "@/lib/auth/sign-in-url"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

function selectPreviewView(
  profile: Awaited<ReturnType<typeof loadAccountProfileData>>
): AccountProfilePreviewViewV1 | null {
  if (!profile) return null
  return Object.freeze({
    displayName: profile.displayName,
    bio: profile.bio,
    avatarUrl: profile.avatarUrl,
  })
}

export async function generateMetadata({
  params,
}: Readonly<{
  params: Promise<{ locale: string }>
}>): Promise<Metadata> {
  const { locale } = await params
  if (!isLocale(locale)) return {}

  const dictionary = await getDictionary(locale)
  return {
    title: dictionary.profilePreviewMetadataTitle,
    description: dictionary.profilePreviewMetadataDescription,
    robots: { index: false, follow: false },
  }
}

export default async function PublicProfilePreviewPage({
  params,
}: Readonly<{
  params: Promise<{ locale: string }>
}>) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()

  const [dictionary, access] = await Promise.all([
    getDictionary(locale),
    getWorkspaceAccess(),
  ])

  if (access.status === "guest") {
    redirect(buildSignInUrl(locale, `/${locale}/profile/preview`))
  }

  if (access.status === "unavailable") {
    return (
      <main id="main-content" className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
        <JNBKEmptyState
          title={dictionary.authenticationUnavailableTitle}
          description={dictionary.authenticationUnavailableDescription}
        />
      </main>
    )
  }

  if (isFirstLoginRegistrationRequired(access.principal.onboardingState)) {
    redirect(`/${locale}/onboarding`)
  }

  const profile = selectPreviewView(
    await loadAccountProfileData(access.principal)
  )
  if (!profile) notFound()

  return (
    <AccountProfilePreviewContent
      locale={locale}
      dictionary={dictionary}
      profile={profile}
    />
  )
}
