import { notFound } from "next/navigation"

import { isLocale } from "@/lib/i18n/locales"

/**
 * Settlement remains deliberately non-enumerating until seller read
 * capability is enforced. Keep this leaf outside the authenticated Dashboard
 * layout so no session, principal, or data-access work runs first.
 */
export default async function DashboardSettlementPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  if (!isLocale(locale)) {
    notFound()
  }

  notFound()
}
