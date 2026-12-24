import { notFound } from "next/navigation"

import { FocusedOnboardingShell } from "@/components/jnbk/onboarding/focused-onboarding-shell"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

export default async function ProviderOnboardingLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode
  params: Promise<{ locale: string }>
}>) {
  const { locale } = await params

  if (!isLocale(locale)) {
    notFound()
  }

  const dictionary = await getDictionary(locale)

  return (
    <FocusedOnboardingShell locale={locale} dictionary={dictionary}>
      {children}
    </FocusedOnboardingShell>
  )
}
