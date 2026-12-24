"use client"

import * as React from "react"

import {
  mutateThenRefresh,
  putProviderAvailability,
} from "@/components/jnbk/providers/onboarding/api-client"
import { resolveMutationFlow } from "@/components/jnbk/providers/onboarding/mutation-outcome"
import {
  ProviderOnboardingActionRow,
  type ProviderOnboardingSharedProps,
} from "@/components/jnbk/providers/onboarding/provider-onboarding-shared"
import { ProviderOnboardingSaveErrorAlert } from "@/components/jnbk/providers/onboarding/provider-onboarding-save-error"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

export function ProviderOnboardingAvailabilitySection({
  locale,
  dictionary,
  projection,
  submitting,
  onProjectionChange,
  onContinue,
  onBack,
  onVersionConflictLoaded,
  onRefreshFailure,
}: Readonly<
  Omit<ProviderOnboardingSharedProps, "bootstrap"> & {
    submitting: boolean
    onProjectionChange: (projection: ProviderOnboardingV1) => void
    onContinue: () => void
    onBack: () => void
    onVersionConflictLoaded: () => void
    onRefreshFailure: () => void
  }
>) {
  const [availabilitySummary, setAvailabilitySummary] = React.useState(
    projection.availabilitySummary ?? ""
  )
  const [error, setError] = React.useState<string | null>(null)
  const [submittingLocal, setSubmittingLocal] = React.useState(false)
  const [saveError, setSaveError] = React.useState(false)

  async function handleSave() {
    if (submitting || submittingLocal) return
    if (availabilitySummary.trim().length === 0) {
      setError(dictionary.providerOnboardingAvailabilityRequired)
      return
    }
    if (projection.profileVersion === null) return
    setSubmittingLocal(true)
    setSaveError(false)
    const flow = await resolveMutationFlow(() =>
      mutateThenRefresh(() =>
        putProviderAvailability(
          Object.freeze({
            expectedVersion: projection.profileVersion,
            availabilitySummary: availabilitySummary.trim(),
          })
        )
      )
    )
    setSubmittingLocal(false)

    if (flow.kind === "success") {
      onProjectionChange(flow.projection)
      onContinue()
      return
    }
    if (flow.kind === "version_conflict_loaded") {
      onProjectionChange(flow.projection)
      onVersionConflictLoaded()
      return
    }
    if (flow.kind === "refresh_failed") {
      onRefreshFailure()
      return
    }
    setSaveError(true)
  }

  return (
    <>
      {saveError ? <ProviderOnboardingSaveErrorAlert dictionary={dictionary} /> : null}
      <FieldGroup className="gap-6">
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="provider-availability-summary">
            {dictionary.providerOnboardingAvailabilityTitle}
          </FieldLabel>
          <Textarea
            id="provider-availability-summary"
            dir="auto"
            className="min-h-28 rounded-lg border-border bg-background px-3 py-3 text-base md:text-sm"
            value={availabilitySummary}
            maxLength={256}
            rows={4}
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setAvailabilitySummary(event.target.value)
              setError(null)
            }}
          />
          <FieldDescription>
            {dictionary.providerOnboardingAvailabilityDescription}
          </FieldDescription>
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
      </FieldGroup>

      <ProviderOnboardingActionRow
        locale={locale}
        dictionary={dictionary}
        showBack
        onBack={onBack}
        primaryLabel={
          submittingLocal
            ? dictionary.providerOnboardingSaving
            : dictionary.providerOnboardingSaveAndContinue
        }
        primaryDisabled={submitting || submittingLocal}
        onPrimary={handleSave}
      />
    </>
  )
}
