"use client"

import Link from "next/link"
import { ArrowLeft, ArrowRight } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { ProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"
import type { ProviderOnboardingNextAction } from "@/lib/providers/onboarding/private-projection"
import type { Locale } from "@/lib/i18n/locales"

export function ProviderOnboardingReviewContinuation({
  locale,
  dictionary,
  nextAction,
  onOpenAgreements,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
  nextAction: ProviderOnboardingNextAction
  onOpenAgreements?: () => void
}>) {
  const isRtl = locale === "ar"
  const ForwardIcon = isRtl ? ArrowLeft : ArrowRight

  switch (nextAction) {
    case "CREATE_FIRST_SERVICE":
      return (
        <Button
          nativeButton={false}
          render={
            <Link href={`/${locale}/dashboard/services/provider/gigs`} />
          }
          size="lg"
          className="min-h-11 w-full px-5 text-sm sm:w-auto"
          data-provider-onboarding-review-cta="create-first-service"
        >
          {dictionary.providerOnboardingCreateFirstService}
          <ForwardIcon aria-hidden="true" data-icon="inline-end" />
        </Button>
      )
    case "ACCEPT_AGREEMENTS":
      return onOpenAgreements ? (
        <Button
          type="button"
          size="lg"
          className="min-h-11 w-full px-5 text-sm sm:w-auto"
          onClick={onOpenAgreements}
          data-provider-onboarding-review-cta="accept-agreements"
        >
          {dictionary.providerOnboardingAgreementContinueAction}
          <ForwardIcon aria-hidden="true" data-icon="inline-end" />
        </Button>
      ) : null
    default:
      return null
  }
}
