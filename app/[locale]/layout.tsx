import { notFound } from "next/navigation"

import { AppDirectionProvider } from "@/components/app-direction-provider"
import { DiscoveryCartProvider } from "@/features/discovery-cart/cart-provider"
import { getDevelopmentCartInitialItems } from "@/features/discovery-preview/fixtures"
import { getDirection, isLocale } from "@/lib/i18n/locales"

export default async function LocaleLayout({
  children,

  params,
}: Readonly<{
  children: React.ReactNode

  params: Promise<{ locale: string }>
}>) {
  const { locale: localeParam } = await params

  if (!isLocale(localeParam)) {
    notFound()
  }

  const locale = localeParam

  return (
    <AppDirectionProvider direction={getDirection(locale)}>
      <DiscoveryCartProvider
        initialItems={getDevelopmentCartInitialItems(locale)}
      >
        {children}
      </DiscoveryCartProvider>
    </AppDirectionProvider>
  )
}
