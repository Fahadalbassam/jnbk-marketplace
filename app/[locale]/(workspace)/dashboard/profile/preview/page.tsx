import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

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

export default async function DashboardProfilePreviewRedirect({
  params,
}: Readonly<{
  params: Promise<{ locale: string }>
}>) {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  redirect(`/${locale}/profile/preview`)
}
