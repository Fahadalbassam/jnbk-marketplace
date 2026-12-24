"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  offerTermsInputSchema,
  SERVICE_FULFILLMENT_MODES,
  type ManagedOfferV1,
  type OfferTermsInputV1,
} from "@/lib/contracts/services/managed-offer-v1"
import { getManagedOfferCopy } from "@/lib/i18n/managed-offers"
import type { Locale } from "@/lib/i18n/locales"

function localDate(value: string) {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}
type FormValues = {
  title: string
  scope: string
  deliverables: string
  exclusions: string
  requirements: string
  includedRevisions: string
  estimatedWorkDays: string
  amount: string
  expiresAt: string
}
export type OfferFormMemory = {
  values?: FormValues
  mode?: OfferTermsInputV1["fulfillmentMode"]
}
export function ManagedOfferForm({
  offer,
  memory,
  onMemoryChange,
  locale,
  disabled,
  onSave,
}: {
  offer: ManagedOfferV1 | null
  memory: OfferFormMemory
  onMemoryChange: (memory: OfferFormMemory) => void
  locale: Locale
  disabled: boolean
  onSave: (terms: OfferTermsInputV1) => void
}) {
  const copy = getManagedOfferCopy(locale),
    prefix = React.useId()
  const [values, setValues] = React.useState(
    () =>
      memory.values ?? {
        title: offer?.terms.title ?? "",
        scope: offer?.terms.scope ?? "",
        deliverables: offer?.terms.deliverables.join("\n") ?? "",
        exclusions: offer?.terms.exclusions.join("\n") ?? "",
        requirements: offer?.terms.requirements.join("\n") ?? "",
        includedRevisions: offer ? String(offer.terms.includedRevisions) : "",
        estimatedWorkDays: offer ? String(offer.terms.estimatedWorkDays) : "",
        amount: offer
          ? `${offer.terms.subtotal.amountMinor.padStart(3, "0").slice(0, -2)}.${offer.terms.subtotal.amountMinor.padStart(3, "0").slice(-2)}`
          : "",
        expiresAt: offer ? localDate(offer.terms.expiresAt) : "",
      }
  )
  const [mode, setMode] = React.useState(
    memory.mode ?? offer?.terms.fulfillmentMode ?? "DIGITAL"
  )
  const updateField = (name: keyof FormValues, value: string) => {
    const next = { ...values, [name]: value }
    setValues(next)
    onMemoryChange({ values: next, mode })
  }
  const [invalid, setInvalid] = React.useState<Set<string>>(new Set())
  const fields: {
    name: keyof typeof values
    label: string
    max: number
    multiline?: boolean
    type?: string
    hint?: string
  }[] = [
    { name: "title", label: copy.title, max: 200 },
    { name: "scope", label: copy.scope, max: 4000, multiline: true },
    {
      name: "deliverables",
      label: copy.deliverables,
      max: 10019,
      multiline: true,
      hint: copy.listHint,
    },
    {
      name: "exclusions",
      label: copy.exclusions,
      max: 10019,
      multiline: true,
      hint: copy.listHint,
    },
    {
      name: "requirements",
      label: copy.requirements,
      max: 5009,
      multiline: true,
      hint: copy.listHint,
    },
    {
      name: "includedRevisions",
      label: copy.revisions,
      max: 3,
      type: "number",
    },
    {
      name: "estimatedWorkDays",
      label: copy.workDays,
      max: 3,
      type: "number",
      hint: copy.estimateNotice,
    },
    { name: "amount", label: copy.price, max: 64 },
    {
      name: "expiresAt",
      label: copy.expiry,
      max: 32,
      type: "datetime-local",
      hint: copy.expiryHint,
    },
  ]
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (disabled) return
    const lines = (value: string) =>
      value
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean)
    const date = new Date(values.expiresAt)
    const parsed = offerTermsInputSchema.safeParse({
      title: values.title,
      scope: values.scope,
      deliverables: lines(values.deliverables),
      exclusions: lines(values.exclusions),
      requirements: lines(values.requirements),
      includedRevisions:
        values.includedRevisions === ""
          ? NaN
          : Number(values.includedRevisions),
      estimatedWorkDays:
        values.estimatedWorkDays === ""
          ? NaN
          : Number(values.estimatedWorkDays),
      fulfillmentMode: mode,
      estimateMeaning: "ESTIMATED_WORK_DURATION_NOT_START_DATE",
      extras: [],
      price: { amount: values.amount, currency: "SAR" },
      expiresAt: Number.isFinite(date.getTime()) ? date.toISOString() : "",
    })
    const errors = new Set<string>(
      parsed.success
        ? []
        : parsed.error.issues.map((i) =>
            i.path[0] === "price" ? "amount" : String(i.path[0])
          )
    )
    if (
      !/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/u.test(values.amount) ||
      !/[1-9]/u.test(values.amount)
    )
      errors.add("amount")
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now())
      errors.add("expiresAt")
    setInvalid(errors)
    if (errors.size) {
      event.currentTarget
        .querySelector<HTMLElement>(`[name="${Array.from(errors)[0]}"]`)
        ?.focus()
      return
    }
    if (parsed.success) onSave(parsed.data)
  }
  return (
    <form onSubmit={submit} noValidate data-managed-offer-form>
      <FieldGroup>
        {fields.map((field) => (
          <Field key={field.name} data-invalid={invalid.has(field.name)}>
            <FieldLabel htmlFor={`${prefix}-${field.name}`}>
              {field.label}
            </FieldLabel>
            {field.multiline ? (
              <Textarea
                id={`${prefix}-${field.name}`}
                name={field.name}
                value={values[field.name]}
                maxLength={field.max}
                rows={field.name === "scope" ? 4 : 2}
                disabled={disabled}
                aria-invalid={invalid.has(field.name)}
                dir="auto"
                onChange={(e) => updateField(field.name, e.target.value)}
              />
            ) : (
              <Input
                id={`${prefix}-${field.name}`}
                name={field.name}
                type={field.type ?? "text"}
                value={values[field.name]}
                maxLength={field.max}
                inputMode={
                  field.name === "amount"
                    ? "decimal"
                    : field.type === "number"
                      ? "numeric"
                      : undefined
                }
                min={
                  field.name === "includedRevisions"
                    ? 0
                    : field.name === "estimatedWorkDays"
                      ? 1
                      : undefined
                }
                max={
                  field.name === "includedRevisions"
                    ? 100
                    : field.name === "estimatedWorkDays"
                      ? 365
                      : undefined
                }
                disabled={disabled}
                aria-invalid={invalid.has(field.name)}
                dir={field.name === "title" ? "auto" : "ltr"}
                onChange={(e) => updateField(field.name, e.target.value)}
              />
            )}
            {field.hint ? (
              <FieldDescription>{field.hint}</FieldDescription>
            ) : null}
            {invalid.has(field.name) ? (
              <FieldError>{copy.invalid}</FieldError>
            ) : null}
          </Field>
        ))}
        <Field>
          <FieldLabel htmlFor={`${prefix}-mode`}>{copy.mode}</FieldLabel>
          <Select
            value={mode}
            onValueChange={(value) => {
              if (value) {
                setMode(value)
                onMemoryChange({ values, mode: value })
              }
            }}
            disabled={disabled}
            items={SERVICE_FULFILLMENT_MODES.map((value) => ({
              value,
              label: copy.modes[value],
            }))}
          >
            <SelectTrigger id={`${prefix}-mode`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {SERVICE_FULFILLMENT_MODES.map((value) => (
                  <SelectItem
                    key={value}
                    value={value}
                    disabled={value !== "DIGITAL"}
                  >
                    {copy.modes[value]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <FieldDescription>{copy.modeUnavailable}</FieldDescription>
        </Field>
        <Button type="submit" disabled={disabled} className="min-h-11">
          {disabled ? copy.saving : copy.save}
        </Button>
      </FieldGroup>
    </form>
  )
}
