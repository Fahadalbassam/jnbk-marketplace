import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import {
  FirstLoginRegistration,
  type FirstLoginRegistrationInitialData,
} from "@/components/jnbk/onboarding/first-login-registration"
import { loadCurrentOwnerOnboardingPageData } from "@/lib/account/onboarding/current-owner"
import { createOnboardingRegistrationCopy } from "@/lib/account/onboarding/presentation"
import { resolveSafeAuthProductContinuation } from "@/lib/auth/auth-callback-destination"
import { isFirstLoginRegistrationRequired } from "@/lib/auth/first-login-registration-policy"
import { buildSignInUrl } from "@/lib/auth/sign-in-url"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale, type Locale } from "@/lib/i18n/locales"
import { toProfileDisplayNameInputValue } from "@/lib/profile/display-name"

type OnboardingSearchParams = Readonly<{
  returnTo?: string | string[]
}>

function OnboardingUnavailable({
  locale,
  dictionary,
}: Readonly<{
  locale: Locale
  dictionary: Awaited<ReturnType<typeof getDictionary>>
}>) {
  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-[38rem] flex-1 items-center px-5 py-12 sm:px-6 sm:py-16"
    >
      <div className="w-full text-center">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {dictionary.authenticationUnavailableTitle}
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-muted-foreground">
          {dictionary.authenticationUnavailableDescription}
        </p>
        <div className="mt-7 text-sm">
          <Link
            href={`/${locale}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {dictionary.onboardingBrowseJnbk}
          </Link>
        </div>
      </div>
    </main>
  )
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
    title: dictionary.onboardingMetadataTitle,
    description: dictionary.onboardingMetadataDescription,
    robots: { index: false, follow: false },
  }
}

export default async function OnboardingPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ locale: string }>
  searchParams?: Promise<OnboardingSearchParams>
}>) {
  const [{ locale }, query] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<OnboardingSearchParams>({}),
  ])
  if (!isLocale(locale)) notFound()
  const requestedReturnTo = Array.isArray(query.returnTo)
    ? undefined
    : query.returnTo
  const continuation = resolveSafeAuthProductContinuation(requestedReturnTo)

  const [dictionary, pageData] = await Promise.all([
    getDictionary(locale),
    loadCurrentOwnerOnboardingPageData(),
  ])

  if (pageData.status === "guest") {
    redirect(buildSignInUrl(locale, continuation ?? `/${locale}/onboarding`))
  }

  if (pageData.status === "unavailable") {
    return <OnboardingUnavailable locale={locale} dictionary={dictionary} />
  }

  if (!isFirstLoginRegistrationRequired(pageData.principal.onboardingState)) {
    redirect(continuation ?? `/${locale}/dashboard`)
  }

  const loaded = pageData.onboarding

  if (!loaded?.ok) {
    return <OnboardingUnavailable locale={locale} dictionary={dictionary} />
  }

  const displayName = toProfileDisplayNameInputValue(loaded.value.displayName)
  const registrationCopy = createOnboardingRegistrationCopy(dictionary)
  const initial: FirstLoginRegistrationInitialData = Object.freeze({
    displayName,
    bio: loaded.value.bio,
    locale: loaded.value.locale,
    intents: loaded.value.intents,
    expectedUserVersion: loaded.value.expectedUserVersion,
    expectedProfileVersion: loaded.value.expectedProfileVersion,
    ...(displayName.length === 0 &&
    pageData.registrationProfileHints.displayNameHint
      ? {
          displayNameHint: pageData.registrationProfileHints.displayNameHint,
        }
      : {}),
  })

  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-[38rem] flex-1 items-start px-5 pt-8 pb-10 sm:px-6 sm:pt-10 sm:pb-4"
    >
      <FirstLoginRegistration
        locale={locale}
        dictionary={registrationCopy}
        initial={initial}
        completionDestination={continuation ?? `/${locale}/dashboard`}
      />
    </main>
  )
}
