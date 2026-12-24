"use client"

import * as React from "react"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  mutateThenRefresh,
  putProviderWorkFocus,
} from "@/components/jnbk/providers/onboarding/api-client"
import { resolveMutationFlow } from "@/components/jnbk/providers/onboarding/mutation-outcome"
import {
  ProviderOnboardingActionRow,
  type ProviderOnboardingSharedProps,
} from "@/components/jnbk/providers/onboarding/provider-onboarding-shared"
import { ProviderOnboardingSaveErrorAlert } from "@/components/jnbk/providers/onboarding/provider-onboarding-save-error"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

const MAX_CATEGORIES = 5

type ServiceTypeSelection = Readonly<Record<string, readonly string[]>>

function buildServiceTypeScopes(
  bootstrap: ProviderOnboardingSharedProps["bootstrap"],
  selectedCategories: readonly string[],
  serviceTypeSelection: ServiceTypeSelection
) {
  return selectedCategories.flatMap((categoryKey) => {
    const option = bootstrap.categoryOptions.find(
      (candidate) => candidate.categoryKey === categoryKey
    )
    if (!option?.serviceType.required || !option.serviceType.groupKey) return []
    const valueKeys = serviceTypeSelection[categoryKey] ?? []
    if (valueKeys.length === 0) return []
    return [
      Object.freeze({
        categoryKey,
        groupKey: option.serviceType.groupKey,
        valueKeys,
      }),
    ]
  })
}

function syncWorkFocusFromProjection(
  projection: ProviderOnboardingV1,
  bootstrap: ProviderOnboardingSharedProps["bootstrap"]
) {
  const selectedCategories = projection.workFocus.map((item) => item.categoryKey)
  const serviceTypeSelection: Record<string, string[]> = {}
  for (const requirement of projection.serviceTypeRequirements) {
    if (requirement.selectedValueKeys.length > 0) {
      serviceTypeSelection[requirement.categoryKey] = [
        ...requirement.selectedValueKeys,
      ]
    }
  }
  return Object.freeze({
    providerType: projection.providerType ?? bootstrap.providerTypes[0],
    selectedCategories,
    deliveryMode: projection.deliveryMode ?? bootstrap.deliveryModes[0],
    serviceTypeSelection: Object.freeze(serviceTypeSelection),
  })
}

export function ProviderOnboardingIntro({
  dictionary,
  submitting,
  onStart,
}: Readonly<
  Pick<ProviderOnboardingSharedProps, "dictionary"> & {
    submitting: boolean
    onStart: () => void
  }
>) {
  return (
    <section className="w-full" data-provider-onboarding-intro="">
      <header className="mb-8 space-y-2 text-center sm:mb-9">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          {dictionary.providerOnboardingIntroTitle}
        </h1>
        <p className="mx-auto max-w-xl text-base leading-7 text-muted-foreground">
          {dictionary.providerOnboardingIntroDescription}
        </p>
      </header>
      <ul className="mx-auto max-w-xl list-disc space-y-2 ps-5 text-sm leading-6 text-muted-foreground">
        <li>{dictionary.providerOnboardingIntroBulletWorkFocus}</li>
        <li>{dictionary.providerOnboardingIntroBulletSkills}</li>
        <li>{dictionary.providerOnboardingIntroBulletBackground}</li>
        <li>{dictionary.providerOnboardingIntroBulletAvailability}</li>
        <li>{dictionary.providerOnboardingIntroBulletServerControlled}</li>
      </ul>
      <div className="mt-10 flex justify-center">
        <Button
          type="button"
          size="lg"
          className="min-h-11 w-full px-5 text-sm sm:w-auto"
          disabled={submitting}
          onClick={onStart}
        >
          {submitting
            ? dictionary.providerOnboardingStarting
            : dictionary.providerOnboardingStart}
        </Button>
      </div>
    </section>
  )
}

export function ProviderOnboardingWorkFocusSection({
  locale,
  dictionary,
  bootstrap,
  projection,
  submitting,
  onProjectionChange,
  onContinue,
  onVersionConflictLoaded,
  onRefreshFailure,
}: Readonly<
  ProviderOnboardingSharedProps & {
    submitting: boolean
    onProjectionChange: (projection: ProviderOnboardingV1) => void
    onContinue: () => void
    onVersionConflictLoaded: () => void
    onRefreshFailure: () => void
  }
>) {
  const initial = React.useMemo(
    () => syncWorkFocusFromProjection(projection, bootstrap),
    [projection, bootstrap]
  )
  const [providerType, setProviderType] = React.useState(initial.providerType)
  const [selectedCategories, setSelectedCategories] = React.useState<
    readonly string[]
  >(initial.selectedCategories)
  const [deliveryMode, setDeliveryMode] = React.useState(initial.deliveryMode)
  const [serviceTypeSelection, setServiceTypeSelection] =
    React.useState<ServiceTypeSelection>(initial.serviceTypeSelection)
  const [categoryError, setCategoryError] = React.useState<string | null>(null)
  const [serviceTypeError, setServiceTypeError] = React.useState<string | null>(
    null
  )
  const [submittingLocal, setSubmittingLocal] = React.useState(false)
  const [consistencyOpen, setConsistencyOpen] = React.useState(false)
  const [confirmSkillRemoval, setConfirmSkillRemoval] = React.useState(false)
  const [confirmServiceTypeRemoval, setConfirmServiceTypeRemoval] =
    React.useState(false)
  const pendingBodyRef = React.useRef<Record<string, unknown> | null>(null)
  const [saveError, setSaveError] = React.useState(false)

  function toggleCategory(categoryKey: string, checked: boolean) {
    setCategoryError(null)
    setSelectedCategories((current) => {
      if (checked) {
        if (current.includes(categoryKey)) return current
        if (current.length >= MAX_CATEGORIES) {
          setCategoryError(dictionary.providerOnboardingCategoriesTooMany)
          return current
        }
        return [...current, categoryKey]
      }
      const next = current.filter((key) => key !== categoryKey)
      setServiceTypeSelection((selection) => {
        const next = { ...selection }
        delete next[categoryKey]
        return next
      })
      return next
    })
  }

  function toggleServiceTypeValue(
    categoryKey: string,
    valueKey: string,
    checked: boolean
  ) {
    setServiceTypeError(null)
    setServiceTypeSelection((current) => {
      const existing = current[categoryKey] ?? []
      const nextValues = checked
        ? existing.includes(valueKey)
          ? existing
          : [...existing, valueKey]
        : existing.filter((key) => key !== valueKey)
      return Object.freeze({ ...current, [categoryKey]: nextValues })
    })
  }

  function validate(): boolean {
    if (selectedCategories.length === 0) {
      setCategoryError(dictionary.providerOnboardingCategoriesRequired)
      return false
    }
    if (selectedCategories.length > MAX_CATEGORIES) {
      setCategoryError(dictionary.providerOnboardingCategoriesTooMany)
      return false
    }
    for (const categoryKey of selectedCategories) {
      const option = bootstrap.categoryOptions.find(
        (candidate) => candidate.categoryKey === categoryKey
      )
      if (!option?.serviceType.required) continue
      const selected = serviceTypeSelection[categoryKey] ?? []
      if (selected.length === 0) {
        setServiceTypeError(dictionary.providerOnboardingServiceTypeRequired)
        return false
      }
    }
    return true
  }

  function buildBody(
    confirmations?: Readonly<{
      confirmIncompatibleSkillRemoval?: boolean
      confirmIncompatibleServiceTypeRemoval?: boolean
    }>
  ): Record<string, unknown> | null {
    if (projection.profileVersion === null) return null
    return Object.freeze({
      expectedVersion: projection.profileVersion,
      providerType,
      categoryKeys: selectedCategories,
      deliveryMode,
      serviceTypeScopes: buildServiceTypeScopes(
        bootstrap,
        selectedCategories,
        serviceTypeSelection
      ),
      ...(confirmations ?? {}),
    })
  }

  async function submitWorkFocus(
    confirmations?: Readonly<{
      confirmIncompatibleSkillRemoval?: boolean
      confirmIncompatibleServiceTypeRemoval?: boolean
    }>
  ) {
    const body = buildBody(confirmations)
    if (!body) return
    setSubmittingLocal(true)
    setSaveError(false)
    const flow = await resolveMutationFlow(() =>
      mutateThenRefresh(() => putProviderWorkFocus(body))
    )
    setSubmittingLocal(false)

    if (flow.kind === "success") {
      setConsistencyOpen(false)
      setConfirmSkillRemoval(false)
      setConfirmServiceTypeRemoval(false)
      pendingBodyRef.current = null
      onProjectionChange(flow.projection)
      onContinue()
      return
    }

    if (flow.kind === "version_conflict_loaded") {
      setConsistencyOpen(false)
      pendingBodyRef.current = null
      onProjectionChange(flow.projection)
      onVersionConflictLoaded()
      return
    }

    if (flow.kind === "refresh_failed") {
      onRefreshFailure()
      return
    }

    if (flow.kind === "consistency_conflict") {
      pendingBodyRef.current = body
      setConsistencyOpen(true)
      return
    }

    setSaveError(true)
  }

  async function handleSave() {
    if (!validate() || submitting || submittingLocal) return
    await submitWorkFocus()
  }

  async function handleConsistencyConfirm() {
    if (!pendingBodyRef.current) return
    await submitWorkFocus(
      Object.freeze({
        ...(confirmSkillRemoval
          ? { confirmIncompatibleSkillRemoval: true }
          : {}),
        ...(confirmServiceTypeRemoval
          ? { confirmIncompatibleServiceTypeRemoval: true }
          : {}),
      })
    )
  }

  const requiredCategories = selectedCategories
    .map(
      (key) =>
        bootstrap.categoryOptions.find((option) => option.categoryKey === key)
    )
    .filter(
      (
        option
      ): option is NonNullable<typeof option> & {
        serviceType: { required: true }
      } => option?.serviceType.required === true
    )

  return (
    <>
      {saveError ? <ProviderOnboardingSaveErrorAlert dictionary={dictionary} /> : null}
      <FieldGroup className="gap-6">
        <FieldSet className="gap-3">
          <FieldLegend>{dictionary.providerOnboardingProviderTypeLabel}</FieldLegend>
          <RadioGroup
            value={providerType}
            onValueChange={(value) =>
              setProviderType(value as typeof providerType)
            }
            className="gap-3"
          >
            {bootstrap.providerTypes.map((type) => (
              <FieldLabel
                key={type}
                htmlFor={`provider-type-${type}`}
                className="rounded-lg border-border transition-colors hover:border-foreground/25 has-data-checked:border-primary has-data-checked:bg-primary/5 *:data-[slot=field]:p-4"
              >
                <Field orientation="horizontal" className="items-center">
                  <RadioGroupItem value={type} id={`provider-type-${type}`} />
                  <FieldContent>
                    <FieldTitle className="text-sm/normal">
                      {type === "individual"
                        ? dictionary.providerOnboardingProviderTypeIndividual
                        : dictionary.providerOnboardingProviderTypeBusiness}
                    </FieldTitle>
                  </FieldContent>
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>
        </FieldSet>

        <FieldSet
          data-invalid={categoryError ? true : undefined}
          className="gap-3"
        >
          <FieldLegend>{dictionary.providerOnboardingCategoriesLabel}</FieldLegend>
          <FieldDescription className="text-sm text-muted-foreground">
            {dictionary.providerOnboardingCategoriesDescription}
          </FieldDescription>
          <FieldGroup data-slot="checkbox-group" className="gap-3">
            {bootstrap.categoryOptions.map((option) => {
              const id = `provider-category-${option.categoryKey}`
              const checked = selectedCategories.includes(option.categoryKey)
              return (
                <FieldLabel
                  key={option.categoryKey}
                  htmlFor={id}
                  className="rounded-lg border-border transition-colors hover:border-foreground/25 has-data-checked:border-primary has-data-checked:bg-primary/5 *:data-[slot=field]:p-4"
                >
                  <Field orientation="horizontal" className="items-center">
                    <Checkbox
                      id={id}
                      checked={checked}
                      onCheckedChange={(next) =>
                        toggleCategory(option.categoryKey, next === true)
                      }
                    />
                    <FieldContent>
                      <FieldTitle className="text-sm/normal">
                        {option.label}
                      </FieldTitle>
                    </FieldContent>
                  </Field>
                </FieldLabel>
              )
            })}
          </FieldGroup>
          {categoryError ? <FieldError>{categoryError}</FieldError> : null}
        </FieldSet>

        {requiredCategories.map((option) => (
          <FieldSet
            key={option.categoryKey}
            data-invalid={serviceTypeError ? true : undefined}
            className="gap-3"
          >
            <FieldLegend>{option.serviceType.groupLabel ?? option.label}</FieldLegend>
            <FieldGroup data-slot="checkbox-group" className="gap-3">
              {option.serviceType.allowedValues.map((value) => {
                const id = `provider-service-type-${option.categoryKey}-${value.valueKey}`
                const checked = (
                  serviceTypeSelection[option.categoryKey] ?? []
                ).includes(value.valueKey)
                return (
                  <FieldLabel
                    key={value.valueKey}
                    htmlFor={id}
                    className="rounded-lg border-border transition-colors hover:border-foreground/25 has-data-checked:border-primary has-data-checked:bg-primary/5 *:data-[slot=field]:p-4"
                  >
                    <Field orientation="horizontal" className="items-center">
                      <Checkbox
                        id={id}
                        checked={checked}
                        onCheckedChange={(next) =>
                          toggleServiceTypeValue(
                            option.categoryKey,
                            value.valueKey,
                            next === true
                          )
                        }
                      />
                      <FieldContent>
                        <FieldTitle className="text-sm/normal">
                          {value.label}
                        </FieldTitle>
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                )
              })}
            </FieldGroup>
            {serviceTypeError ? <FieldError>{serviceTypeError}</FieldError> : null}
          </FieldSet>
        ))}

        <FieldSet className="gap-3">
          <FieldLegend>{dictionary.providerOnboardingDeliveryModeLabel}</FieldLegend>
          <RadioGroup
            value={deliveryMode}
            onValueChange={(value) => setDeliveryMode(value as typeof deliveryMode)}
            className="gap-3"
          >
            {bootstrap.deliveryModes.map((mode) => (
              <FieldLabel
                key={mode}
                htmlFor={`provider-delivery-${mode}`}
                className="rounded-lg border-border transition-colors hover:border-foreground/25 has-data-checked:border-primary has-data-checked:bg-primary/5 *:data-[slot=field]:p-4"
              >
                <Field orientation="horizontal" className="items-center">
                  <RadioGroupItem
                    value={mode}
                    id={`provider-delivery-${mode}`}
                    disabled={mode !== "remote"}
                  />
                  <FieldContent>
                    <FieldTitle className="text-sm/normal">
                      {dictionary.providerOnboardingDeliveryModeRemote}
                    </FieldTitle>
                  </FieldContent>
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>
        </FieldSet>
      </FieldGroup>

      <ProviderOnboardingActionRow
        locale={locale}
        dictionary={dictionary}
        showBack={false}
        primaryLabel={
          submittingLocal
            ? dictionary.providerOnboardingSaving
            : dictionary.providerOnboardingSaveAndContinue
        }
        primaryDisabled={submitting || submittingLocal}
        onPrimary={handleSave}
      />

      <AlertDialog open={consistencyOpen} onOpenChange={setConsistencyOpen}>
        <AlertDialogContent className="max-w-md sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {dictionary.providerOnboardingConsistencyTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {dictionary.providerOnboardingConsistencyDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-3 py-2">
            <FieldLabel className="rounded-lg border border-border p-4">
              <Field orientation="horizontal" className="items-start gap-3">
                <Checkbox
                  checked={confirmSkillRemoval}
                  onCheckedChange={(next) =>
                    setConfirmSkillRemoval(next === true)
                  }
                />
                <FieldContent>
                  <FieldTitle className="text-sm/normal">
                    {dictionary.providerOnboardingConsistencySkillRemoval}
                  </FieldTitle>
                </FieldContent>
              </Field>
            </FieldLabel>
            <FieldLabel className="rounded-lg border border-border p-4">
              <Field orientation="horizontal" className="items-start gap-3">
                <Checkbox
                  checked={confirmServiceTypeRemoval}
                  onCheckedChange={(next) =>
                    setConfirmServiceTypeRemoval(next === true)
                  }
                />
                <FieldContent>
                  <FieldTitle className="text-sm/normal">
                    {
                      dictionary.providerOnboardingConsistencyServiceTypeRemoval
                    }
                  </FieldTitle>
                </FieldContent>
              </Field>
            </FieldLabel>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{dictionary.providerOnboardingConsistencyCancel}</AlertDialogCancel>
            <Button
              type="button"
              className="min-h-11"
              disabled={submittingLocal}
              onClick={handleConsistencyConfirm}
            >
              {dictionary.providerOnboardingConsistencyConfirm}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}