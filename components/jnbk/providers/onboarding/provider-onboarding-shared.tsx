"use client"

import Link from "next/link"
import * as React from "react"
import { ArrowLeft, ArrowRight, CircleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { ProviderOnboardingPresentationBootstrap } from "@/lib/providers/onboarding/presentation-bootstrap"
import type { ProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"
import type { Locale } from "@/lib/i18n/locales"

export function ProviderOnboardingStatusView({
  locale,
  dictionary,
  projection,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
  projection: ProviderOnboardingV1
}>) {
  const dashboardHref = `/${locale}/dashboard`
  let title = dictionary.providerOnboardingUnavailableTitle
  let description = dictionary.providerOnboardingUnavailableDescription

  if (projection.status === "BLOCKED") {
    title = dictionary.providerOnboardingBlockedTitle
    description = dictionary.providerOnboardingBlockedDescription
  } else if (projection.status === "COMPLETED") {
    title = dictionary.providerOnboardingCompletedTitle
    description = dictionary.providerOnboardingCompletedDescription
  }

  return (
    <section
      className="w-full space-y-6 text-center"
      data-provider-onboarding-status={projection.status.toLowerCase()}
    >
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          {title}
        </h1>
        <p className="mx-auto max-w-xl text-base leading-7 text-muted-foreground">
          {description}
        </p>
      </header>
      <div className="flex flex-col items-center gap-3">
        {projection.status === "UNAVAILABLE" ? (
          <Button
            type="button"
            size="lg"
            className="min-h-11 w-full px-5 text-sm sm:w-auto"
            onClick={() => window.location.reload()}
          >
            {dictionary.retry}
          </Button>
        ) : null}
        <Button
          nativeButton={false}
          render={<Link href={dashboardHref} />}
          variant="outline"
          size="lg"
          className="min-h-11 w-full px-5 text-sm sm:w-auto"
        >
          {dictionary.providerOnboardingBackToDashboard}
        </Button>
      </div>
    </section>
  )
}

export function ProviderOnboardingIntegrityFailure({
  locale,
  dictionary,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
}>) {
  return (
    <section className="w-full space-y-6 text-center" data-provider-onboarding-status="integrity">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {dictionary.providerOnboardingUnavailableTitle}
        </h1>
        <p className="mx-auto max-w-xl text-base leading-7 text-muted-foreground">
          {dictionary.providerOnboardingUnavailableDescription}
        </p>
      </header>
      <Button
        nativeButton={false}
        render={<Link href={`/${locale}/dashboard`} />}
        variant="outline"
        size="lg"
        className="min-h-11 w-full px-5 text-sm sm:w-auto"
      >
        {dictionary.providerOnboardingBackToDashboard}
      </Button>
    </section>
  )
}

export function ProviderOnboardingRefreshFailure({
  dictionary,
  onRetry,
}: Readonly<{
  dictionary: ProviderOnboardingCopy
  onRetry: () => void
}>) {
  return (
    <div className="rounded-lg border border-border px-4 py-3 text-sm" role="status">
      <div className="flex items-start gap-2">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="space-y-2 text-start">
          <p>{dictionary.providerOnboardingSavedRefreshFailed}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            onClick={onRetry}
          >
            {dictionary.providerOnboardingRetryRefresh}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function ProviderOnboardingBackButton({
  locale,
  dictionary,
  onBack,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
  onBack: () => void
}>) {
  const BackIcon = locale === "ar" ? ArrowRight : ArrowLeft

  return (
    <div className="mt-10">
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="min-h-11 w-full px-5 text-sm sm:w-auto"
        onClick={onBack}
      >
        <BackIcon aria-hidden="true" data-icon="inline-start" />
        {dictionary.onboardingBack}
      </Button>
    </div>
  )
}

export function ProviderOnboardingActionRow({
  locale,
  dictionary,
  showBack,
  onBack,
  primaryLabel,
  onPrimary,
  primaryDisabled,
  backDisabled,
  secondaryLabel,
  onSecondary,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
  showBack: boolean
  onBack?: () => void
  primaryLabel: string
  onPrimary: () => void
  primaryDisabled?: boolean
  backDisabled?: boolean
  secondaryLabel?: string
  onSecondary?: () => void
}>) {
  const isRtl = locale === "ar"
  const ForwardIcon = isRtl ? ArrowLeft : ArrowRight
  const BackIcon = isRtl ? ArrowRight : ArrowLeft
  const backButtonDisabled = backDisabled ?? primaryDisabled

  return (
    <div className="mt-10 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
      {showBack ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="min-h-11 w-full px-5 text-sm sm:w-auto"
          disabled={backButtonDisabled}
          onClick={onBack}
        >
          <BackIcon aria-hidden="true" data-icon="inline-start" />
          {dictionary.onboardingBack}
        </Button>
      ) : (
        <span aria-hidden="true" />
      )}
      <div className="flex w-full flex-col gap-3 sm:ms-auto sm:w-auto sm:flex-row">
        {secondaryLabel && onSecondary ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="min-h-11 w-full px-5 text-sm sm:w-auto"
            disabled={primaryDisabled}
            onClick={onSecondary}
          >
            {secondaryLabel}
          </Button>
        ) : null}
        <Button
          type="button"
          size="lg"
          className="min-h-11 w-full px-5 text-sm sm:w-auto"
          disabled={primaryDisabled}
          onClick={onPrimary}
        >
          {primaryLabel}
          <ForwardIcon aria-hidden="true" data-icon="inline-end" />
        </Button>
      </div>
    </div>
  )
}

export type ProviderOnboardingSharedProps = Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
  bootstrap: ProviderOnboardingPresentationBootstrap
  projection: ProviderOnboardingV1
}>
