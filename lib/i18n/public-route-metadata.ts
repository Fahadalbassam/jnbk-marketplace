import "server-only"

import type { Metadata } from "next"

import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

export type PublicRouteId = "shop" | "services" | "about" | "cart"

export async function getPublicRouteMetadata(
  params: Promise<{ locale: string }>,
  route: PublicRouteId
): Promise<Metadata> {
  const { locale } = await params

  if (!isLocale(locale)) {
    return {}
  }

  const dictionary = await getDictionary(locale)
  const metadata = {
    shop: {
      title: dictionary.shopMetadataTitle,
      description: dictionary.shopMetadataDescription,
    },
    services: {
      title: dictionary.servicesMetadataTitle,
      description: dictionary.servicesMetadataDescription,
    },
    about: {
      title: dictionary.aboutMetadataTitle,
      description: dictionary.aboutMetadataDescription,
    },
    cart: {
      title: dictionary.cartMetadataTitle,
      description: dictionary.cartMetadataDescription,
    },
  } as const
  const suffix = `/${route}`

  return {
    ...metadata[route],
    alternates: {
      canonical: `/${locale}${suffix}`,
      languages: {
        en: `/en${suffix}`,
        ar: `/ar${suffix}`,
      },
    },
  }
}
