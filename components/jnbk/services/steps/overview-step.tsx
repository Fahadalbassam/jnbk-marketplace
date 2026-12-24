"use client"

import { useEffect, useMemo, useState } from "react"

import { JNBKField } from "@/components/jnbk/jnbk-field"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import {
  GovernedCombobox,
  GovernedMultiSelect,
  GovernedSingleSelect,
  type GroupedOption,
} from "@/components/jnbk/services/editor/governed-inputs"
import {
  MAXIMUM_SKILLS,
  alignContentToCategory,
  categoryChangeDiscardsData,
} from "@/components/jnbk/services/editor/content-alignment"
import {
  MetadataFields,
  pruneEmptyMetadata,
  validateMetadata,
  type MetadataValues,
} from "@/components/jnbk/services/editor/metadata-fields"
import {
  StepActions,
  StepSection,
} from "@/components/jnbk/services/editor/step-shell"
import type { ServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select"
import { Field, FieldLabel, FieldDescription } from "@/components/ui/field"
import {
  SERVICE_FULFILLMENT_MODES,
  serviceFulfillmentModeSchema,
  type ServiceFulfillmentMode,
} from "@/lib/contracts/services/service-fulfillment-v1"
import { getServiceFulfillmentCopy } from "@/lib/i18n/service-fulfillment"
import type {
  ServiceGigDraftContent,
  ServiceTypeSelection,
} from "@/lib/domain/services/gigs/types"
import type {
  ServiceAuthoringCategoryOption,
  ServiceAuthoringCategorySpec,
} from "@/lib/services/gigs/authoring-catalog-types"

/** Matches the publication bound, so a saved title stays publishable. */
const TITLE_MAX_LENGTH = 120

type OverviewForm = {
  fulfillmentMode: ServiceFulfillmentMode
  title: string
  categoryKey: string | null
  serviceTypeValueKey: string | null
  selectedSkillIds: readonly string[]
  metadataValues: MetadataValues
}

function formFromContent(content: ServiceGigDraftContent): OverviewForm {
  return {
    fulfillmentMode: content.fulfillmentIntent?.mode ?? "DIGITAL",
    title: content.title,
    categoryKey: content.categoryKey,
    serviceTypeValueKey: content.serviceType?.valueKey ?? null,
    selectedSkillIds: content.selectedSkillIds,
    metadataValues: content.metadataValues,
  }
}

function sameStringSet(
  left: readonly string[],
  right: readonly string[]
): boolean {
  if (left.length !== right.length) return false
  const set = new Set(right)
  return left.every((value) => set.has(value))
}

function isDirty(form: OverviewForm, initial: OverviewForm): boolean {
  return (
    form.fulfillmentMode !== initial.fulfillmentMode ||
    form.title !== initial.title ||
    form.categoryKey !== initial.categoryKey ||
    form.serviceTypeValueKey !== initial.serviceTypeValueKey ||
    !sameStringSet(form.selectedSkillIds, initial.selectedSkillIds) ||
    JSON.stringify(form.metadataValues) !==
      JSON.stringify(initial.metadataValues)
  )
}

export function OverviewStep({
  locale = "en",
  content,
  categories,
  spec,
  isSaving,
  isLoadingSpec,
  copy,
  onDirtyChange,
  onCategoryPreview,
  onSave,
  actions,
}: {
  locale?: string
  content: ServiceGigDraftContent
  categories: readonly ServiceAuthoringCategoryOption[]
  spec: ServiceAuthoringCategorySpec | null
  isSaving: boolean
  isLoadingSpec: boolean
  copy: ServiceEditorCopy
  onDirtyChange: (dirty: boolean) => void
  onCategoryPreview: (categoryKey: string | null) => void
  onSave: (patch: Partial<ServiceGigDraftContent>) => void
  actions: (submit: () => void) => React.ReactNode
}) {
  const fulfillmentCopy = getServiceFulfillmentCopy(locale)
  const fulfillmentItems = SERVICE_FULFILLMENT_MODES.map((value) => ({
    value,
    label: fulfillmentCopy.modes[value],
  }))
  const [form, setForm] = useState<OverviewForm>(() => formFromContent(content))
  const [initial] = useState<OverviewForm>(() => formFromContent(content))
  const [submitted, setSubmitted] = useState(false)
  const [pendingCategory, setPendingCategory] = useState<string | null>(null)

  useEffect(() => {
    onDirtyChange(isDirty(form, initial))
  }, [form, initial, onDirtyChange])

  const categoryOptions = useMemo<readonly GroupedOption[]>(
    () =>
      categories.map((category) => ({
        value: category.key,
        label: category.label,
        group: category.groupLabel,
      })),
    [categories]
  )

  const metadataIssues = useMemo(
    () =>
      submitted
        ? validateMetadata(form.metadataValues, spec?.metadata ?? [], copy)
        : {},
    [submitted, form.metadataValues, spec, copy]
  )

  const titleIssue = (() => {
    if (!submitted) return undefined
    if (form.title.trim() === "") return copy.servicesEditorTitleRequired
    if ([...form.title].length > TITLE_MAX_LENGTH) {
      return copy.servicesEditorTitleTooLong
    }
    return undefined
  })()

  const categoryIssue =
    submitted && form.categoryKey === null
      ? copy.servicesEditorCategoryRequired
      : undefined

  const serviceTypeIssue =
    submitted &&
    spec?.serviceType.required === true &&
    form.serviceTypeValueKey === null
      ? copy.servicesEditorServiceTypeRequired
      : undefined

  function applyCategory(categoryKey: string | null) {
    setForm((previous) => ({
      ...previous,
      categoryKey,
      serviceTypeValueKey: null,
      selectedSkillIds: [],
      metadataValues: Object.freeze({}),
    }))
    onCategoryPreview(categoryKey)
  }

  function requestCategoryChange(categoryKey: string | null) {
    if (categoryKey === form.categoryKey) return
    const wouldDiscard = categoryChangeDiscardsData({
      selectedSkillIds: form.selectedSkillIds,
      serviceType: buildServiceType(form, spec),
      metadataValues: form.metadataValues,
      packages: content.packages,
      extras: content.extras,
    })
    if (wouldDiscard) {
      setPendingCategory(categoryKey)
      return
    }
    applyCategory(categoryKey)
  }

  function handleSubmit() {
    setSubmitted(true)

    const trimmedTitle = form.title.trim()
    if (trimmedTitle === "" || [...trimmedTitle].length > TITLE_MAX_LENGTH) {
      return
    }
    if (form.categoryKey === null) return
    if (
      spec?.serviceType.required === true &&
      form.serviceTypeValueKey === null
    ) {
      return
    }

    const metadataValues = pruneEmptyMetadata(form.metadataValues)
    const issues = validateMetadata(metadataValues, spec?.metadata ?? [], copy)
    if (Object.keys(issues).length > 0) return

    const aligned = alignContentToCategory(
      {
        selectedSkillIds: form.selectedSkillIds,
        serviceType: buildServiceType(form, spec),
        metadataValues,
        packageMode: content.packageMode,
        packages: content.packages,
        extras: content.extras,
      },
      spec
    )

    onSave({
      fulfillmentIntent: { schemaVersion: 1, mode: form.fulfillmentMode },
      title: trimmedTitle,
      categoryKey: form.categoryKey,
      serviceType: aligned.serviceType,
      selectedSkillIds: aligned.selectedSkillIds,
      metadataValues: aligned.metadataValues,
      packages: aligned.packages,
      extras: aligned.extras,
    })
  }

  const disabled = isSaving || isLoadingSpec

  return (
    <>
      <WorkspaceCard className="overflow-hidden" data-slot="overview-step">
        <StepSection
          title={copy.servicesEditorOverviewTitle}
          description={copy.servicesEditorOverviewDescription}
        >
          <JNBKField
            id="service-title"
            label={copy.servicesEditorTitleLabel}
            description={copy.servicesEditorTitleDescription}
            error={titleIssue}
          >
            <Input
              id="service-title"
              dir="auto"
              value={form.title}
              placeholder={copy.servicesEditorTitlePlaceholder}
              maxLength={TITLE_MAX_LENGTH}
              disabled={isSaving}
              aria-invalid={titleIssue ? true : undefined}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  title: event.target.value,
                }))
              }
            />
          </JNBKField>

          <JNBKField
            id="service-category"
            label={copy.servicesEditorCategoryLabel}
            description={copy.servicesEditorCategoryDescription}
            error={categoryIssue}
          >
            <GovernedCombobox
              id="service-category"
              options={categoryOptions}
              value={form.categoryKey}
              disabled={disabled}
              invalid={Boolean(categoryIssue)}
              placeholder={copy.servicesEditorCategoryPlaceholder}
              emptyLabel={copy.servicesEditorCategoryEmpty}
              onChange={requestCategoryChange}
            />
          </JNBKField>
          <Field>
            <FieldLabel htmlFor="service-fulfillment-mode">
              {fulfillmentCopy.label}
            </FieldLabel>
            <Select
              items={fulfillmentItems}
              value={form.fulfillmentMode}
              disabled={isSaving}
              onValueChange={(value) => {
                const parsed = serviceFulfillmentModeSchema.safeParse(value)
                if (parsed.success)
                  setForm((previous) => ({
                    ...previous,
                    fulfillmentMode: parsed.data,
                  }))
              }}
            >
              <SelectTrigger
                id="service-fulfillment-mode"
                aria-describedby="service-fulfillment-description"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {fulfillmentItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <FieldDescription id="service-fulfillment-description">
              {fulfillmentCopy.descriptions[form.fulfillmentMode]}{" "}
              {form.fulfillmentMode !== "DIGITAL"
                ? fulfillmentCopy.draft
                : null}
            </FieldDescription>
          </Field>
        </StepSection>

        <StepSection
          title={copy.servicesEditorDetailsTitle}
          description={
            spec === null
              ? copy.servicesEditorSelectCategoryFirst
              : copy.servicesEditorDetailsDescription
          }
          bordered
        >
          {spec === null ? null : (
            <>
              {spec.serviceType.groupKey !== null ? (
                <JNBKField
                  id="service-type"
                  label={
                    spec.serviceType.groupLabel ??
                    copy.servicesEditorServiceTypeLabel
                  }
                  description={copy.servicesEditorServiceTypeDescription}
                  error={serviceTypeIssue}
                >
                  <GovernedSingleSelect
                    id="service-type"
                    options={spec.serviceType.values}
                    value={form.serviceTypeValueKey}
                    disabled={disabled}
                    invalid={Boolean(serviceTypeIssue)}
                    placeholder={copy.servicesEditorServiceTypePlaceholder}
                    emptyLabel={copy.servicesEditorCategoryEmpty}
                    onChange={(next) =>
                      setForm((previous) => ({
                        ...previous,
                        serviceTypeValueKey: next,
                      }))
                    }
                  />
                </JNBKField>
              ) : null}

              {spec.skills.length > 0 ? (
                <JNBKField
                  id="service-skills"
                  label={copy.servicesEditorSkillsLabel}
                  description={copy.servicesEditorSkillsDescription}
                >
                  <GovernedMultiSelect
                    id="service-skills"
                    options={spec.skills}
                    values={form.selectedSkillIds}
                    disabled={disabled}
                    maxSelections={MAXIMUM_SKILLS}
                    onChange={(next) =>
                      setForm((previous) => ({
                        ...previous,
                        selectedSkillIds: next,
                      }))
                    }
                  />
                </JNBKField>
              ) : null}

              {spec.metadata.length > 0 ? (
                <MetadataFields
                  definitions={spec.metadata}
                  values={form.metadataValues}
                  issues={metadataIssues}
                  disabled={disabled}
                  copy={copy}
                  onChange={(next) =>
                    setForm((previous) => ({
                      ...previous,
                      metadataValues: next,
                    }))
                  }
                />
              ) : null}
            </>
          )}
        </StepSection>

        <StepActions>{actions(handleSubmit)}</StepActions>
      </WorkspaceCard>

      <AlertDialog
        open={pendingCategory !== null}
        onOpenChange={(open) => {
          if (!open) setPendingCategory(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {copy.servicesEditorCategoryChangeTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {copy.servicesEditorCategoryChangeDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{copy.servicesEditorCancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                applyCategory(pendingCategory)
                setPendingCategory(null)
              }}
            >
              {copy.servicesEditorCategoryChangeConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function buildServiceType(
  form: OverviewForm,
  spec: ServiceAuthoringCategorySpec | null
): ServiceTypeSelection | null {
  const groupKey = spec?.serviceType.groupKey ?? null
  if (groupKey === null || form.serviceTypeValueKey === null) return null
  return { groupKey, valueKey: form.serviceTypeValueKey }
}
