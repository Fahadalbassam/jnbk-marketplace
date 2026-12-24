import { notFound, redirect } from "next/navigation"

import { isLocale } from "@/lib/i18n/locales"

export default async function AccountNotificationsCompatibilityPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  if (!isLocale(locale)) {
    notFound()
  }
  redirect(`/${locale}/dashboard/settings/notifications`)
}
