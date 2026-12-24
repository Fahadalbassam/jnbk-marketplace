"use client"

import * as React from "react"

import {
  mutateThenRefresh,
  putProviderProfessionalProfile,
} from "@/components/jnbk/providers/onboarding/api-client"
import { resolveMutationFlow } from "@/components/jnbk/providers/onboarding/mutation-outcome"
import {
  ProviderOnboardingActionRow,
  type ProviderOnboardingSharedProps,
} from "@/components/jnbk/providers/onboarding/provider-onboarding-shared"
import { ProviderOnboardingSaveErrorAlert } from "@/components/jnbk/providers/onboarding/provider-onboarding-save-error"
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
import { Textarea } from "@/components/ui/textarea"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

const MAX_SKILLS = 20
const MAX_LANGUAGES = 10

export function ProviderOnboardingProfessionalProfileSection({
  locale,
  dictionary,
  bootstrap,
  projection,
  submitting,
  onProjectionChange,
  onContinue,
  onBack,
  onVersionConflictLoaded,
  onRefreshFailure,
}: Readonly<
  ProviderOnboardingSharedProps & {
    submitting: boolean
    onProjectionChange: (projection: ProviderOnboardingV1) => void
    onContinue: () => void
    onBack: () => void
    onVersionConflictLoaded: () => void
    onRefreshFailure: () => void
  }
>) {
  const applicableSkills = React.useMemo(() => {
    const categories = new Set(projection.workFocus.map((item) => item.categoryKey))
    return bootstrap.skillOptions.filter((skill) =>
      skill.categoryKeys.some((key) => categories.has(key))
    )
  }, [bootstrap.skillOptions, projection.workFocus])

  const [publicTitle, setPublicTitle] = React.useState(
    projection.publicTitle ?? ""
  )
  const [publicSummary, setPublicSummary] = React.useState(
    projection.publicSummary ?? ""
  )
  const [skillIds, setSkillIds] = React.useState<readonly string[]>(
    projection.skills.map((skill) => skill.skillId)
  )
  const [languageCodes, setLanguageCodes] = React.useState<readonly string[]>(
    projection.languages.map((language) => language.code)
  )
  const [skillFilter, setSkillFilter] = React.useState("")
  const [titleError, setTitleError] = React.useState<string | null>(null)
  const [summaryError, setSummaryError] = React.useState<string | null>(null)
  const [skillError, setSkillError] = React.useState<string | null>(null)
  const [languageError, setLanguageError] = React.useState<string | null>(null)
  const [submittingLocal, setSubmittingLocal] = React.useState(false)
  const [saveError, setSaveError] = React.useState(false)

  const filteredSkills = applicableSkills.filter((skill) =>
    skill.label.toLowerCase().includes(skillFilter.trim().toLowerCase())
  )

  function toggleSkill(skillId: string, checked: boolean) {
    setSkillError(null)
    setSkillIds((current) => {
      if (checked) {
        if (current.includes(skillId) || current.length >= MAX_SKILLS) return current
        return [...current, skillId]
      }
      return current.filter((id) => id !== skillId)
    })
  }

  function toggleLanguage(code: string, checked: boolean) {
    setLanguageError(null)
    setLanguageCodes((current) => {
      if (checked) {
        if (current.includes(code) || current.length >= MAX_LANGUAGES) return current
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
    if (!validate() || submitting || submittingLocal) return
    if (projection.profileVersion === null) return
    setSubmittingLocal(true)
    setSaveError(false)
    const flow = await resolveMutationFlow(() =>
      mutateThenRefresh(() =>
        putProviderProfessionalProfile(
          Object.freeze({
            expectedVersion: projection.profileVersion,
            publicTitle: publicTitle.trim(),
            publicSummary: publicSummary.trim(),
            skillIds,
            languageCodes,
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
        <Field data-invalid={titleError ? true : undefined}>
          <FieldLabel htmlFor="provider-public-title">
            {dictionary.providerOnboardingPublicTitleLabel}
          </FieldLabel>
          <Input
            id="provider-public-title"
            dir="auto"
            className="h-12 rounded-lg border-border bg-background px-3 text-base md:text-sm"
            value={publicTitle}
            maxLength={128}
            aria-invalid={titleError ? true : undefined}
            onChange={(event) => {
              setPublicTitle(event.target.value)
              setTitleError(null)
            }}
          />
          {titleError ? <FieldError>{titleError}</FieldError> : null}
        </Field>

        <Field data-invalid={summaryError ? true : undefined}>
          <FieldLabel htmlFor="provider-public-summary">
            {dictionary.providerOnboardingPublicSummaryLabel}
          </FieldLabel>
          <Textarea
            id="provider-public-summary"
            dir="auto"
            className="min-h-28 rounded-lg border-border bg-background px-3 py-3 text-base md:text-sm"
            value={publicSummary}
            maxLength={512}
            rows={4}
            aria-invalid={summaryError ? true : undefined}
            onChange={(event) => {
              setPublicSummary(event.target.value)
              setSummaryError(null)
            }}
          />
          {summaryError ? <FieldError>{summaryError}</FieldError> : null}
        </Field>

        <FieldSet data-invalid={skillError ? true : undefined} className="gap-3">
          <FieldLegend>{dictionary.providerOnboardingSkillsLabel}</FieldLegend>
          <FieldDescription>{dictionary.providerOnboardingSkillsDescription}</FieldDescription>
          <Input
            aria-label={dictionary.providerOnboardingSkillsSearch}
            placeholder={dictionary.providerOnboardingSkillsSearch}
            value={skillFilter}
            onChange={(event) => setSkillFilter(event.target.value)}
            className="h-12 rounded-lg border-border bg-background px-3 text-base md:text-sm"
          />
          <FieldGroup data-slot="checkbox-group" className="max-h-64 gap-3 overflow-y-auto">
            {filteredSkills.map((skill) => {
              const id = `provider-skill-${skill.skillId}`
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
                      <FieldTitle className="text-sm/normal">{skill.label}</FieldTitle>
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
              const id = `provider-language-${language.code}`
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
