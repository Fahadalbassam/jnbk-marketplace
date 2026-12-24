"use client"

import * as React from "react"

import {
  mutateThenRefresh,
  putProviderBackground,
} from "@/components/jnbk/providers/onboarding/api-client"
import { resolveMutationFlow } from "@/components/jnbk/providers/onboarding/mutation-outcome"
import {
  ProviderOnboardingActionRow,
  type ProviderOnboardingSharedProps,
} from "@/components/jnbk/providers/onboarding/provider-onboarding-shared"
import { ProviderOnboardingSaveErrorAlert } from "@/components/jnbk/providers/onboarding/provider-onboarding-save-error"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type {
  CredentialEntry,
  EducationEntry,
  WorkExperienceEntry,
} from "@/lib/domain/providers/types"
import type { ProviderOnboardingPortfolioItem } from "@/lib/providers/onboarding/private-projection"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

const MAX_ENTRIES = 5

type BackgroundFormState = Readonly<{
  workExperience: WorkExperienceEntry[]
  education: EducationEntry[]
  credentials: CredentialEntry[]
  portfolio: ProviderOnboardingPortfolioItem[]
}>

function fromProjection(projection: ProviderOnboardingV1): BackgroundFormState {
  return Object.freeze({
    workExperience: [...projection.background.workExperience],
    education: [...projection.background.education],
    credentials: [...projection.background.credentials],
    portfolio: [...projection.background.portfolio],
  })
}

function isBackgroundDirty(
  current: BackgroundFormState,
  projection: ProviderOnboardingV1
): boolean {
  const saved = fromProjection(projection)
  return JSON.stringify(current) !== JSON.stringify(saved)
}

export function ProviderOnboardingBackgroundSection({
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
  const [form, setForm] = React.useState<BackgroundFormState>(() =>
    fromProjection(projection)
  )
  const [submittingLocal, setSubmittingLocal] = React.useState(false)
  const [saveError, setSaveError] = React.useState(false)

  const dirty = isBackgroundDirty(form, projection)

  async function saveBackground() {
    if (projection.profileVersion === null) return false
    setSubmittingLocal(true)
    setSaveError(false)
    const flow = await resolveMutationFlow(() =>
      mutateThenRefresh(() =>
        putProviderBackground(
          Object.freeze({
            expectedVersion: projection.profileVersion,
            workExperience: form.workExperience,
            education: form.education,
            credentials: form.credentials,
            portfolio: form.portfolio.map((item) =>
              Object.freeze({
                title: item.title,
                description: item.description,
                showcasePublicly: item.showcasePublicly,
              })
            ),
          })
        )
      )
    )
    setSubmittingLocal(false)

    if (flow.kind === "success") {
      onProjectionChange(flow.projection)
      return true
    }
    if (flow.kind === "version_conflict_loaded") {
      onProjectionChange(flow.projection)
      onVersionConflictLoaded()
      return false
    }
    if (flow.kind === "refresh_failed") {
      onRefreshFailure()
      return false
    }
    setSaveError(true)
    return false
  }

  async function handleSave() {
    if (submitting || submittingLocal) return
    if (!dirty) {
      onContinue()
      return
    }
    const saved = await saveBackground()
    if (saved) onContinue()
  }

  function handleSkip() {
    if (submitting || submittingLocal) return
    onContinue()
  }

  return (
    <>
      {saveError ? <ProviderOnboardingSaveErrorAlert dictionary={dictionary} /> : null}
      <p className="mb-6 text-sm text-muted-foreground">
        {dictionary.providerOnboardingBackgroundDescription}
      </p>

      <FieldGroup className="gap-8">
        <section className="space-y-4 border-t pt-6">
          <h2 className="text-base font-medium">
            {dictionary.providerOnboardingWorkExperienceTitle}
          </h2>
          {form.workExperience.map((entry, index) => (
            <div key={`experience-${index}`} className="grid gap-3 border-b pb-4">
              <Field>
                <FieldLabel>{dictionary.providerOnboardingExperienceTitleLabel}</FieldLabel>
                <Input dir="auto" value={entry.title} maxLength={128} onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    workExperience: current.workExperience.map((item, i) =>
                      i === index ? { ...item, title: event.target.value } : item
                    ),
                  }))
                }} />
              </Field>
              <Field>
                <FieldLabel>{dictionary.providerOnboardingExperienceOrganizationLabel}</FieldLabel>
                <Input dir="auto" value={entry.organization} maxLength={512} onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    workExperience: current.workExperience.map((item, i) =>
                      i === index ? { ...item, organization: event.target.value } : item
                    ),
                  }))
                }} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>{dictionary.providerOnboardingExperienceStartYearLabel}</FieldLabel>
                  <Input type="number" value={entry.startYear} onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      workExperience: current.workExperience.map((item, i) =>
                        i === index
                          ? { ...item, startYear: Number(event.target.value) }
                          : item
                      ),
                    }))
                  }} />
                </Field>
                <Field>
                  <FieldLabel>{dictionary.providerOnboardingExperienceEndYearLabel}</FieldLabel>
                  <Input type="number" value={entry.endYear ?? ""} onChange={(event) => {
                    const value = event.target.value
                    setForm((current) => ({
                      ...current,
                      workExperience: current.workExperience.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              endYear: value.length > 0 ? Number(value) : undefined,
                            }
                          : item
                      ),
                    }))
                  }} />
                </Field>
              </div>
              <Button type="button" variant="outline" className="min-h-11 w-fit" onClick={() => {
                setForm((current) => ({
                  ...current,
                  workExperience: current.workExperience.filter((_, i) => i !== index),
                }))
              }}>
                {dictionary.providerOnboardingRemove}
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" className="min-h-11" disabled={form.workExperience.length >= MAX_ENTRIES} onClick={() => {
            setForm((current) => ({
              ...current,
              workExperience: [
                ...current.workExperience,
                { title: "", organization: "", startYear: new Date().getFullYear() },
              ],
            }))
          }}>
            {dictionary.providerOnboardingAddExperience}
          </Button>
        </section>

        <section className="space-y-4 border-t pt-6">
          <h2 className="text-base font-medium">{dictionary.providerOnboardingEducationTitle}</h2>
          {form.education.map((entry, index) => (
            <div key={`education-${index}`} className="grid gap-3 border-b pb-4">
              <Field>
                <FieldLabel>{dictionary.providerOnboardingEducationInstitutionLabel}</FieldLabel>
                <Input dir="auto" value={entry.institution} maxLength={512} onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    education: current.education.map((item, i) =>
                      i === index ? { ...item, institution: event.target.value } : item
                    ),
                  }))
                }} />
              </Field>
              <Field>
                <FieldLabel>{dictionary.providerOnboardingEducationDegreeLabel}</FieldLabel>
                <Input dir="auto" value={entry.degree ?? ""} maxLength={128} onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    education: current.education.map((item, i) =>
                      i === index ? { ...item, degree: event.target.value } : item
                    ),
                  }))
                }} />
              </Field>
              <Field>
                <FieldLabel>{dictionary.providerOnboardingEducationYearLabel}</FieldLabel>
                <Input type="number" value={entry.year ?? ""} onChange={(event) => {
                  const value = event.target.value
                  setForm((current) => ({
                    ...current,
                    education: current.education.map((item, i) =>
                      i === index
                        ? { ...item, year: value.length > 0 ? Number(value) : undefined }
                        : item
                    ),
                  }))
                }} />
              </Field>
              <Button type="button" variant="outline" className="min-h-11 w-fit" onClick={() => {
                setForm((current) => ({
                  ...current,
                  education: current.education.filter((_, i) => i !== index),
                }))
              }}>
                {dictionary.providerOnboardingRemove}
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" className="min-h-11" disabled={form.education.length >= MAX_ENTRIES} onClick={() => {
            setForm((current) => ({
              ...current,
              education: [...current.education, { institution: "" }],
            }))
          }}>
            {dictionary.providerOnboardingAddEducation}
          </Button>
        </section>

        <section className="space-y-4 border-t pt-6">
          <h2 className="text-base font-medium">{dictionary.providerOnboardingCredentialsTitle}</h2>
          <FieldDescription>{dictionary.providerOnboardingCredentialTrustDisclaimer}</FieldDescription>
          {form.credentials.map((entry, index) => (
            <div key={`credential-${index}`} className="grid gap-3 border-b pb-4">
              <Field>
                <FieldLabel>{dictionary.providerOnboardingCredentialNameLabel}</FieldLabel>
                <Input dir="auto" value={entry.name} maxLength={128} onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    credentials: current.credentials.map((item, i) =>
                      i === index ? { ...item, name: event.target.value } : item
                    ),
                  }))
                }} />
              </Field>
              <Field>
                <FieldLabel>{dictionary.providerOnboardingCredentialIssuerLabel}</FieldLabel>
                <Input dir="auto" value={entry.issuer ?? ""} maxLength={512} onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    credentials: current.credentials.map((item, i) =>
                      i === index ? { ...item, issuer: event.target.value } : item
                    ),
                  }))
                }} />
              </Field>
              <Field>
                <FieldLabel>{dictionary.providerOnboardingCredentialYearLabel}</FieldLabel>
                <Input type="number" value={entry.year ?? ""} onChange={(event) => {
                  const value = event.target.value
                  setForm((current) => ({
                    ...current,
                    credentials: current.credentials.map((item, i) =>
                      i === index
                        ? { ...item, year: value.length > 0 ? Number(value) : undefined }
                        : item
                    ),
                  }))
                }} />
              </Field>
              <Button type="button" variant="outline" className="min-h-11 w-fit" onClick={() => {
                setForm((current) => ({
                  ...current,
                  credentials: current.credentials.filter((_, i) => i !== index),
                }))
              }}>
                {dictionary.providerOnboardingRemove}
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" className="min-h-11" disabled={form.credentials.length >= MAX_ENTRIES} onClick={() => {
            setForm((current) => ({
              ...current,
              credentials: [...current.credentials, { name: "" }],
            }))
          }}>
            {dictionary.providerOnboardingAddCredential}
          </Button>
        </section>

        <section className="space-y-4 border-t pt-6">
          <h2 className="text-base font-medium">{dictionary.providerOnboardingPortfolioTitle}</h2>
          {form.portfolio.map((entry, index) => (
            <div key={`portfolio-${index}`} className="grid gap-3 border-b pb-4">
              <Field>
                <FieldLabel>{dictionary.providerOnboardingPortfolioItemTitleLabel}</FieldLabel>
                <Input dir="auto" value={entry.title} maxLength={128} onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    portfolio: current.portfolio.map((item, i) =>
                      i === index ? { ...item, title: event.target.value } : item
                    ),
                  }))
                }} />
              </Field>
              <Field>
                <FieldLabel>{dictionary.providerOnboardingPortfolioDescriptionLabel}</FieldLabel>
                <Textarea dir="auto" value={entry.description ?? ""} maxLength={512} onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    portfolio: current.portfolio.map((item, i) =>
                      i === index ? { ...item, description: event.target.value } : item
                    ),
                  }))
                }} />
              </Field>
              <FieldLabel className="rounded-lg border border-border p-4">
                <div className="flex items-center gap-3">
                  <Checkbox
                    checked={entry.showcasePublicly}
                    onCheckedChange={(next) => {
                      setForm((current) => ({
                        ...current,
                        portfolio: current.portfolio.map((item, i) =>
                          i === index
                            ? { ...item, showcasePublicly: next === true }
                            : item
                        ),
                      }))
                    }}
                  />
                  <span className="text-sm">{dictionary.providerOnboardingPortfolioShowcaseLabel}</span>
                </div>
              </FieldLabel>
              <Button type="button" variant="outline" className="min-h-11 w-fit" onClick={() => {
                setForm((current) => ({
                  ...current,
                  portfolio: current.portfolio.filter((_, i) => i !== index),
                }))
              }}>
                {dictionary.providerOnboardingRemove}
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" className="min-h-11" disabled={form.portfolio.length >= MAX_ENTRIES} onClick={() => {
            setForm((current) => ({
              ...current,
              portfolio: [
                ...current.portfolio,
                { title: "", description: null, showcasePublicly: false },
              ],
            }))
          }}>
            {dictionary.providerOnboardingAddPortfolio}
          </Button>
        </section>
      </FieldGroup>

      <ProviderOnboardingActionRow
        locale={locale}
        dictionary={dictionary}
        showBack
        onBack={onBack}
        secondaryLabel={dictionary.providerOnboardingSkipForNow}
        onSecondary={handleSkip}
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
