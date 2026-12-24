"use client"

import { ArrowLeft, ArrowRight } from "lucide-react"

import { ProviderOnboardingReviewContinuation } from "@/components/jnbk/providers/onboarding/review-continuation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { ProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"
import type {
  ProviderOnboardingRequirement,
  ProviderOnboardingStage,
  ProviderOnboardingV1,
} from "@/lib/providers/onboarding/private-projection"
import type { Locale } from "@/lib/i18n/locales"

function requirementLabel(
  dictionary: ProviderOnboardingCopy,
  stage: ProviderOnboardingStage
): string {
  const labels: Record<ProviderOnboardingStage, string> = {
    WORK_FOCUS: dictionary.providerOnboardingRequirementWorkFocus,
    PROFESSIONAL_PROFILE:
      dictionary.providerOnboardingRequirementProfessionalProfile,
    AVAILABILITY: dictionary.providerOnboardingRequirementAvailability,
    FIRST_SERVICE: dictionary.providerOnboardingRequirementFirstService,
    AGREEMENTS: dictionary.providerOnboardingRequirementAgreements,
  }
  return labels[stage]
}

function requirementStateLabel(
  dictionary: ProviderOnboardingCopy,
  requirement: ProviderOnboardingRequirement
): string {
  const labels = {
    SATISFIED: dictionary.providerOnboardingRequirementSatisfied,
    MISSING: dictionary.providerOnboardingRequirementMissing,
    BLOCKED: dictionary.providerOnboardingRequirementBlocked,
    UNAVAILABLE: dictionary.providerOnboardingRequirementUnavailable,
  } as const
  return labels[requirement.state]
}

function providerTypeLabel(
  dictionary: ProviderOnboardingCopy,
  projection: ProviderOnboardingV1
): string {
  if (projection.providerType === "business") {
    return dictionary.providerOnboardingProviderTypeBusiness
  }
  if (projection.providerType === "individual") {
    return dictionary.providerOnboardingProviderTypeIndividual
  }
  return "—"
}

function backgroundSummary(
  dictionary: ProviderOnboardingCopy,
  projection: ProviderOnboardingV1
): string {
  const counts = [
    projection.background.workExperience.length,
    projection.background.education.length,
    projection.background.credentials.length,
    projection.background.portfolio.length,
  ]
  if (counts.every((count) => count === 0)) {
    return dictionary.providerOnboardingReviewNoBackground
  }
  return counts
    .map((count) => String(count))
    .join(localeListSeparator(projection.locale))
}

function localeListSeparator(locale: Locale): string {
  return locale === "ar" ? "، " : ", "
}

function serviceTypeReview(
  projection: ProviderOnboardingV1,
  locale: Locale
): string {
  const parts = projection.serviceTypeRequirements
    .filter((requirement) => requirement.selectedValueKeys.length > 0)
    .map((requirement) => {
      const labels = requirement.selectedValueKeys
        .map((key) => {
          const match = requirement.allowedValues.find(
            (value) => value.valueKey === key
          )
          return match?.label ?? null
        })
        .filter((label): label is string => label !== null)
      return labels.join(localeListSeparator(locale))
    })
    .filter((value) => value.length > 0)
  return parts.length > 0
    ? parts.join(localeListSeparator(locale))
    : dictionaryFallback(locale)
}

function dictionaryFallback(locale: Locale): string {
  return locale === "ar" ? "—" : "—"
}

export function ProviderOnboardingReviewSection({
  locale,
  dictionary,
  projection,
  onBack,
  onOpenAgreements,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
  projection: ProviderOnboardingV1
  onBack: () => void
  onOpenAgreements?: () => void
}>) {
  const separator = localeListSeparator(locale)
  const isRtl = locale === "ar"
  const BackIcon = isRtl ? ArrowRight : ArrowLeft

  return (
    <div className="space-y-8" data-provider-onboarding-review="">
      <dl className="divide-y divide-border border-y">
        <div className="py-4">
          <dt className="mb-3 text-sm font-medium">
            {dictionary.providerOnboardingReviewWorkFocus}
          </dt>
          <dd className="grid gap-3 text-sm">
            <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <span className="text-muted-foreground">
                {dictionary.providerOnboardingReviewProviderType}
              </span>
              <span>{providerTypeLabel(dictionary, projection)}</span>
            </div>
            <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <span className="text-muted-foreground">
                {dictionary.providerOnboardingReviewCategories}
              </span>
              <span>
                {projection.workFocus.map((item) => item.label).join(separator) ||
                  "—"}
              </span>
            </div>
            <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <span className="text-muted-foreground">
                {dictionary.providerOnboardingReviewServiceTypes}
              </span>
              <span>{serviceTypeReview(projection, locale)}</span>
            </div>
            <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <span className="text-muted-foreground">
                {dictionary.providerOnboardingReviewDeliveryMode}
              </span>
              <span>{dictionary.providerOnboardingDeliveryModeRemote}</span>
            </div>
          </dd>
        </div>

        <div className="py-4">
          <dt className="mb-3 text-sm font-medium">
            {dictionary.providerOnboardingReviewProfessionalProfile}
          </dt>
          <dd className="grid gap-3 text-sm">
            <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <span className="text-muted-foreground">
                {dictionary.providerOnboardingReviewTitleLabel}
              </span>
              <span dir="auto">{projection.publicTitle ?? "—"}</span>
            </div>
            <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <span className="text-muted-foreground">
                {dictionary.providerOnboardingReviewSummaryLabel}
              </span>
              <span className="whitespace-pre-wrap" dir="auto">
                {projection.publicSummary ?? "—"}
              </span>
            </div>
            <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <span className="text-muted-foreground">
                {dictionary.providerOnboardingReviewSkillsLabel}
              </span>
              <span>
                {projection.skills.map((skill) => skill.label).join(separator) ||
                  "—"}
              </span>
            </div>
            <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <span className="text-muted-foreground">
                {dictionary.providerOnboardingReviewLanguagesLabel}
              </span>
              <span>
                {projection.languages
                  .map((language) => language.label)
                  .join(separator) || "—"}
              </span>
            </div>
          </dd>
        </div>

        <div className="grid gap-1 py-4 sm:grid-cols-[9rem_1fr] sm:gap-6">
          <dt className="text-sm text-muted-foreground">
            {dictionary.providerOnboardingReviewBackground}
          </dt>
          <dd className="text-sm">{backgroundSummary(dictionary, projection)}</dd>
        </div>

        <div className="grid gap-1 py-4 sm:grid-cols-[9rem_1fr] sm:gap-6">
          <dt className="text-sm text-muted-foreground">
            {dictionary.providerOnboardingReviewAvailability}
          </dt>
          <dd className="text-sm whitespace-pre-wrap" dir="auto">
            {projection.availabilitySummary ?? "—"}
          </dd>
        </div>
      </dl>

      <section aria-labelledby="provider-review-next-steps">
        <h2
          id="provider-review-next-steps"
          className="mb-4 text-sm font-medium"
        >
          {dictionary.providerOnboardingReviewNextSteps}
        </h2>
        <ul className="divide-y divide-border border-y">
          {projection.requirements.map((requirement) => (
            <li
              key={requirement.stage}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
            >
              <span>{requirementLabel(dictionary, requirement.stage)}</span>
              <Badge variant="secondary" className="font-normal">
                {requirementStateLabel(dictionary, requirement)}
              </Badge>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-10 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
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
        <div className="flex w-full flex-col gap-3 sm:ms-auto sm:w-auto sm:flex-row sm:items-center">
          <ProviderOnboardingReviewContinuation
            locale={locale}
            dictionary={dictionary}
            nextAction={projection.nextAction}
            onOpenAgreements={onOpenAgreements}
          />
        </div>
      </div>
    </div>
  )
}
