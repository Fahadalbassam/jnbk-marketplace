"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowRight, CircleAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import {
  ONBOARDING_INTENTS,
  type OnboardingIntent,
} from "@/lib/account/onboarding/preferences"
import type { OnboardingRegistrationCopy } from "@/lib/account/onboarding/presentation"
import {
  isCompatibilityProfileDisplayName,
  toProfileDisplayNameInputValue,
} from "@/lib/profile/display-name"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"
import type { Locale } from "@/lib/i18n/locales"

type RegistrationStep = 1 | 2 | 3
type SubmissionState = "idle" | "submitting" | "conflict" | "error"

export type FirstLoginRegistrationInitialData = Readonly<{
  displayName: string
  displayNameHint?: string
  bio: string
  locale: Locale
  intents: readonly OnboardingIntent[]
  expectedUserVersion: number
  expectedProfileVersion: number
}>

type OnboardingSuccessResponse = Readonly<{
  data?: Readonly<{ onboardingState?: unknown }>
}>

const EMAIL_SHAPED_VALUE = /\S+@\S+/u
const FORBIDDEN_DISPLAY_NAME_CHARACTER =
  /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u

function displayNameValidation(
  value: string,
  dictionary: OnboardingRegistrationCopy
): string | null {
  const normalized = value.normalize("NFKC").trim().replace(/\s+/gu, " ")
  if (normalized.length === 0) return dictionary.onboardingDisplayNameRequired
  if (
    Array.from(normalized).length > 80 ||
    FORBIDDEN_DISPLAY_NAME_CHARACTER.test(normalized) ||
    EMAIL_SHAPED_VALUE.test(normalized) ||
    isCompatibilityProfileDisplayName(normalized)
  ) {
    return dictionary.onboardingDisplayNameInvalid
  }
  return null
}

function intentCopy(
  intent: OnboardingIntent,
  dictionary: OnboardingRegistrationCopy
): string {
  const copy = {
    buy_products: dictionary.onboardingIntentBuyProducts,
    hire_services: dictionary.onboardingIntentHireServices,
    sell_products: dictionary.onboardingIntentSellProducts,
    provide_services: dictionary.onboardingIntentProvideServices,
  } satisfies Record<OnboardingIntent, string>
  return copy[intent]
}

function stepTitle(
  step: RegistrationStep,
  dictionary: OnboardingRegistrationCopy
): string {
  if (step === 1) return dictionary.onboardingProfileStepTitle
  if (step === 2) return dictionary.onboardingPreferencesStepTitle
  return dictionary.onboardingReviewStepTitle
}

export function FirstLoginRegistration({
  locale,
  dictionary,
  initial,
  completionDestination,
}: Readonly<{
  locale: Locale
  dictionary: OnboardingRegistrationCopy
  initial: FirstLoginRegistrationInitialData
  completionDestination?: string
}>) {
  const router = useRouter()
  const stepHeadingRef = React.useRef<HTMLHeadingElement>(null)
  const hasMountedRef = React.useRef(false)
  const savedDisplayName = toProfileDisplayNameInputValue(initial.displayName)
  const candidateHint = initial.displayNameHint?.trim() ?? ""
  const initialDisplayName =
    savedDisplayName ||
    (displayNameValidation(candidateHint, dictionary) === null
      ? candidateHint
      : "")
  const [step, setStep] = React.useState<RegistrationStep>(1)
  const [displayName, setDisplayName] = React.useState(initialDisplayName)
  const [bio, setBio] = React.useState(initial.bio)
  const [intents, setIntents] = React.useState<readonly OnboardingIntent[]>(
    initial.intents
  )
  const [submission, setSubmission] = React.useState<SubmissionState>("idle")
  const [showNameError, setShowNameError] = React.useState(false)
  const [showIntentError, setShowIntentError] = React.useState(false)

  const nameError = displayNameValidation(displayName, dictionary)
  const progressText = dictionary.onboardingStepCount
    .replace("{current}", String(step))
    .replace("{total}", "3")
  const isRtl = locale === "ar"
  const ForwardIcon = isRtl ? ArrowLeft : ArrowRight
  const BackIcon = isRtl ? ArrowRight : ArrowLeft

  React.useEffect(() => {
    if (hasMountedRef.current) {
      stepHeadingRef.current?.focus()
      return
    }
    hasMountedRef.current = true
  }, [step])

  function selectIntent(intent: OnboardingIntent, checked: boolean) {
    setSubmission("idle")
    if (checked) setShowIntentError(false)
    setIntents((current) =>
      checked
        ? ONBOARDING_INTENTS.filter(
            (candidate) => current.includes(candidate) || candidate === intent
          )
        : current.filter((candidate) => candidate !== intent)
    )
  }

  function continueFromProfile() {
    if (nameError) {
      setShowNameError(true)
      return
    }
    setShowNameError(false)
    setStep(2)
  }

  function continueFromPreferences() {
    if (intents.length === 0) {
      setShowIntentError(true)
      return
    }
    setShowIntentError(false)
    setStep(3)
  }

  async function finishRegistration() {
    if (nameError || intents.length === 0 || submission === "submitting") return
    setSubmission("submitting")

    try {
      const csrfHeader = await getBrowserMutationCsrfHeader()
      const response = await fetch("/api/v1/account/onboarding/complete", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...csrfHeader,
        },
        body: JSON.stringify({
          expectedUserVersion: initial.expectedUserVersion,
          expectedProfileVersion: initial.expectedProfileVersion,
          displayName: displayName.trim(),
          bio: bio.trim(),
          locale: initial.locale,
          intents,
        }),
      })
      const payload = (await response.json()) as OnboardingSuccessResponse
      if (!response.ok || payload.data?.onboardingState !== "completed") {
        setSubmission(response.status === 409 ? "conflict" : "error")
        return
      }
      router.replace(completionDestination ?? `/${locale}/dashboard`)
    } catch {
      setSubmission("error")
    }
  }

  const submissionMessage =
    submission === "conflict"
      ? dictionary.onboardingConflict
      : submission === "error"
        ? dictionary.onboardingError
        : null

  return (
    <section className="w-full" data-onboarding-registration="">
      <Progress
        value={(step / 3) * 100}
        className="mx-auto mb-9 w-24 flex-col gap-3 sm:mb-11"
        aria-valuetext={progressText}
      >
        <ProgressLabel className="sr-only">
          {dictionary.onboardingProgressLabel}
        </ProgressLabel>
        <ProgressValue className="mx-auto text-sm font-medium text-muted-foreground">
          {() => progressText}
        </ProgressValue>
      </Progress>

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
          {stepTitle(step, dictionary)}
        </h1>
        <p className="mx-auto max-w-xl text-base leading-7 text-muted-foreground">
          {step === 1
            ? dictionary.onboardingProfileStepDescription
            : step === 2
              ? dictionary.onboardingPreferencesStepDescription
              : dictionary.onboardingReviewStepDescription}
        </p>
      </header>

      <div>
        {step === 1 ? (
          <FieldGroup className="gap-6">
            <Field data-invalid={showNameError && nameError ? true : undefined}>
              <FieldLabel htmlFor="onboarding-display-name">
                {dictionary.onboardingDisplayNameLabel}
              </FieldLabel>
              <Input
                id="onboarding-display-name"
                name="displayName"
                autoComplete="name"
                dir="auto"
                required
                aria-required="true"
                className="h-12 rounded-lg border-border bg-background px-3 text-base md:text-sm"
                value={displayName}
                maxLength={80}
                aria-describedby={
                  showNameError && nameError
                    ? "onboarding-display-name-error"
                    : undefined
                }
                aria-invalid={showNameError && nameError ? true : undefined}
                onBlur={() => setShowNameError(true)}
                onChange={(event) => {
                  setDisplayName(event.target.value)
                  setSubmission("idle")
                }}
              />
              {showNameError && nameError ? (
                <FieldError id="onboarding-display-name-error">
                  {nameError}
                </FieldError>
              ) : null}
            </Field>

            <Field>
              <FieldLabel htmlFor="onboarding-bio">
                {dictionary.onboardingBioLabel}
              </FieldLabel>
              <Textarea
                id="onboarding-bio"
                name="bio"
                dir="auto"
                className="min-h-28 rounded-lg border-border bg-background px-3 py-3 text-base md:text-sm"
                value={bio}
                maxLength={500}
                rows={4}
                onChange={(event) => {
                  setBio(event.target.value)
                  setSubmission("idle")
                }}
              />
              <FieldDescription>
                {dictionary.onboardingBioDescription}
              </FieldDescription>
            </Field>

            <div className="border-t pt-5">
              <p className="text-sm font-medium">
                {dictionary.onboardingLocaleLabel}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {initial.locale === "ar"
                  ? dictionary.localeArabicLabel
                  : dictionary.localeEnglishLabel}
              </p>
            </div>
          </FieldGroup>
        ) : null}

        {step === 2 ? (
          <FieldSet
            data-invalid={showIntentError ? true : undefined}
            className="gap-3"
          >
            <FieldLegend className="sr-only">
              {dictionary.onboardingPreferencesLegend}
            </FieldLegend>
            <FieldGroup data-slot="checkbox-group" className="gap-3">
              {ONBOARDING_INTENTS.map((intent) => {
                const option = intentCopy(intent, dictionary)
                const id = `onboarding-intent-${intent}`
                const checked = intents.includes(intent)
                return (
                  <FieldLabel
                    key={intent}
                    htmlFor={id}
                    className="rounded-lg border-border transition-colors hover:border-foreground/25 has-data-checked:border-primary has-data-checked:bg-primary/5 *:data-[slot=field]:p-4"
                  >
                    <Field orientation="horizontal" className="items-center">
                      <Checkbox
                        id={id}
                        checked={checked}
                        onCheckedChange={(next) =>
                          selectIntent(intent, next === true)
                        }
                      />
                      <FieldContent>
                        <FieldTitle className="text-sm/normal">
                          {option}
                        </FieldTitle>
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                )
              })}
            </FieldGroup>
            {showIntentError ? (
              <FieldError>
                {dictionary.onboardingPreferencesRequired}
              </FieldError>
            ) : null}
          </FieldSet>
        ) : null}

        {step === 3 ? (
          <div className="space-y-6">
            <dl className="divide-y divide-border border-y">
              <div className="grid gap-1 py-4 sm:grid-cols-[9rem_1fr] sm:gap-6">
                <dt className="text-sm text-muted-foreground">
                  {dictionary.onboardingDisplayNameLabel}
                </dt>
                <dd className="text-sm font-medium" dir="auto">
                  {displayName.trim()}
                </dd>
              </div>
              <div className="grid gap-1 py-4 sm:grid-cols-[9rem_1fr] sm:gap-6">
                <dt className="text-sm text-muted-foreground">
                  {dictionary.onboardingReviewPreferencesLabel}
                </dt>
                <dd className="text-sm">
                  {intents
                    .map((intent) => intentCopy(intent, dictionary))
                    .join(locale === "ar" ? "، " : ", ")}
                </dd>
              </div>
              <div className="grid gap-1 py-4 sm:grid-cols-[9rem_1fr] sm:gap-6">
                <dt className="text-sm text-muted-foreground">
                  {dictionary.onboardingBioLabel}
                </dt>
                <dd
                  className="text-sm whitespace-pre-wrap"
                  dir={bio.trim() ? "auto" : undefined}
                >
                  {bio.trim() || dictionary.onboardingReviewNoBio}
                </dd>
              </div>
            </dl>
            {submissionMessage ? (
              <Alert variant="destructive">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>{dictionary.onboardingErrorTitle}</AlertTitle>
                <AlertDescription>{submissionMessage}</AlertDescription>
              </Alert>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-10 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        {step > 1 ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="min-h-11 w-full px-5 text-sm sm:w-auto"
            disabled={submission === "submitting"}
            onClick={() => {
              setSubmission("idle")
              setStep(step === 3 ? 2 : 1)
            }}
          >
            <BackIcon aria-hidden="true" data-icon="inline-start" />
            {dictionary.onboardingBack}
          </Button>
        ) : (
          <span aria-hidden="true" />
        )}

        {step === 1 ? (
          <Button
            type="button"
            size="lg"
            className="min-h-11 w-full px-5 text-sm sm:ms-auto sm:w-auto"
            onClick={continueFromProfile}
          >
            {dictionary.onboardingContinue}
            <ForwardIcon aria-hidden="true" data-icon="inline-end" />
          </Button>
        ) : step === 2 ? (
          <Button
            type="button"
            size="lg"
            className="min-h-11 w-full px-5 text-sm sm:w-auto"
            onClick={continueFromPreferences}
          >
            {dictionary.onboardingContinue}
            <ForwardIcon aria-hidden="true" data-icon="inline-end" />
          </Button>
        ) : (
          <Button
            type="button"
            size="lg"
            className="min-h-11 w-full px-5 text-sm sm:w-auto"
            disabled={submission === "submitting"}
            onClick={finishRegistration}
          >
            {submission === "submitting"
              ? dictionary.onboardingFinishing
              : dictionary.onboardingFinish}
            <ForwardIcon aria-hidden="true" data-icon="inline-end" />
          </Button>
        )}
      </div>
    </section>
  )
}
