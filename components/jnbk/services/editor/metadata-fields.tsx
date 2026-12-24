"use client"

import type { ServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
import {
  GovernedBoolean,
  GovernedInteger,
  GovernedMultiSelect,
  GovernedSingleSelect,
} from "@/components/jnbk/services/editor/governed-inputs"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { JNBKField } from "@/components/jnbk/jnbk-field"
import type { MetadataValue } from "@/lib/domain/services/gigs/types"
import type { ServiceAuthoringMetadataDefinition } from "@/lib/services/gigs/authoring-catalog-types"

export type MetadataValues = Readonly<Record<string, MetadataValue>>

/** Validation issue per metadata key, keyed the same way the values are. */
export type MetadataIssues = Readonly<Record<string, string>>

function integerIssue(
  raw: string,
  definition: ServiceAuthoringMetadataDefinition,
  copy: ServiceEditorCopy
): string | null {
  const trimmed = raw.trim()
  if (trimmed === "") {
    return definition.required ? copy.servicesEditorFieldRequired : null
  }
  if (!/^-?\d+$/u.test(trimmed)) return copy.servicesEditorNumberInvalid
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed)) return copy.servicesEditorNumberInvalid
  const { min, max } = definition.constraints
  if (min !== undefined && parsed < min) return copy.servicesEditorNumberRange
  if (max !== undefined && parsed > max) return copy.servicesEditorNumberRange
  return null
}

function textIssue(
  raw: string,
  definition: ServiceAuthoringMetadataDefinition,
  copy: ServiceEditorCopy
): string | null {
  const trimmed = raw.trim()
  if (trimmed === "") {
    return definition.required ? copy.servicesEditorFieldRequired : null
  }
  const { minLength, maxLength } = definition.constraints
  if (maxLength !== undefined && [...trimmed].length > maxLength) {
    return copy.servicesEditorTextTooLong
  }
  if (minLength !== undefined && [...trimmed].length < minLength) {
    return copy.servicesEditorFieldRequired
  }
  return null
}

/** Validates every governed metadata field against its published definition. */
export function validateMetadata(
  values: MetadataValues,
  definitions: readonly ServiceAuthoringMetadataDefinition[],
  copy: ServiceEditorCopy
): MetadataIssues {
  const issues: Record<string, string> = {}

  for (const definition of definitions) {
    const value = values[definition.key]

    if (!value) {
      if (definition.required) {
        issues[definition.key] = copy.servicesEditorFieldRequired
      }
      continue
    }

    if (value.kind === "integer") {
      const issue = integerIssue(value.value, definition, copy)
      if (issue) issues[definition.key] = issue
      continue
    }
    if (value.kind === "text") {
      const issue = textIssue(value.value, definition, copy)
      if (issue) issues[definition.key] = issue
      continue
    }
    if (value.kind === "multi") {
      const { maxSelections } = definition.constraints
      if (definition.required && value.optionKeys.length === 0) {
        issues[definition.key] = copy.servicesEditorFieldRequired
      } else if (
        maxSelections !== undefined &&
        value.optionKeys.length > maxSelections
      ) {
        issues[definition.key] = copy.servicesEditorNumberRange
      }
    }
  }

  return Object.freeze(issues)
}

/** Strips empty optional values so no blank entry is persisted. */
export function pruneEmptyMetadata(values: MetadataValues): MetadataValues {
  const pruned: Record<string, MetadataValue> = {}
  for (const [key, value] of Object.entries(values)) {
    if (value.kind === "text" && value.value.trim() === "") continue
    if (value.kind === "integer" && value.value.trim() === "") continue
    if (value.kind === "multi" && value.optionKeys.length === 0) continue
    pruned[key] =
      value.kind === "text" || value.kind === "integer"
        ? { ...value, value: value.value.trim() }
        : value
  }
  return Object.freeze(pruned)
}

function MetadataControl({
  definition,
  fieldId,
  value,
  invalid,
  disabled,
  copy,
  onChange,
}: {
  definition: ServiceAuthoringMetadataDefinition
  fieldId: string
  value: MetadataValue | undefined
  invalid: boolean
  disabled: boolean
  copy: ServiceEditorCopy
  onChange: (next: MetadataValue | undefined) => void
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
          invalid={invalid}
          min={definition.constraints.min}
          max={definition.constraints.max}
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
          invalid={invalid}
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
          maxSelections={definition.constraints.maxSelections}
          onChange={(next) =>
            onChange(
              next.length === 0
                ? undefined
                : { kind: "multi", optionKeys: [...next] }
            )
          }
        />
      )

    case "text":
      return (
        <Input
          id={fieldId}
          dir="auto"
          value={value?.kind === "text" ? value.value : ""}
          disabled={disabled}
          aria-invalid={invalid ? true : undefined}
          maxLength={definition.constraints.maxLength}
          onChange={(event) =>
            onChange(
              event.target.value === ""
                ? undefined
                : { kind: "text", value: event.target.value }
            )
          }
        />
      )
  }
}

/**
 * Renders the governed detail fields the selected category publishes.
 * Required fields come first, exactly as the release orders them.
 */
export function MetadataFields({
  definitions,
  values,
  issues,
  disabled,
  copy,
  onChange,
}: {
  definitions: readonly ServiceAuthoringMetadataDefinition[]
  values: MetadataValues
  issues: MetadataIssues
  disabled: boolean
  copy: ServiceEditorCopy
  onChange: (values: MetadataValues) => void
}) {
  return (
    <div className="grid gap-6">
      {definitions.map((definition) => {
        const fieldId = `service-metadata-${definition.key}`
        const issue = issues[definition.key]
        return (
          <JNBKField
            key={definition.key}
            id={fieldId}
            label={
              <span className="flex items-center gap-2">
                {definition.label}
                <Badge variant={definition.required ? "secondary" : "outline"}>
                  {definition.required
                    ? copy.servicesEditorRequiredBadge
                    : copy.servicesEditorOptionalBadge}
                </Badge>
              </span>
            }
            error={issue}
          >
            <MetadataControl
              definition={definition}
              fieldId={fieldId}
              value={values[definition.key]}
              invalid={Boolean(issue)}
              disabled={disabled}
              copy={copy}
              onChange={(next) => {
                const draft: Record<string, MetadataValue> = { ...values }
                if (next === undefined) delete draft[definition.key]
                else draft[definition.key] = next
                onChange(Object.freeze(draft))
              }}
            />
          </JNBKField>
        )
      })}
    </div>
  )
}
