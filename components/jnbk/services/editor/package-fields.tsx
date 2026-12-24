"use client"

import { JNBKField } from "@/components/jnbk/jnbk-field"
import {
  GovernedBoolean,
  GovernedInteger,
  GovernedMultiSelect,
  GovernedSingleSelect,
} from "@/components/jnbk/services/editor/governed-inputs"
import {
  checkServiceAmount,
  packageReferenceKind,
  serviceAmountRange,
} from "@/components/jnbk/services/editor/service-money"
import type { ServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type {
  PackageFeatureValue,
  ServiceGigPackage,
  ServiceGigPackageMode,
  ServiceGigPackageTier,
} from "@/lib/domain/services/gigs/types"
import type { ServiceAuthoringFeatureDefinition } from "@/lib/services/gigs/authoring-catalog-types"

const PACKAGE_TITLE_MAX = 80
const PACKAGE_DESCRIPTION_MAX = 1000
const MINIMUM_DELIVERY_DAYS = 1
const MAXIMUM_DELIVERY_DAYS = 365
const MAXIMUM_REVISIONS = 99

/** Editable shape of one package. Numbers stay as typed text until saved. */
export type PackageForm = {
  packageId: string
  tierKey: ServiceGigPackageTier
  title: string
  description: string
  amount: string
  deliveryDays: string
  revisionsIncluded: boolean
  revisionsCount: string
  featureValues: Readonly<Record<string, PackageFeatureValue>>
}

export type PackageIssues = Partial<
  Record<
    "title" | "amount" | "deliveryDays" | "revisionsCount" | "description",
    string
  >
>

export function packageFormFromPackage(item: ServiceGigPackage): PackageForm {
  return {
    packageId: item.packageId,
    tierKey: item.tierKey,
    title: item.title,
    description: item.description,
    amount: item.price.amount,
    deliveryDays: String(item.deliveryDays),
    revisionsIncluded: item.revisions.kind === "count",
    revisionsCount:
      item.revisions.kind === "count" ? String(item.revisions.count) : "0",
    featureValues: item.featureValues,
  }
}

export function emptyPackageForm(
  packageId: string,
  tierKey: ServiceGigPackageTier,
  title: string
): PackageForm {
  return {
    packageId,
    tierKey,
    title,
    description: "",
    amount: "",
    deliveryDays: "",
    revisionsIncluded: false,
    revisionsCount: "0",
    featureValues: Object.freeze({}),
  }
}

function wholeNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/u.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : null
}

export function validatePackageForm(
  form: PackageForm,
  mode: ServiceGigPackageMode,
  copy: ServiceEditorCopy
): PackageIssues {
  const issues: PackageIssues = {}

  if (form.title.trim() === "") {
    issues.title = copy.servicesEditorFieldRequired
  } else if ([...form.title].length > PACKAGE_TITLE_MAX) {
    issues.title = copy.servicesEditorTextTooLong
  }

  const amount = checkServiceAmount(form.amount, packageReferenceKind(mode))
  if (!amount.ok) {
    issues.amount =
      amount.issue === "required"
        ? copy.servicesEditorPriceRequired
        : amount.issue === "out-of-range"
          ? copy.servicesEditorPriceOutOfRange
          : copy.servicesEditorPriceInvalid
  }

  // The domain requires at least one delivery day and a non-empty package
  // description, so the editor refuses to build content the server rejects.
  const days = wholeNumber(form.deliveryDays)
  if (days === null || days < MINIMUM_DELIVERY_DAYS || days > MAXIMUM_DELIVERY_DAYS) {
    issues.deliveryDays = copy.servicesEditorDeliveryInvalid
  }

  if (form.description.trim() === "") {
    issues.description = copy.servicesEditorFieldRequired
  } else if ([...form.description].length > PACKAGE_DESCRIPTION_MAX) {
    issues.description = copy.servicesEditorTextTooLong
  }

  if (form.revisionsIncluded) {
    const revisions = wholeNumber(form.revisionsCount)
    if (revisions === null || revisions > MAXIMUM_REVISIONS) {
      issues.revisionsCount = copy.servicesEditorRevisionsInvalid
    }
  }

  return issues
}

/** Converts a validated form into the exact stored package shape. */
export function packageFromForm(
  form: PackageForm,
  mode: ServiceGigPackageMode
): ServiceGigPackage | null {
  const amount = checkServiceAmount(form.amount, packageReferenceKind(mode))
  const days = wholeNumber(form.deliveryDays)
  if (!amount.ok || days === null || days < MINIMUM_DELIVERY_DAYS) return null

  const revisions = form.revisionsIncluded
    ? wholeNumber(form.revisionsCount)
    : null
  if (form.revisionsIncluded && revisions === null) return null

  return {
    packageId: form.packageId,
    tierKey: form.tierKey,
    title: form.title.trim(),
    description: form.description.trim(),
    price: { amount: amount.amount, currency: "SAR" },
    deliveryDays: days,
    revisions:
      revisions === null
        ? { kind: "not_included" }
        : { kind: "count", count: revisions },
    featureValues: form.featureValues,
  }
}

function FeatureControl({
  definition,
  fieldId,
  value,
  disabled,
  copy,
  onChange,
}: {
  definition: ServiceAuthoringFeatureDefinition
  fieldId: string
  value: PackageFeatureValue | undefined
  disabled: boolean
  copy: ServiceEditorCopy
  onChange: (next: PackageFeatureValue | undefined) => void
}) {
  switch (definition.valueKind) {
    case "boolean":
      return (
        <GovernedBoolean
          id={fieldId}
          checked={value?.kind === "boolean" ? value.value : false}
          disabled={disabled}
          label={
            value?.kind === "boolean" && value.value
              ? copy.servicesEditorYes
              : copy.servicesEditorNo
          }
          onChange={(checked) => onChange({ kind: "boolean", value: checked })}
        />
      )
    case "integer":
      return (
        <GovernedInteger
          id={fieldId}
          value={value?.kind === "integer" ? value.value : ""}
          disabled={disabled}
          onChange={(next) =>
            onChange(next === "" ? undefined : { kind: "integer", value: next })
          }
        />
      )
    case "single":
      return (
        <GovernedSingleSelect
          id={fieldId}
          options={definition.options}
          value={value?.kind === "single" ? value.optionKey : null}
          disabled={disabled}
          placeholder={copy.servicesEditorSelectPlaceholder}
          emptyLabel={copy.servicesEditorCategoryEmpty}
          onChange={(next) =>
            onChange(
              next === null ? undefined : { kind: "single", optionKey: next }
            )
          }
        />
      )
    case "multi":
      return (
        <GovernedMultiSelect
          id={fieldId}
          options={definition.options}
          values={value?.kind === "multi" ? value.optionKeys : []}
          disabled={disabled}
          onChange={(next) =>
            onChange(
              next.length === 0
                ? undefined
                : { kind: "multi", optionKeys: [...next] }
            )
          }
        />
      )
  }
}

/**
 * The full field set for one package. Used inline for the single-package
 * pricing modes and inside the side panel for each tier of a package set.
 */
export function PackageFields({
  form,
  issues,
  mode,
  featureRows,
  disabled,
  locale,
  copy,
  onChange,
}: {
  form: PackageForm
  issues: PackageIssues
  mode: ServiceGigPackageMode
  featureRows: readonly ServiceAuthoringFeatureDefinition[]
  disabled: boolean
  locale: string
  copy: ServiceEditorCopy
  onChange: (form: PackageForm) => void
}) {
  const idPrefix = `package-${form.packageId}`
  const range = serviceAmountRange(
    packageReferenceKind(mode),
    locale,
    copy.servicesEditorCurrencySar
  )

  return (
    <div className="grid gap-6">
      <JNBKField
        id={`${idPrefix}-title`}
        label={copy.servicesEditorPackageTitleLabel}
        error={issues.title}
      >
        <Input
          id={`${idPrefix}-title`}
          dir="auto"
          value={form.title}
          maxLength={PACKAGE_TITLE_MAX}
          disabled={disabled}
          placeholder={copy.servicesEditorPackageTitlePlaceholder}
          aria-invalid={issues.title ? true : undefined}
          onChange={(event) =>
            onChange({ ...form, title: event.target.value })
          }
        />
      </JNBKField>

      <JNBKField
        id={`${idPrefix}-price`}
        label={copy.servicesEditorPriceLabel}
        description={`${copy.servicesEditorPriceRangeLabel}: ${range}`}
        error={issues.amount}
      >
        <InputGroup>
          <InputGroupInput
            id={`${idPrefix}-price`}
            dir="ltr"
            inputMode="decimal"
            autoComplete="off"
            value={form.amount}
            disabled={disabled}
            placeholder="0.00"
            aria-invalid={issues.amount ? true : undefined}
            onChange={(event) =>
              onChange({ ...form, amount: event.target.value })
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
        id={`${idPrefix}-delivery`}
        label={copy.servicesEditorDeliveryLabel}
        description={copy.servicesEditorDeliveryDescription}
        error={issues.deliveryDays}
      >
        <InputGroup className="max-w-44">
          <InputGroupInput
            id={`${idPrefix}-delivery`}
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            value={form.deliveryDays}
            disabled={disabled}
            aria-invalid={issues.deliveryDays ? true : undefined}
            onChange={(event) =>
              onChange({ ...form, deliveryDays: event.target.value })
            }
          />
          <InputGroupAddon align="inline-end">
            <span className="text-xs text-muted-foreground">
              {copy.servicesEditorDeliveryDays}
            </span>
          </InputGroupAddon>
        </InputGroup>
      </JNBKField>

      <JNBKField
        id={`${idPrefix}-revisions`}
        label={copy.servicesEditorRevisionsLabel}
        error={issues.revisionsCount}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Select
            value={form.revisionsIncluded ? "count" : "not_included"}
            disabled={disabled}
            onValueChange={(next) =>
              onChange({ ...form, revisionsIncluded: next === "count" })
            }
          >
            <SelectTrigger id={`${idPrefix}-revisions`} className="w-56">
              {/* Base UI renders the raw stored value unless the label is
                  supplied, so the mapping is explicit. */}
              <SelectValue>
                {(value) =>
                  value === "count"
                    ? copy.servicesEditorRevisionsIncluded
                    : copy.servicesEditorRevisionsNotIncluded
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="not_included">
                {copy.servicesEditorRevisionsNotIncluded}
              </SelectItem>
              <SelectItem value="count">
                {copy.servicesEditorRevisionsIncluded}
              </SelectItem>
            </SelectContent>
          </Select>
          {form.revisionsIncluded ? (
            <GovernedInteger
              id={`${idPrefix}-revisions-count`}
              value={form.revisionsCount}
              disabled={disabled}
              invalid={Boolean(issues.revisionsCount)}
              min={0}
              max={MAXIMUM_REVISIONS}
              className="max-w-24"
              onChange={(next) =>
                onChange({ ...form, revisionsCount: next })
              }
            />
          ) : null}
        </div>
      </JNBKField>

      <JNBKField
        id={`${idPrefix}-description`}
        label={copy.servicesEditorPackageDescriptionLabel}
        error={issues.description}
      >
        <Textarea
          id={`${idPrefix}-description`}
          dir="auto"
          rows={3}
          value={form.description}
          maxLength={PACKAGE_DESCRIPTION_MAX}
          disabled={disabled}
          placeholder={copy.servicesEditorPackageDescriptionPlaceholder}
          aria-invalid={issues.description ? true : undefined}
          onChange={(event) =>
            onChange({ ...form, description: event.target.value })
          }
        />
      </JNBKField>

      {featureRows.length > 0 ? (
        <div className="grid gap-6 border-t border-[var(--marketplace-border)] pt-6">
          {featureRows.map((definition) => {
            const fieldId = `${idPrefix}-feature-${definition.key}`
            return (
              <JNBKField
                key={definition.key}
                id={fieldId}
                label={definition.label}
              >
                <FeatureControl
                  definition={definition}
                  fieldId={fieldId}
                  value={form.featureValues[definition.key]}
                  disabled={disabled}
                  copy={copy}
                  onChange={(next) => {
                    const featureValues: Record<string, PackageFeatureValue> = {
                      ...form.featureValues,
                    }
                    if (next === undefined) delete featureValues[definition.key]
                    else featureValues[definition.key] = next
                    onChange({
                      ...form,
                      featureValues: Object.freeze(featureValues),
                    })
                  }}
                />
              </JNBKField>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
