import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { ManagedCheckoutSummary } from "@/components/jnbk/inbox/managed-checkout-summary"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { getManagedOfferCopy } from "@/lib/i18n/managed-offers"
import { isLocale } from "@/lib/i18n/locales"
import { offerIdSchema } from "@/lib/contracts/services/managed-offer-v1"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return {
    title: isLocale(locale) ? getManagedOfferCopy(locale).checkout : "JNBK",
    robots: { index: false, follow: false },
  }
}
export default async function ManagedCheckoutPage({
  params,
}: {
  params: Promise<{ locale: string; sessionId: string }>
}) {
  const { locale, sessionId } = await params
  if (!isLocale(locale) || !offerIdSchema.safeParse(sessionId).success)
    notFound()
  const copy = getManagedOfferCopy(locale)
  return (
    <WorkspacePage title={copy.checkout} description={copy.checkoutNotice}>
      <ManagedCheckoutSummary sessionId={sessionId} locale={locale} />
    </WorkspacePage>
  )
}
