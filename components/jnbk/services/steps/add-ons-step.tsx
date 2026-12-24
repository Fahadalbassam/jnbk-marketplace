"use client"

import { useEffect, useMemo, useState } from "react"
import { PencilIcon, PlusIcon, Trash2Icon, ZapIcon } from "lucide-react"

import { JNBKField } from "@/components/jnbk/jnbk-field"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { MAXIMUM_EXTRAS } from "@/components/jnbk/services/editor/content-alignment"
import { GovernedInteger, GovernedSingleSelect } from "@/components/jnbk/services/editor/governed-inputs"
import { ResponsiveEditorPanel } from "@/components/jnbk/services/editor/responsive-editor-panel"
import {
  checkServiceAmount,
  formatServiceAmount,
  serviceAmountRange,
} from "@/components/jnbk/services/editor/service-money"
import { StepActions, StepSection } from "@/components/jnbk/services/editor/step-shell"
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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Item, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item"
import type {
  ServiceGigDraftContent,
  ServiceGigExtraSelection,
} from "@/lib/domain/services/gigs/types"
import type { ServiceAuthoringCategorySpec } from "@/lib/services/gigs/authoring-catalog-types"

const MAXIMUM_ADDITIONAL_DELIVERY_DAYS = 365

type ExtraForm = {
  extraKey: string | null
  amount: string
  additionalDeliveryDays: string
}

type ExtraIssues = Partial<Record<"extraKey" | "amount" | "days", string>>

function formFromExtra(extra: ServiceGigExtraSelection): ExtraForm {
  return {
    extraKey: extra.extraKey,
    amount: extra.priceEffect.amount,
    additionalDeliveryDays: String(extra.additionalDeliveryDays),
  }
}

function wholeNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/u.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : null
}

function validateExtra(
  form: ExtraForm,
  copy: ServiceEditorCopy
): ExtraIssues {
  const issues: ExtraIssues = {}
  if (form.extraKey === null) {
    issues.extraKey = copy.servicesEditorAddOnRequired
  }
  const amount = checkServiceAmount(form.amount, "paid-extra")
  if (!amount.ok) {
    issues.amount =
      amount.issue === "required"
        ? copy.servicesEditorPriceRequired
        : amount.issue === "out-of-range"
          ? copy.servicesEditorPriceOutOfRange
          : copy.servicesEditorPriceInvalid
  }
  const days = wholeNumber(form.additionalDeliveryDays)
  if (days === null || days > MAXIMUM_ADDITIONAL_DELIVERY_DAYS) {
    issues.days = copy.servicesEditorDeliveryInvalid
  }
  return issues
}

export function AddOnsStep({
  content,
  spec,
  isSaving,
  locale,
  copy,
  onDirtyChange,
  onSave,
  actions,
}: {
  content: ServiceGigDraftContent
  spec: ServiceAuthoringCategorySpec | null
  isSaving: boolean
  locale: string
  copy: ServiceEditorCopy
  onDirtyChange: (dirty: boolean) => void
  onSave: (patch: Partial<ServiceGigDraftContent>) => void
  actions: (submit: () => void) => React.ReactNode
}) {
  const [extras, setExtras] = useState<readonly ServiceGigExtraSelection[]>(
    content.extras
  )
  const [initialSnapshot] = useState(() => JSON.stringify(content.extras))
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [form, setForm] = useState<ExtraForm | null>(null)
  const [submittedPanel, setSubmittedPanel] = useState(false)
  const [removingIndex, setRemovingIndex] = useState<number | null>(null)

  useEffect(() => {
    onDirtyChange(JSON.stringify(extras) !== initialSnapshot)
  }, [extras, initialSnapshot, onDirtyChange])

  const definitions = useMemo(() => spec?.extras ?? [], [spec])
  const definitionByKey = useMemo(
    () => new Map(definitions.map((entry) => [entry.key, entry])),
    [definitions]
  )

  const availableOptions = useMemo(() => {
    const used = new Set(
      extras
        .filter((_extra, index) => index !== editingIndex)
        .map((extra) => extra.extraKey)
    )
    return definitions
      .filter((definition) => !used.has(definition.key))
      .map((definition) => ({
        value: definition.key,
        label: definition.label,
      }))
  }, [definitions, extras, editingIndex])

  const issues = submittedPanel && form ? validateExtra(form, copy) : {}

  function openEditor(index: number | null) {
    setSubmittedPanel(false)
    setEditingIndex(index)
    setForm(
      index === null
        ? { extraKey: null, amount: "", additionalDeliveryDays: "0" }
        : formFromExtra(extras[index])
    )
  }

  function closeEditor() {
    setEditingIndex(null)
    setForm(null)
    setSubmittedPanel(false)
  }

  function commitEditor() {
    if (form === null) return
    setSubmittedPanel(true)
    const found = validateExtra(form, copy)
    if (Object.keys(found).length > 0) return

    const amount = checkServiceAmount(form.amount, "paid-extra")
    const days = wholeNumber(form.additionalDeliveryDays)
    if (!amount.ok || days === null || form.extraKey === null) return

    const next: ServiceGigExtraSelection = {
      extraKey: form.extraKey,
      priceEffect: { amount: amount.amount, currency: "SAR" },
      additionalDeliveryDays: days,
      displayOrder: 0,
    }

    setExtras((previous) => {
      const list =
        editingIndex === null
          ? [...previous, next]
          : previous.map((extra, index) =>
              index === editingIndex ? next : extra
            )
      return list.map((extra, index) => ({ ...extra, displayOrder: index }))
    })
    closeEditor()
  }

  function handleSubmit() {
    onSave({
      extras: extras.map((extra, index) => ({
        ...extra,
        displayOrder: index,
      })),
    })
  }

  const isPanelOpen = form !== null
  const canAdd =
    definitions.length > 0 &&
    extras.length < MAXIMUM_EXTRAS &&
    availableOptions.length > 0

  return (
    <>
      <WorkspaceCard className="overflow-hidden" data-slot="add-ons-step">
        <StepSection
          title={copy.servicesEditorAddOnsTitle}
          description={copy.servicesEditorAddOnsDescription}
        >
          {definitions.length === 0 ? (
            <Empty>
              <EmptyTitle>
                {spec === null
                  ? copy.servicesEditorScopeSelectCategory
                  : copy.servicesEditorAddOnsNone}
              </EmptyTitle>
            </Empty>
          ) : extras.length === 0 ? (
            <Empty>
              <EmptyTitle>{copy.servicesEditorAddOnsEmpty}</EmptyTitle>
              <EmptyDescription>
                {copy.servicesEditorAddOnsEmptyDescription}
              </EmptyDescription>
            </Empty>
          ) : (
            <ItemGroup aria-label={copy.servicesEditorAddOnsCaption}>
              {extras.map((extra, index) => {
                const definition = definitionByKey.get(extra.extraKey)
                return (
                  <Item key={extra.extraKey} variant="outline">
                    <ItemContent>
                      <ItemTitle className="flex flex-wrap items-center gap-2">
                        {definition?.label ?? extra.extraKey}
                        {definition?.isFastDelivery ? (
                          <Badge variant="outline">
                            <ZapIcon />
                            {copy.servicesEditorAddOnFastDelivery}
                          </Badge>
                        ) : null}
                      </ItemTitle>
                      <p className="text-xs text-muted-foreground">
                        {formatServiceAmount(
                          extra.priceEffect.amount,
                          locale,
                          copy.servicesEditorCurrencySar
                        )}
                        {extra.additionalDeliveryDays > 0
                          ? ` · +${extra.additionalDeliveryDays} ${copy.servicesEditorDeliveryDays}`
                          : ""}
                      </p>
                    </ItemContent>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={isSaving}
                        aria-label={`${copy.servicesEditorAddOnEdit}: ${
                          definition?.label ?? extra.extraKey
                        }`}
                        onClick={() => openEditor(index)}
                      >
                        <PencilIcon />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={isSaving}
                        aria-label={`${copy.servicesEditorAddOnRemove}: ${
                          definition?.label ?? extra.extraKey
                        }`}
                        onClick={() => setRemovingIndex(index)}
                      >
                        <Trash2Icon />
                      </Button>
                    </div>
                  </Item>
                )
              })}
            </ItemGroup>
          )}

          {definitions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving || !canAdd}
                onClick={() => openEditor(null)}
              >
                <PlusIcon />
                {copy.servicesEditorAddOnAdd}
              </Button>
              {extras.length >= MAXIMUM_EXTRAS ? (
                <span className="text-xs text-muted-foreground">
                  {copy.servicesEditorAddOnsLimit}
                </span>
              ) : availableOptions.length === 0 ? (
                <span className="text-xs text-muted-foreground">
                  {copy.servicesEditorAddOnsAllUsed}
                </span>
              ) : null}
            </div>
          ) : null}
        </StepSection>

        <StepActions>{actions(handleSubmit)}</StepActions>
      </WorkspaceCard>

      <ResponsiveEditorPanel
        open={isPanelOpen}
        onOpenChange={(open) => {
          if (!open) closeEditor()
        }}
        title={
          editingIndex === null
            ? copy.servicesEditorAddOnAdd
            : copy.servicesEditorAddOnEdit
        }
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={closeEditor}
            >
              {copy.servicesEditorCancel}
            </Button>
            <Button type="button" size="sm" onClick={commitEditor}>
              {copy.servicesEditorSave}
            </Button>
          </>
        }
      >
        {form !== null ? (
          <div className="grid gap-6">
            <JNBKField
              id="add-on-key"
              label={copy.servicesEditorAddOnLabel}
              error={issues.extraKey}
            >
              <GovernedSingleSelect
                id="add-on-key"
                options={availableOptions}
                value={form.extraKey}
                invalid={Boolean(issues.extraKey)}
                placeholder={copy.servicesEditorAddOnPlaceholder}
                emptyLabel={copy.servicesEditorAddOnsAllUsed}
                onChange={(next) =>
                  setForm((previous) =>
                    previous === null ? previous : { ...previous, extraKey: next }
                  )
                }
              />
            </JNBKField>

            <JNBKField
              id="add-on-price"
              label={copy.servicesEditorAddOnPriceLabel}
              description={`${copy.servicesEditorPriceRangeLabel}: ${serviceAmountRange(
                "paid-extra",
                locale,
                copy.servicesEditorCurrencySar
              )}`}
              error={issues.amount}
            >
              <InputGroup>
                <InputGroupInput
                  id="add-on-price"
                  dir="ltr"
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.amount}
                  placeholder="0.00"
                  aria-invalid={issues.amount ? true : undefined}
                  onChange={(event) =>
                    setForm((previous) =>
                      previous === null
                        ? previous
                        : { ...previous, amount: event.target.value }
                    )
                  }
                />
                <InputGroupAddon align="inline-end">
                  <span className="text-xs text-muted-foreground">
                    {copy.servicesEditorCurrencySar}
                  </span>
                </InputGroupAddon>
              </InputGroup>
            </JNBKField>

            <JNBKField
              id="add-on-days"
              label={copy.servicesEditorAddOnDeliveryLabel}
              description={copy.servicesEditorAddOnDeliveryDescription}
              error={issues.days}
            >
              <GovernedInteger
                id="add-on-days"
                value={form.additionalDeliveryDays}
                invalid={Boolean(issues.days)}
                min={0}
                max={MAXIMUM_ADDITIONAL_DELIVERY_DAYS}
                onChange={(next) =>
                  setForm((previous) =>
                    previous === null
                      ? previous
                      : { ...previous, additionalDeliveryDays: next }
                  )
                }
              />
            </JNBKField>
          </div>
        ) : null}
      </ResponsiveEditorPanel>

      <AlertDialog
        open={removingIndex !== null}
        onOpenChange={(open) => {
          if (!open) setRemovingIndex(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {copy.servicesEditorAddOnRemoveTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {copy.servicesEditorAddOnRemoveDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{copy.servicesEditorCancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setExtras((previous) =>
                  previous
                    .filter((_extra, index) => index !== removingIndex)
                    .map((extra, index) => ({ ...extra, displayOrder: index }))
                )
                setRemovingIndex(null)
              }}
            >
              {copy.servicesEditorRemove}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
