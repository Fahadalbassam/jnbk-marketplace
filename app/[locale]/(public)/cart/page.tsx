import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { DiscoveryCartPage } from "@/features/discovery-cart/cart-page"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"
import { getPublicRouteMetadata } from "@/lib/i18n/public-route-metadata"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getPublicRouteMetadata(params, "cart")
}

export default async function CartPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  if (!isLocale(locale)) {
    notFound()
  }

  const dictionary = await getDictionary(locale)

  return <DiscoveryCartPage locale={locale} dictionary={dictionary} />
}
