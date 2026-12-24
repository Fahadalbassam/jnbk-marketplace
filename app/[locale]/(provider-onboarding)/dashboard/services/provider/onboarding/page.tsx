import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { ProviderOnboardingWizard } from "@/components/jnbk/providers/onboarding/provider-onboarding-wizard"
import { ProviderOnboardingIntegrityFailure } from "@/components/jnbk/providers/onboarding/provider-onboarding-shared"
import { buildSignInUrl } from "@/lib/auth/sign-in-url"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale, type Locale } from "@/lib/i18n/locales"
import {
  isProviderOnboardingAuthFailure,
  isProviderOnboardingGuestFromFailure,
  loadProviderOnboardingPageData,
} from "@/lib/providers/onboarding/page-data"
import { createProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"

function ProviderOnboardingUnavailable({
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
          {dictionary.providerOnboardingUnavailableTitle}
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-muted-foreground">
          {dictionary.providerOnboardingUnavailableDescription}
        </p>
        <div className="mt-7 flex flex-col items-center gap-3 text-sm">
          <Link
            href={`/${locale}/dashboard`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {dictionary.providerOnboardingBackToDashboard}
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
    title: dictionary.providerOnboardingMetadataTitle,
    description: dictionary.providerOnboardingMetadataDescription,
    robots: { index: false, follow: false },
  }
}

export default async function ProviderOnboardingPage({
  params,
}: Readonly<{
  params: Promise<{ locale: string }>
}>) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()

  const [dictionary, pageData] = await Promise.all([
    getDictionary(locale),
    loadProviderOnboardingPageData(locale),
  ])

  if (isProviderOnboardingAuthFailure(pageData)) {
    if (isProviderOnboardingGuestFromFailure(pageData)) {
      redirect(
        buildSignInUrl(
          locale,
          `/${locale}/dashboard/services/provider/onboarding`
        )
      )
    }
    return <ProviderOnboardingUnavailable locale={locale} dictionary={dictionary} />
  }

  if (pageData.status === "unavailable") {
    return <ProviderOnboardingUnavailable locale={locale} dictionary={dictionary} />
  }

  if (pageData.status === "integrity_failure") {
    return (
      <main
        id="main-content"
        className="mx-auto flex w-full max-w-[38rem] flex-1 items-start px-5 pt-8 pb-10 sm:px-6 sm:pt-10 sm:pb-4"
      >
        <ProviderOnboardingIntegrityFailure
          locale={locale}
          dictionary={createProviderOnboardingCopy(dictionary)}
        />
      </main>
    )
  }

  const copy = createProviderOnboardingCopy(dictionary)

  if (pageData.status !== "authenticated") {
    return <ProviderOnboardingUnavailable locale={locale} dictionary={dictionary} />
  }

  if (pageData.projection.status === "COMPLETED") {
    redirect(`/${locale}/dashboard/services`)
  }

  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-[38rem] flex-1 items-start px-5 pt-8 pb-10 sm:px-6 sm:pt-10 sm:pb-4"
    >
      <ProviderOnboardingWizard
        locale={locale}
        dictionary={copy}
        bootstrap={pageData.bootstrap}
        initialProjection={pageData.projection}
      />
    </main>
  )
}
