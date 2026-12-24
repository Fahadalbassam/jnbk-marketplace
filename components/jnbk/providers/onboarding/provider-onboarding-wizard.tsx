"use client"

import Link from "next/link"
import * as React from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress"
import {
  refreshProviderOnboardingProjection,
  startProviderOnboarding,
} from "@/components/jnbk/providers/onboarding/api-client"
import {
  deriveInitialSection,
  nextWizardSection,
  previousWizardSection,
  sectionStepNumber,
  type ProviderPresentationSection,
} from "@/components/jnbk/providers/onboarding/derive-section"
import { ProviderOnboardingAvailabilitySection } from "@/components/jnbk/providers/onboarding/provider-onboarding-availability"
import { ProviderOnboardingBackgroundSection } from "@/components/jnbk/providers/onboarding/provider-onboarding-background"
import {
  ProviderOnboardingIntro,
  ProviderOnboardingWorkFocusSection,
} from "@/components/jnbk/providers/onboarding/provider-onboarding-work-focus"
import { ProviderOnboardingProfessionalProfileSection } from "@/components/jnbk/providers/onboarding/provider-onboarding-professional-profile"
import { ProviderOnboardingAgreementSection } from "@/components/jnbk/providers/onboarding/provider-onboarding-agreement"
import { ProviderOnboardingReviewSection } from "@/components/jnbk/providers/onboarding/provider-onboarding-review"
import {
  ProviderOnboardingRefreshFailure,
  ProviderOnboardingStatusView,
} from "@/components/jnbk/providers/onboarding/provider-onboarding-shared"
import type { ProviderOnboardingPresentationBootstrap } from "@/lib/providers/onboarding/presentation-bootstrap"
import type { ProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"
import type { Locale } from "@/lib/i18n/locales"
import { CircleAlert } from "lucide-react"

const WIZARD_TOTAL = 5

function ProviderOnboardingExitSetup({
  locale,
  dictionary,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
}>) {
  return (
    <div className="mb-6 flex justify-end">
      <Button
        nativeButton={false}
        render={<Link href={`/${locale}/dashboard`} />}
        variant="ghost"
        size="lg"
        className="min-h-11 px-3 text-sm"
        data-provider-onboarding-exit=""
      >
        {dictionary.providerOnboardingExitSetup}
      </Button>
    </div>
  )
}

function sectionHeading(
  section: ProviderPresentationSection,
  dictionary: ProviderOnboardingCopy
): { title: string; description: string } {
  switch (section) {
    case "work-focus":
      return {
        title: dictionary.providerOnboardingWorkFocusTitle,
        description: dictionary.providerOnboardingWorkFocusDescription,
      }
    case "professional-profile":
      return {
        title: dictionary.providerOnboardingProfessionalProfileTitle,
        description:
          dictionary.providerOnboardingProfessionalProfileDescription,
      }
    case "background":
      return {
        title: `${dictionary.providerOnboardingBackgroundTitle} — ${dictionary.providerOnboardingBackgroundOptional}`,
        description: dictionary.providerOnboardingBackgroundDescription,
      }
    case "availability":
      return {
        title: dictionary.providerOnboardingAvailabilityTitle,
        description: dictionary.providerOnboardingAvailabilityDescription,
      }
    case "review":
      return {
        title: dictionary.providerOnboardingReviewTitle,
        description: dictionary.providerOnboardingReviewDescription,
      }
    case "agreements":
      return {
        title: dictionary.providerOnboardingAgreementTitle,
        description: dictionary.providerOnboardingAgreementDescription,
      }
    default:
      return { title: "", description: "" }
  }
}

export function ProviderOnboardingWizard({
  locale,
  dictionary,
  bootstrap,
  initialProjection,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
  bootstrap: ProviderOnboardingPresentationBootstrap
  initialProjection: ProviderOnboardingV1
}>) {
  const stepHeadingRef = React.useRef<HTMLHeadingElement>(null)
  const hasMountedRef = React.useRef(false)
  const startIdempotencyKeyRef = React.useRef<string | null>(null)
  const [projection, setProjection] =
    React.useState<ProviderOnboardingV1>(initialProjection)
  const [section, setSection] = React.useState<ProviderPresentationSection>(
    () => deriveInitialSection(initialProjection)
  )
  const [starting, setStarting] = React.useState(false)
  const [refreshFailed, setRefreshFailed] = React.useState(false)
  const [versionConflictMessage, setVersionConflictMessage] = React.useState<
    string | null
  >(null)
  const [startError, setStartError] = React.useState(false)

  const step = sectionStepNumber(section)
  const progressText =
    step === null
      ? ""
      : dictionary.providerOnboardingStepCount
          .replace("{current}", String(step))
          .replace("{total}", String(WIZARD_TOTAL))

  React.useEffect(() => {
    if (hasMountedRef.current && step !== null) {
      stepHeadingRef.current?.focus()
      return
    }
    hasMountedRef.current = true
  }, [section, step])

  if (
    projection.status === "BLOCKED" ||
    projection.status === "UNAVAILABLE" ||
    projection.status === "COMPLETED"
  ) {
    return (
      <ProviderOnboardingStatusView
        locale={locale}
        dictionary={dictionary}
        projection={projection}
      />
    )
  }

  async function handleStart() {
    if (starting) return
    setStartError(false)
    setRefreshFailed(false)
    setStarting(true)
    if (startIdempotencyKeyRef.current === null) {
      startIdempotencyKeyRef.current = crypto.randomUUID()
    }
    const result = await startProviderOnboarding(startIdempotencyKeyRef.current)
    setStarting(false)
    if (result.ok) {
      startIdempotencyKeyRef.current = null
      setProjection(result.projection)
      setSection(deriveInitialSection(result.projection))
      return
    }
    if (result.reason === "refresh_failed") {
      setRefreshFailed(true)
      return
    }
    setStartError(true)
  }

  async function handleRetryRefresh() {
    const refresh = await refreshProviderOnboardingProjection()
    if (!refresh.ok) return
    setRefreshFailed(false)
    setProjection(refresh.projection)
    setSection(deriveInitialSection(refresh.projection))
  }

  function handleVersionConflictLoaded() {
    setVersionConflictMessage(dictionary.providerOnboardingVersionConflict)
    setRefreshFailed(false)
  }

  if (section === "intro") {
    return (
      <>
        <ProviderOnboardingExitSetup locale={locale} dictionary={dictionary} />
        {startError ? (
          <Alert variant="destructive" className="mb-6">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{dictionary.providerOnboardingErrorTitle}</AlertTitle>
            <AlertDescription>
              {dictionary.providerOnboardingSaveError}
            </AlertDescription>
          </Alert>
        ) : null}
        {refreshFailed ? (
          <div className="mb-6">
            <ProviderOnboardingRefreshFailure
              dictionary={dictionary}
              onRetry={handleRetryRefresh}
            />
          </div>
        ) : null}
        <ProviderOnboardingIntro
          dictionary={dictionary}
          submitting={starting}
          onStart={handleStart}
        />
      </>
    )
  }

  const heading = sectionHeading(section, dictionary)

  return (
    <section className="w-full" data-provider-onboarding-wizard="">
      <ProviderOnboardingExitSetup locale={locale} dictionary={dictionary} />

      {step !== null ? (
        <Progress
          value={(step / WIZARD_TOTAL) * 100}
          className="mx-auto mb-9 w-24 flex-col gap-3 sm:mb-11"
          aria-valuetext={progressText}
        >
          <ProgressLabel className="sr-only">
            {dictionary.providerOnboardingProgressLabel}
          </ProgressLabel>
          <ProgressValue className="mx-auto text-sm font-medium text-muted-foreground">
            {() => progressText}
          </ProgressValue>
        </Progress>
      ) : null}

      <header
        className="mb-8 space-y-2 text-center sm:mb-9"
        aria-live="polite"
        aria-atomic="true"
      >
        <h1
          ref={stepHeadingRef}
          tabIndex={-1}
          className="text-3xl font-semibold tracking-tight text-balance focus-visible:outline-none sm:text-4xl"
        >
          {heading.title}
        </h1>
        <p className="mx-auto max-w-xl text-base leading-7 text-muted-foreground">
          {heading.description}
        </p>
      </header>

      {versionConflictMessage ? (
        <Alert className="mb-6">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>{dictionary.providerOnboardingErrorTitle}</AlertTitle>
          <AlertDescription>{versionConflictMessage}</AlertDescription>
        </Alert>
      ) : null}

      {refreshFailed ? (
        <div className="mb-6">
          <ProviderOnboardingRefreshFailure
            dictionary={dictionary}
            onRetry={handleRetryRefresh}
          />
        </div>
      ) : null}

      {section === "work-focus" ? (
        <ProviderOnboardingWorkFocusSection
          key={`work-focus-${projection.profileVersion ?? "none"}`}
          locale={locale}
          dictionary={dictionary}
          bootstrap={bootstrap}
          projection={projection}
          submitting={starting}
          onProjectionChange={(next) => {
            setProjection(next)
            setVersionConflictMessage(null)
          }}
          onContinue={() => setSection(nextWizardSection(section) ?? "review")}
          onVersionConflictLoaded={handleVersionConflictLoaded}
          onRefreshFailure={() => setRefreshFailed(true)}
        />
      ) : null}

      {section === "professional-profile" ? (
        <ProviderOnboardingProfessionalProfileSection
          key={`professional-profile-${projection.profileVersion ?? "none"}`}
          locale={locale}
          dictionary={dictionary}
          bootstrap={bootstrap}
          projection={projection}
          submitting={starting}
          onProjectionChange={(next) => {
            setProjection(next)
            setVersionConflictMessage(null)
          }}
          onContinue={() => setSection(nextWizardSection(section) ?? "review")}
          onBack={() =>
            setSection(previousWizardSection(section) ?? "work-focus")
          }
          onVersionConflictLoaded={handleVersionConflictLoaded}
          onRefreshFailure={() => setRefreshFailed(true)}
        />
      ) : null}

      {section === "background" ? (
        <ProviderOnboardingBackgroundSection
          key={`background-${projection.profileVersion ?? "none"}`}
          locale={locale}
          dictionary={dictionary}
          projection={projection}
          submitting={starting}
          onProjectionChange={(next) => {
            setProjection(next)
            setVersionConflictMessage(null)
          }}
          onContinue={() => setSection(nextWizardSection(section) ?? "review")}
          onBack={() =>
            setSection(previousWizardSection(section) ?? "professional-profile")
          }
          onVersionConflictLoaded={handleVersionConflictLoaded}
          onRefreshFailure={() => setRefreshFailed(true)}
        />
      ) : null}

      {section === "availability" ? (
        <ProviderOnboardingAvailabilitySection
          key={`availability-${projection.profileVersion ?? "none"}`}
          locale={locale}
          dictionary={dictionary}
          projection={projection}
          submitting={starting}
          onProjectionChange={(next) => {
            setProjection(next)
            setVersionConflictMessage(null)
          }}
          onContinue={() => setSection("review")}
          onBack={() =>
            setSection(previousWizardSection(section) ?? "background")
          }
          onVersionConflictLoaded={handleVersionConflictLoaded}
          onRefreshFailure={() => setRefreshFailed(true)}
        />
      ) : null}

      {section === "review" ? (
        <ProviderOnboardingReviewSection
          locale={locale}
          dictionary={dictionary}
          projection={projection}
          onBack={() =>
            setSection(previousWizardSection(section) ?? "availability")
          }
          onOpenAgreements={() => setSection("agreements")}
        />
      ) : null}

      {section === "agreements" ? (
        <ProviderOnboardingAgreementSection
          locale={locale}
          dictionary={dictionary}
          projection={projection}
          onProjectionChange={(next) => {
            setProjection(next)
            setVersionConflictMessage(null)
            setSection(deriveInitialSection(next))
          }}
          onBack={() => setSection("review")}
        />
      ) : null}
    </section>
  )
}
