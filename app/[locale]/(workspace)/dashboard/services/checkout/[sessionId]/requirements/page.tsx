import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { RequirementsWorkspace } from "@/components/jnbk/checkout/requirements-workspace"
import { REQUIREMENTS_UI_COPY } from "@/lib/i18n/requirements"
import { isLocale } from "@/lib/i18n/locales"
import { offerIdSchema } from "@/lib/contracts/services/managed-offer-v1"
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return {
    title: isLocale(locale) ? REQUIREMENTS_UI_COPY[locale].title : "JNBK",
    robots: { index: false, follow: false },
  }
}
export default async function RequirementsPage({
  params,
}: {
  params: Promise<{ locale: string; sessionId: string }>
}) {
  const { locale, sessionId } = await params
  if (!isLocale(locale) || !offerIdSchema.safeParse(sessionId).success)
    notFound()
  const c = REQUIREMENTS_UI_COPY[locale]
  return (
    <WorkspacePage title={c.title} description={c.intro}>
      <RequirementsWorkspace locale={locale} sessionId={sessionId} />
    </WorkspacePage>
  )
}
