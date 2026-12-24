"use client"

import * as React from "react"
import { CircleAlert, CircleCheck } from "lucide-react"

import {
  mutateThenRefreshActive,
  putActiveProviderAvailability,
  putActiveProviderBackground,
  putActiveProviderProfessionalProfile,
} from "@/components/jnbk/providers/profile/api-client"
import { resolveActiveProfileMutationFlow } from "@/components/jnbk/providers/profile/mutation-outcome"
import { ProviderOnboardingSaveErrorAlert } from "@/components/jnbk/providers/onboarding/provider-onboarding-save-error"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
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
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type {
  CredentialEntry,
  EducationEntry,
  WorkExperienceEntry,
} from "@/lib/domain/providers/types"
import type { Locale } from "@/lib/i18n/locales"
import type { ProviderOnboardingPortfolioItem } from "@/lib/providers/onboarding/private-projection"
import type { ProviderActiveProfileEditorCopy } from "@/lib/providers/profile/presentation"
import type { ProviderActiveProfilePresentationBootstrap } from "@/lib/providers/profile/presentation-bootstrap"
import type { ProviderActiveProfileEditorV1 } from "@/lib/providers/profile/private-projection"

type SectionSaveState = "idle" | "saving" | "saved" | "error" | "conflict"

const MAX_SKILLS = 20
const MAX_LANGUAGES = 10
const MAX_BACKGROUND_ENTRIES = 5

type BackgroundFormState = Readonly<{
  workExperience: WorkExperienceEntry[]
  education: EducationEntry[]
  credentials: CredentialEntry[]
  portfolio: ProviderOnboardingPortfolioItem[]
}>

function fromEditorBackground(
  editor: ProviderActiveProfileEditorV1
): BackgroundFormState {
  return Object.freeze({
    workExperience: [...editor.background.workExperience],
    education: [...editor.background.education],
    credentials: [...editor.background.credentials],
    portfolio: [...editor.background.portfolio],
  })
}

function SectionStatusAlert({
  saveState,
  dictionary,
}: Readonly<{
  saveState: SectionSaveState
  dictionary: ProviderActiveProfileEditorCopy
}>) {
  const statusCopy: Partial<Record<SectionSaveState, string>> = {
    saving: dictionary.accountProfileSaving,
    saved: dictionary.accountProfileSaved,
    error: dictionary.accountProfileSaveError,
    conflict: dictionary.providerOnboardingVersionConflict,
  }
  const message = statusCopy[saveState]
  if (!message) return null
  const StatusIcon = saveState === "saved" ? CircleCheck : CircleAlert
  return (
    <Alert
      variant={
        saveState === "error" || saveState === "conflict"
          ? "destructive"
          : "default"
      }
      aria-live="polite"
    >
      <StatusIcon aria-hidden="true" />
      <AlertTitle>{message}</AlertTitle>
      {saveState === "conflict" ? (
        <AlertDescription>
          {dictionary.providerOnboardingVersionConflict}
        </AlertDescription>
      ) : null}
    </Alert>
  )
}

function ProviderWorkFocusReadOnly({
  editor,
  dictionary,
}: Readonly<{
  editor: ProviderActiveProfileEditorV1
  dictionary: ProviderActiveProfileEditorCopy
}>) {
  const providerTypeLabel =
    editor.providerType === "business"
      ? dictionary.providerOnboardingProviderTypeBusiness
      : editor.providerType === "individual"
        ? dictionary.providerOnboardingProviderTypeIndividual
        : "—"
  const deliveryModeLabel =
    editor.deliveryMode === "remote"
      ? dictionary.providerOnboardingDeliveryModeRemote
      : (editor.deliveryMode ?? "—")

  return (
    <WorkspaceCard
      className="overflow-hidden"
      data-provider-profile-work-focus=""
    >
      <CardHeader className="border-b border-[var(--marketplace-border)]">
        <CardTitle className="text-base" role="heading" aria-level={3}>
          {dictionary.providerOnboardingWorkFocusTitle}
        </CardTitle>
        <CardDescription>
          {dictionary.profileCenterProviderWorkFocusDeferred}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1">
            <span className="text-xs text-[var(--marketplace-muted-foreground)]">
              {dictionary.providerOnboardingReviewProviderType}
            </span>
            <span className="text-sm">{providerTypeLabel}</span>
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-[var(--marketplace-muted-foreground)]">
              {dictionary.providerOnboardingReviewDeliveryMode}
            </span>
            <span className="text-sm">{deliveryModeLabel}</span>
          </div>
        </div>
        <div className="grid gap-2">
          <span className="text-xs text-[var(--marketplace-muted-foreground)]">
            {dictionary.providerOnboardingReviewCategories}
          </span>
          {editor.workFocus.length === 0 ? (
            <span className="text-sm">—</span>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {editor.workFocus.map((category) => (
                <li key={category.categoryKey}>
                  <Badge variant="secondary" className="font-normal">
                    {category.label}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
        {editor.serviceTypeRequirements.length > 0 ? (
          <div className="grid gap-3">
            <span className="text-xs text-[var(--marketplace-muted-foreground)]">
              {dictionary.providerOnboardingReviewServiceTypes}
            </span>
            {editor.serviceTypeRequirements.map((requirement) => (
              <div key={requirement.categoryKey} className="grid gap-1">
                <span className="text-sm font-medium">
                  {requirement.groupLabel ?? requirement.categoryKey}
                </span>
                <span className="text-sm text-[var(--marketplace-muted-foreground)]">
                  {requirement.selectedValueKeys.length === 0
                    ? "—"
                    : requirement.allowedValues
                        .filter((value) =>
                          requirement.selectedValueKeys.includes(value.valueKey)
                        )
                        .map((value) => value.label)
                        .join(", ")}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </WorkspaceCard>
  )
}

function ProviderProfessionalProfileSection({
  editor,
  bootstrap,
  dictionary,
  onEditorChange,
}: Readonly<{
  editor: ProviderActiveProfileEditorV1
  bootstrap: ProviderActiveProfilePresentationBootstrap
  dictionary: ProviderActiveProfileEditorCopy
  onEditorChange: (editor: ProviderActiveProfileEditorV1) => void
}>) {
  const applicableSkills = React.useMemo(() => {
    const categories = new Set(editor.workFocus.map((item) => item.categoryKey))
    return bootstrap.skillOptions.filter((skill) =>
      skill.categoryKeys.some((key) => categories.has(key))
    )
  }, [bootstrap.skillOptions, editor.workFocus])

  const [publicTitle, setPublicTitle] = React.useState(editor.publicTitle ?? "")
  const [publicSummary, setPublicSummary] = React.useState(
    editor.publicSummary ?? ""
  )
  const [skillIds, setSkillIds] = React.useState<readonly string[]>(
    editor.skills.map((skill) => skill.skillId)
  )
  const [languageCodes, setLanguageCodes] = React.useState<readonly string[]>(
    editor.languages.map((language) => language.code)
  )
  const [skillFilter, setSkillFilter] = React.useState("")
  const [titleError, setTitleError] = React.useState<string | null>(null)
  const [summaryError, setSummaryError] = React.useState<string | null>(null)
  const [skillError, setSkillError] = React.useState<string | null>(null)
  const [languageError, setLanguageError] = React.useState<string | null>(null)
  const [saveState, setSaveState] = React.useState<SectionSaveState>("idle")

  const filteredSkills = applicableSkills.filter((skill) =>
    skill.label.toLowerCase().includes(skillFilter.trim().toLowerCase())
  )

  function toggleSkill(skillId: string, checked: boolean) {
    setSkillError(null)
    setSaveState("idle")
    setSkillIds((current) => {
      if (checked) {
        if (current.includes(skillId) || current.length >= MAX_SKILLS) {
          return current
        }
        return [...current, skillId]
      }
      return current.filter((id) => id !== skillId)
    })
  }

  function toggleLanguage(code: string, checked: boolean) {
    setLanguageError(null)
    setSaveState("idle")
    setLanguageCodes((current) => {
      if (checked) {
        if (current.includes(code) || current.length >= MAX_LANGUAGES) {
          return current
        }
        return [...current, code]
      }
      return current.filter((value) => value !== code)
    })
  }

  function validate(): boolean {
    let valid = true
    if (publicTitle.trim().length === 0) {
      setTitleError(dictionary.providerOnboardingPublicTitleRequired)
      valid = false
    } else {
      setTitleError(null)
    }
    if (publicSummary.trim().length === 0) {
      setSummaryError(dictionary.providerOnboardingPublicSummaryRequired)
      valid = false
    } else {
      setSummaryError(null)
    }
    if (skillIds.length === 0) {
      setSkillError(dictionary.providerOnboardingSkillsRequired)
      valid = false
    } else {
      setSkillError(null)
    }
    if (languageCodes.length === 0) {
      setLanguageError(dictionary.providerOnboardingLanguagesRequired)
      valid = false
    } else {
      setLanguageError(null)
    }
    return valid
  }

  async function handleSave() {
    if (!validate() || saveState === "saving") return
    setSaveState("saving")
    const flow = await resolveActiveProfileMutationFlow(() =>
      mutateThenRefreshActive(() =>
        putActiveProviderProfessionalProfile(
          Object.freeze({
            expectedVersion: editor.profileVersion,
            publicTitle: publicTitle.trim(),
            publicSummary: publicSummary.trim(),
            skillIds,
            languageCodes,
          })
        )
      )
    )

    if (flow.kind === "success") {
      onEditorChange(flow.editor)
      setSaveState("saved")
      return
    }
    if (flow.kind === "version_conflict_loaded") {
      onEditorChange(flow.editor)
      setPublicTitle(flow.editor.publicTitle ?? "")
      setPublicSummary(flow.editor.publicSummary ?? "")
      setSkillIds(flow.editor.skills.map((skill) => skill.skillId))
      setLanguageCodes(flow.editor.languages.map((language) => language.code))
      setSaveState("conflict")
      return
    }
    setSaveState(flow.kind === "refresh_failed" ? "error" : "error")
  }

  const isDirty =
    publicTitle !== (editor.publicTitle ?? "") ||
    publicSummary !== (editor.publicSummary ?? "") ||
    JSON.stringify(skillIds) !==
      JSON.stringify(editor.skills.map((skill) => skill.skillId)) ||
    JSON.stringify(languageCodes) !==
      JSON.stringify(editor.languages.map((language) => language.code))

  return (
    <WorkspaceCard
      className="overflow-hidden"
      data-provider-profile-professional=""
    >
      <CardHeader className="border-b border-[var(--marketplace-border)]">
        <CardTitle className="text-base" role="heading" aria-level={3}>
          {dictionary.providerOnboardingProfessionalProfileTitle}
        </CardTitle>
        <CardDescription>
          {dictionary.providerOnboardingProfessionalProfileDescription}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 pt-6">
        <FieldGroup className="gap-6">
          <Field data-invalid={titleError ? true : undefined}>
            <FieldLabel htmlFor="active-provider-public-title">
              {dictionary.providerOnboardingPublicTitleLabel}
            </FieldLabel>
            <Input
              id="active-provider-public-title"
              dir="auto"
              value={publicTitle}
              maxLength={128}
              aria-invalid={titleError ? true : undefined}
              onChange={(event) => {
                setPublicTitle(event.target.value)
                setTitleError(null)
                setSaveState("idle")
              }}
            />
            {titleError ? <FieldError>{titleError}</FieldError> : null}
          </Field>

          <Field data-invalid={summaryError ? true : undefined}>
            <FieldLabel htmlFor="active-provider-public-summary">
              {dictionary.providerOnboardingPublicSummaryLabel}
            </FieldLabel>
            <Textarea
              id="active-provider-public-summary"
              dir="auto"
              value={publicSummary}
              maxLength={512}
              rows={4}
              aria-invalid={summaryError ? true : undefined}
              onChange={(event) => {
                setPublicSummary(event.target.value)
                setSummaryError(null)
                setSaveState("idle")
              }}
            />
            {summaryError ? <FieldError>{summaryError}</FieldError> : null}
          </Field>

          <FieldSet data-invalid={skillError ? true : undefined} className="gap-3">
            <FieldLegend>{dictionary.providerOnboardingSkillsLabel}</FieldLegend>
            <FieldDescription>
              {dictionary.providerOnboardingSkillsDescription}
            </FieldDescription>
            <Input
              aria-label={dictionary.providerOnboardingSkillsSearch}
              placeholder={dictionary.providerOnboardingSkillsSearch}
              value={skillFilter}
              onChange={(event) => setSkillFilter(event.target.value)}
            />
            <FieldGroup
              data-slot="checkbox-group"
              className="max-h-64 gap-3 overflow-y-auto"
            >
              {filteredSkills.map((skill) => {
                const id = `active-provider-skill-${skill.skillId}`
                const checked = skillIds.includes(skill.skillId)
                return (
                  <FieldLabel
                    key={skill.skillId}
                    htmlFor={id}
                    className="rounded-lg border-border transition-colors hover:border-foreground/25 has-data-checked:border-primary has-data-checked:bg-primary/5 *:data-[slot=field]:p-4"
                  >
                    <Field orientation="horizontal" className="items-center">
                      <Checkbox
                        id={id}
                        checked={checked}
                        onCheckedChange={(next) =>
                          toggleSkill(skill.skillId, next === true)
                        }
                      />
                      <FieldContent>
                        <FieldTitle className="text-sm/normal">
                          {skill.label}
                        </FieldTitle>
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                )
              })}
            </FieldGroup>
            {skillError ? <FieldError>{skillError}</FieldError> : null}
          </FieldSet>

          <FieldSet
            data-invalid={languageError ? true : undefined}
            className="gap-3"
          >
            <FieldLegend>{dictionary.providerOnboardingLanguagesLabel}</FieldLegend>
            <FieldDescription>
              {dictionary.providerOnboardingLanguagesDescription}
            </FieldDescription>
            <FieldGroup data-slot="checkbox-group" className="gap-3">
              {bootstrap.languageOptions.map((language) => {
                const id = `active-provider-language-${language.code}`
                const checked = languageCodes.includes(language.code)
                return (
                  <FieldLabel
                    key={language.code}
                    htmlFor={id}
                    className="rounded-lg border-border transition-colors hover:border-foreground/25 has-data-checked:border-primary has-data-checked:bg-primary/5 *:data-[slot=field]:p-4"
                  >
                    <Field orientation="horizontal" className="items-center">
                      <Checkbox
                        id={id}
                        checked={checked}
                        onCheckedChange={(next) =>
                          toggleLanguage(language.code, next === true)
                        }
                      />
                      <FieldContent>
                        <FieldTitle className="text-sm/normal">
                          {language.label}
                        </FieldTitle>
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                )
              })}
            </FieldGroup>
            {languageError ? <FieldError>{languageError}</FieldError> : null}
          </FieldSet>
        </FieldGroup>

        <SectionStatusAlert saveState={saveState} dictionary={dictionary} />

        <Button
          type="button"
          className="marketplace-primary-action min-h-11 rounded-[4px]"
          disabled={saveState === "saving" || !isDirty}
          onClick={handleSave}
        >
          {saveState === "saving"
            ? dictionary.accountProfileSaving
            : dictionary.accountProfileSave}
        </Button>
      </CardContent>
    </WorkspaceCard>
  )
}

function ProviderAvailabilitySection({
  editor,
  dictionary,
  onEditorChange,
}: Readonly<{
  editor: ProviderActiveProfileEditorV1
  dictionary: ProviderActiveProfileEditorCopy
  onEditorChange: (editor: ProviderActiveProfileEditorV1) => void
}>) {
  const [availabilitySummary, setAvailabilitySummary] = React.useState(
    editor.availabilitySummary ?? ""
  )
  const [error, setError] = React.useState<string | null>(null)
  const [saveState, setSaveState] = React.useState<SectionSaveState>("idle")

  async function handleSave() {
    if (saveState === "saving") return
    if (availabilitySummary.trim().length === 0) {
      setError(dictionary.providerOnboardingAvailabilityRequired)
      return
    }
    setSaveState("saving")
    const flow = await resolveActiveProfileMutationFlow(() =>
      mutateThenRefreshActive(() =>
        putActiveProviderAvailability(
          Object.freeze({
            expectedVersion: editor.profileVersion,
            availabilitySummary: availabilitySummary.trim(),
          })
        )
      )
    )

    if (flow.kind === "success") {
      onEditorChange(flow.editor)
      setSaveState("saved")
      return
    }
    if (flow.kind === "version_conflict_loaded") {
      onEditorChange(flow.editor)
      setAvailabilitySummary(flow.editor.availabilitySummary ?? "")
      setSaveState("conflict")
      return
    }
    setSaveState("error")
  }

  const isDirty = availabilitySummary !== (editor.availabilitySummary ?? "")

  return (
    <WorkspaceCard
      className="overflow-hidden"
      data-provider-profile-availability=""
    >
      <CardHeader className="border-b border-[var(--marketplace-border)]">
        <CardTitle className="text-base" role="heading" aria-level={3}>
          {dictionary.providerOnboardingAvailabilityTitle}
        </CardTitle>
        <CardDescription>
          {dictionary.providerOnboardingAvailabilityDescription}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 pt-6">
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="active-provider-availability-summary">
            {dictionary.providerOnboardingAvailabilityTitle}
          </FieldLabel>
          <Textarea
            id="active-provider-availability-summary"
            dir="auto"
            value={availabilitySummary}
            maxLength={256}
            rows={4}
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setAvailabilitySummary(event.target.value)
              setError(null)
              setSaveState("idle")
            }}
          />
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>

        <SectionStatusAlert saveState={saveState} dictionary={dictionary} />

        <Button
          type="button"
          className="marketplace-primary-action min-h-11 rounded-[4px]"
          disabled={saveState === "saving" || !isDirty}
          onClick={handleSave}
        >
          {saveState === "saving"
            ? dictionary.accountProfileSaving
            : dictionary.accountProfileSave}
        </Button>
      </CardContent>
    </WorkspaceCard>
  )
}

function ProviderBackgroundSection({
  editor,
  dictionary,
  onEditorChange,
}: Readonly<{
  editor: ProviderActiveProfileEditorV1
  dictionary: ProviderActiveProfileEditorCopy
  onEditorChange: (editor: ProviderActiveProfileEditorV1) => void
}>) {
  const [form, setForm] = React.useState<BackgroundFormState>(() =>
    fromEditorBackground(editor)
  )
  const [saveState, setSaveState] = React.useState<SectionSaveState>("idle")
  const [saveError, setSaveError] = React.useState(false)

  const saved = fromEditorBackground(editor)
  const isDirty = JSON.stringify(form) !== JSON.stringify(saved)

  async function handleSave() {
    if (saveState === "saving") return
    setSaveState("saving")
    setSaveError(false)
    const flow = await resolveActiveProfileMutationFlow(() =>
      mutateThenRefreshActive(() =>
        putActiveProviderBackground(
          Object.freeze({
            expectedVersion: editor.profileVersion,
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

    if (flow.kind === "success") {
      onEditorChange(flow.editor)
      setSaveState("saved")
      return
    }
    if (flow.kind === "version_conflict_loaded") {
      onEditorChange(flow.editor)
      setForm(fromEditorBackground(flow.editor))
      setSaveState("conflict")
      return
    }
    setSaveError(true)
    setSaveState("error")
  }

  return (
    <WorkspaceCard
      className="overflow-hidden"
      data-provider-profile-background=""
    >
      <CardHeader className="border-b border-[var(--marketplace-border)]">
        <CardTitle className="text-base" role="heading" aria-level={3}>
          {dictionary.providerOnboardingBackgroundTitle}
        </CardTitle>
        <CardDescription>
          {dictionary.providerOnboardingBackgroundDescription}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8 pt-6">
        {saveError ? (
          <ProviderOnboardingSaveErrorAlert dictionary={dictionary} />
        ) : null}

        <section className="space-y-4 border-t border-[var(--marketplace-border)] pt-6 first:border-t-0 first:pt-0">
          <h4 className="text-sm font-medium">
            {dictionary.providerOnboardingWorkExperienceTitle}
          </h4>
          {form.workExperience.map((entry, index) => (
            <div
              key={`experience-${index}`}
              className="grid gap-3 border-b border-[var(--marketplace-border)] pb-4"
            >
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingExperienceTitleLabel}
                </FieldLabel>
                <Input
                  dir="auto"
                  value={entry.title}
                  maxLength={128}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      workExperience: current.workExperience.map((item, i) =>
                        i === index ? { ...item, title: event.target.value } : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingExperienceOrganizationLabel}
                </FieldLabel>
                <Input
                  dir="auto"
                  value={entry.organization}
                  maxLength={512}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      workExperience: current.workExperience.map((item, i) =>
                        i === index
                          ? { ...item, organization: event.target.value }
                          : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>
                    {dictionary.providerOnboardingExperienceStartYearLabel}
                  </FieldLabel>
                  <Input
                    type="number"
                    value={entry.startYear}
                    onChange={(event) => {
                      setForm((current) => ({
                        ...current,
                        workExperience: current.workExperience.map((item, i) =>
                          i === index
                            ? { ...item, startYear: Number(event.target.value) }
                            : item
                        ),
                      }))
                      setSaveState("idle")
                    }}
                  />
                </Field>
                <Field>
                  <FieldLabel>
                    {dictionary.providerOnboardingExperienceEndYearLabel}
                  </FieldLabel>
                  <Input
                    type="number"
                    value={entry.endYear ?? ""}
                    onChange={(event) => {
                      const value = event.target.value
                      setForm((current) => ({
                        ...current,
                        workExperience: current.workExperience.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                endYear:
                                  value.length > 0 ? Number(value) : undefined,
                              }
                            : item
                        ),
                      }))
                      setSaveState("idle")
                    }}
                  />
                </Field>
              </div>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-fit"
                onClick={() => {
                  setForm((current) => ({
                    ...current,
                    workExperience: current.workExperience.filter(
                      (_, i) => i !== index
                    ),
                  }))
                  setSaveState("idle")
                }}
              >
                {dictionary.providerOnboardingRemove}
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={form.workExperience.length >= MAX_BACKGROUND_ENTRIES}
            onClick={() => {
              setForm((current) => ({
                ...current,
                workExperience: [
                  ...current.workExperience,
                  {
                    title: "",
                    organization: "",
                    startYear: new Date().getFullYear(),
                  },
                ],
              }))
              setSaveState("idle")
            }}
          >
            {dictionary.providerOnboardingAddExperience}
          </Button>
        </section>

        <section className="space-y-4 border-t border-[var(--marketplace-border)] pt-6">
          <h4 className="text-sm font-medium">
            {dictionary.providerOnboardingEducationTitle}
          </h4>
          {form.education.map((entry, index) => (
            <div
              key={`education-${index}`}
              className="grid gap-3 border-b border-[var(--marketplace-border)] pb-4"
            >
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingEducationInstitutionLabel}
                </FieldLabel>
                <Input
                  dir="auto"
                  value={entry.institution}
                  maxLength={512}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      education: current.education.map((item, i) =>
                        i === index
                          ? { ...item, institution: event.target.value }
                          : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingEducationDegreeLabel}
                </FieldLabel>
                <Input
                  dir="auto"
                  value={entry.degree ?? ""}
                  maxLength={128}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      education: current.education.map((item, i) =>
                        i === index ? { ...item, degree: event.target.value } : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingEducationYearLabel}
                </FieldLabel>
                <Input
                  type="number"
                  value={entry.year ?? ""}
                  onChange={(event) => {
                    const value = event.target.value
                    setForm((current) => ({
                      ...current,
                      education: current.education.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              year: value.length > 0 ? Number(value) : undefined,
                            }
                          : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-fit"
                onClick={() => {
                  setForm((current) => ({
                    ...current,
                    education: current.education.filter((_, i) => i !== index),
                  }))
                  setSaveState("idle")
                }}
              >
                {dictionary.providerOnboardingRemove}
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={form.education.length >= MAX_BACKGROUND_ENTRIES}
            onClick={() => {
              setForm((current) => ({
                ...current,
                education: [...current.education, { institution: "" }],
              }))
              setSaveState("idle")
            }}
          >
            {dictionary.providerOnboardingAddEducation}
          </Button>
        </section>

        <section className="space-y-4 border-t border-[var(--marketplace-border)] pt-6">
          <h4 className="text-sm font-medium">
            {dictionary.providerOnboardingCredentialsTitle}
          </h4>
          <FieldDescription>
            {dictionary.providerOnboardingCredentialTrustDisclaimer}
          </FieldDescription>
          {form.credentials.map((entry, index) => (
            <div
              key={`credential-${index}`}
              className="grid gap-3 border-b border-[var(--marketplace-border)] pb-4"
            >
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingCredentialNameLabel}
                </FieldLabel>
                <Input
                  dir="auto"
                  value={entry.name}
                  maxLength={128}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      credentials: current.credentials.map((item, i) =>
                        i === index ? { ...item, name: event.target.value } : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingCredentialIssuerLabel}
                </FieldLabel>
                <Input
                  dir="auto"
                  value={entry.issuer ?? ""}
                  maxLength={512}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      credentials: current.credentials.map((item, i) =>
                        i === index ? { ...item, issuer: event.target.value } : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingCredentialYearLabel}
                </FieldLabel>
                <Input
                  type="number"
                  value={entry.year ?? ""}
                  onChange={(event) => {
                    const value = event.target.value
                    setForm((current) => ({
                      ...current,
                      credentials: current.credentials.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              year: value.length > 0 ? Number(value) : undefined,
                            }
                          : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-fit"
                onClick={() => {
                  setForm((current) => ({
                    ...current,
                    credentials: current.credentials.filter((_, i) => i !== index),
                  }))
                  setSaveState("idle")
                }}
              >
                {dictionary.providerOnboardingRemove}
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={form.credentials.length >= MAX_BACKGROUND_ENTRIES}
            onClick={() => {
              setForm((current) => ({
                ...current,
                credentials: [...current.credentials, { name: "" }],
              }))
              setSaveState("idle")
            }}
          >
            {dictionary.providerOnboardingAddCredential}
          </Button>
        </section>

        <section className="space-y-4 border-t border-[var(--marketplace-border)] pt-6">
          <h4 className="text-sm font-medium">
            {dictionary.providerOnboardingPortfolioTitle}
          </h4>
          <p className="text-xs text-[var(--marketplace-muted-foreground)]">
            {dictionary.profileCenterProviderPortfolioVisibilityNote}
          </p>
          {form.portfolio.map((entry, index) => (
            <div
              key={`portfolio-${index}`}
              className="grid gap-3 border-b border-[var(--marketplace-border)] pb-4"
            >
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingPortfolioItemTitleLabel}
                </FieldLabel>
                <Input
                  dir="auto"
                  value={entry.title}
                  maxLength={128}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      portfolio: current.portfolio.map((item, i) =>
                        i === index ? { ...item, title: event.target.value } : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Field>
                <FieldLabel>
                  {dictionary.providerOnboardingPortfolioDescriptionLabel}
                </FieldLabel>
                <Textarea
                  dir="auto"
                  value={entry.description ?? ""}
                  maxLength={512}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      portfolio: current.portfolio.map((item, i) =>
                        i === index
                          ? { ...item, description: event.target.value }
                          : item
                      ),
                    }))
                    setSaveState("idle")
                  }}
                />
              </Field>
              <Label className="rounded-lg border border-[var(--marketplace-border)] p-4">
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
                      setSaveState("idle")
                    }}
                  />
                  <span className="text-sm">
                    {dictionary.providerOnboardingPortfolioShowcaseLabel}
                  </span>
                </div>
              </Label>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-fit"
                onClick={() => {
                  setForm((current) => ({
                    ...current,
                    portfolio: current.portfolio.filter((_, i) => i !== index),
                  }))
                  setSaveState("idle")
                }}
              >
                {dictionary.providerOnboardingRemove}
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={form.portfolio.length >= MAX_BACKGROUND_ENTRIES}
            onClick={() => {
              setForm((current) => ({
                ...current,
                portfolio: [
                  ...current.portfolio,
                  { title: "", description: null, showcasePublicly: false },
                ],
              }))
              setSaveState("idle")
            }}
          >
            {dictionary.providerOnboardingAddPortfolio}
          </Button>
        </section>

        <SectionStatusAlert saveState={saveState} dictionary={dictionary} />

        <Button
          type="button"
          className="marketplace-primary-action min-h-11 rounded-[4px]"
          disabled={saveState === "saving" || !isDirty}
          onClick={handleSave}
        >
          {saveState === "saving"
            ? dictionary.accountProfileSaving
            : dictionary.accountProfileSave}
        </Button>
      </CardContent>
    </WorkspaceCard>
  )
}

export function ProviderActiveProfileEditor({
  dictionary,
  bootstrap,
  initialEditor,
}: Readonly<{
  locale: Locale
  dictionary: ProviderActiveProfileEditorCopy
  bootstrap: ProviderActiveProfilePresentationBootstrap
  initialEditor: ProviderActiveProfileEditorV1
}>) {
  const [editor, setEditor] =
    React.useState<ProviderActiveProfileEditorV1>(initialEditor)

  const visibilityLabel = editor.publicVisibility
    ? dictionary.profileCenterProviderVisibilityPublic
    : dictionary.profileCenterProviderVisibilityPrivate

  return (
    <div className="space-y-6" data-provider-active-profile-editor="">
      <div
        className="grid gap-1 rounded-lg border border-[var(--marketplace-border)] p-4"
        data-provider-profile-visibility=""
      >
        <span className="text-xs text-[var(--marketplace-muted-foreground)]">
          {dictionary.profileCenterProfileVisibility}
        </span>
        <span className="text-sm font-medium">{visibilityLabel}</span>
      </div>

      <ProviderWorkFocusReadOnly editor={editor} dictionary={dictionary} />
      <ProviderProfessionalProfileSection
        editor={editor}
        bootstrap={bootstrap}
        dictionary={dictionary}
        onEditorChange={setEditor}
      />
      <ProviderAvailabilitySection
        editor={editor}
        dictionary={dictionary}
        onEditorChange={setEditor}
      />
      <ProviderBackgroundSection
        editor={editor}
        dictionary={dictionary}
        onEditorChange={setEditor}
      />
    </div>
  )
}

export function ProviderActiveProfileUnavailable({
  dictionary,
}: Readonly<{
  dictionary: Pick<
    ProviderActiveProfileEditorCopy,
    | "profileCenterProviderEditorUnavailableTitle"
    | "profileCenterProviderEditorUnavailableDescription"
    | "retry"
  >
}>) {
  return (
    <div
      className="space-y-4 rounded-lg border border-[var(--marketplace-border)] p-6"
      data-provider-profile-unavailable=""
    >
      <h3 className="text-base font-medium">
        {dictionary.profileCenterProviderEditorUnavailableTitle}
      </h3>
      <p className="text-sm text-[var(--marketplace-muted-foreground)]">
        {dictionary.profileCenterProviderEditorUnavailableDescription}
      </p>
      <Button
        type="button"
        variant="outline"
        className="marketplace-secondary-action min-h-11 rounded-[4px]"
        onClick={() => window.location.reload()}
      >
        {dictionary.retry}
      </Button>
    </div>
  )
}
