import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { ProviderProfile } from "@/components/jnbk/browse/provider-profile"
import { createProviderBrowseAdapter } from "@/features/discovery-browse/services-adapter"
import { parseProviderPublicHandle } from "@/lib/domain/providers/provider-profile"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale, type Locale } from "@/lib/i18n/locales"

type ProviderProfilePageProps = Readonly<{
  params: Promise<{ locale: string; publicHandle: string }>
}>

function loadVisibleProvider(locale: Locale, rawHandle: string) {
  let publicHandle: string
  try {
    publicHandle = parseProviderPublicHandle(rawHandle)
  } catch {
    return null
  }

  // The adapter is deliberately development/test-only and returns no records
  // in production. Until the complete account/restriction assembler exists,
  // production publication therefore fails closed instead of leaking drafts.
  const provider = createProviderBrowseAdapter().getProvider(locale, publicHandle)
  if (!provider) return null
  return Object.freeze({ publicHandle, provider })
}

export const dynamicParams = true

export function generateStaticParams() {
  return createProviderBrowseAdapter()
    .getProviderStaticParams()
    .map(({ locale, providerId }) => ({ locale, publicHandle: providerId }))
}

export async function generateMetadata({
  params,
}: ProviderProfilePageProps): Promise<Metadata> {
  const { locale: localeParam, publicHandle: rawHandle } = await params
  if (!isLocale(localeParam)) return {}

  const result = loadVisibleProvider(localeParam, rawHandle)
  if (!result) return {}

  return {
    title: `${result.provider.displayName} | JNBK`,
    description: result.provider.headline,
    alternates: {
      canonical: `/${localeParam}/providers/${result.publicHandle}`,
      languages: {
        en: `/en/providers/${result.publicHandle}`,
        ar: `/ar/providers/${result.publicHandle}`,
      },
    },
  }
}

export default async function ProviderProfilePage({
  params,
}: ProviderProfilePageProps) {
  const { locale: localeParam, publicHandle: rawHandle } = await params
  if (!isLocale(localeParam)) notFound()

  const result = loadVisibleProvider(localeParam, rawHandle)
  if (!result) notFound()

  if (rawHandle !== result.publicHandle) {
    redirect(`/${localeParam}/providers/${result.publicHandle}`)
  }

  const dictionary = await getDictionary(localeParam)
  return (
    <ProviderProfile
      locale={localeParam}
      dictionary={dictionary}
      provider={result.provider}
    />
  )
}
