import { notFound } from "next/navigation"

import { JNBKPublicFooter } from "@/components/jnbk/public-footer"
import { JNBKPublicHeader } from "@/components/jnbk/public-header"
import { getCurrentViewerPresentation } from "@/features/viewer/server"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

export default async function PublicLayout({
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

  const [dictionary, viewer] = await Promise.all([
    getDictionary(locale),
    getCurrentViewerPresentation(),
  ])

  return (
    <div className="flex min-h-dvh flex-col">
      <JNBKPublicHeader
        locale={locale}
        dictionary={dictionary}
        viewer={viewer}
      />
      <div className="flex flex-1 flex-col">{children}</div>
      <JNBKPublicFooter locale={locale} dictionary={dictionary} />
    </div>
  )
}
