import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  issue,
  validationFailure,
  validationSuccess,
  type ServiceGigValidationIssue,
  type ServiceGigValidationResult,
} from "@/lib/domain/services/gigs/issues"
import {
  normalizeCanonicalIdArray,
  normalizeCanonicalIdentifier,
  normalizePlainText,
  compareUnicodeCodePoints,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"
import type {
  MetadataValue,
  ResolvedMetadataDefinition,
} from "@/lib/domain/services/gigs/types"

const canonicalIntegerPattern = /^(?:0|-?[1-9][0-9]*)$/u

function validateTextConstraints(
  path: string,
  value: string,
  definition: ResolvedMetadataDefinition,
  issues: ServiceGigValidationIssue[]
): void {
  const length = unicodeCodePointLength(value)
  if (
    (definition.constraints.minLength !== undefined &&
      length < definition.constraints.minLength) ||
    (definition.constraints.maxLength !== undefined &&
      length > definition.constraints.maxLength)
  ) {
    issues.push(issue("METADATA_CONSTRAINT_INVALID", path))
  }
}

function validateIntegerConstraints(
  path: string,
  value: string,
  definition: ResolvedMetadataDefinition,
  issues: ServiceGigValidationIssue[]
): void {
  if (value.length > 80 || !canonicalIntegerPattern.test(value)) {
    issues.push(issue("METADATA_TYPE_INVALID", path))
    return
  }
  const integer = BigInt(value)
  const { min, max, step } = definition.constraints
  if (min !== undefined && Number.isSafeInteger(min) && integer < BigInt(min)) {
    issues.push(issue("METADATA_CONSTRAINT_INVALID", path))
  }
  if (max !== undefined && Number.isSafeInteger(max) && integer > BigInt(max)) {
    issues.push(issue("METADATA_CONSTRAINT_INVALID", path))
  }
  if (
    step !== undefined &&
    Number.isSafeInteger(step) &&
    step > 0 &&
    integer % BigInt(step) !== BigInt(0)
  ) {
    issues.push(issue("METADATA_CONSTRAINT_INVALID", path))
  }
}

function validateOtherText(
  path: string,
  otherText: string | undefined,
  definition: ResolvedMetadataDefinition,
  issues: ServiceGigValidationIssue[]
): string | undefined {
  if (otherText === undefined) return undefined
  if (!definition.constraints.allowOtherText) {
    issues.push(issue("METADATA_OPTION_INVALID", path))
    return undefined
  }
  let normalized: string
  try {
    normalized = normalizePlainText(otherText, "single-line")
  } catch {
    issues.push(issue("TEXT_INVALID", path))
    return undefined
  }
  if (
    normalized.length === 0 ||
    (definition.constraints.otherTextMaxLen !== undefined &&
      unicodeCodePointLength(normalized) >
        definition.constraints.otherTextMaxLen)
  ) {
    issues.push(issue("METADATA_CONSTRAINT_INVALID", path))
  }
  return normalized
}

function normalizeMetadataValue(
  path: string,
  value: MetadataValue,
  definition: ResolvedMetadataDefinition,
  issues: ServiceGigValidationIssue[]
): MetadataValue | undefined {
  if (
    definition.type === "text" ||
    definition.type === "textarea" ||
    definition.type === "string"
  ) {
    if (value.kind !== "text") {
      issues.push(issue("METADATA_TYPE_INVALID", path))
      return undefined
    }
    try {
      const normalized = normalizePlainText(
        value.value,
        definition.type === "textarea" ? "multiline" : "single-line"
      )
      validateTextConstraints(path, normalized, definition, issues)
      return Object.freeze({ kind: "text", value: normalized })
    } catch {
      issues.push(issue("TEXT_INVALID", path))
      return undefined
    }
  }

  if (definition.type === "number") {
    if (value.kind !== "integer") {
      issues.push(issue("METADATA_TYPE_INVALID", path))
      return undefined
    }
    validateIntegerConstraints(path, value.value, definition, issues)
    return Object.freeze({ kind: "integer", value: value.value })
  }

  if (definition.type === "boolean") {
    if (value.kind !== "boolean") {
      issues.push(issue("METADATA_TYPE_INVALID", path))
      return undefined
    }
    return Object.freeze({ kind: "boolean", value: value.value })
  }

  if (definition.type === "files") {
    issues.push(issue("MEDIA_EVIDENCE_UNAVAILABLE", path))
    return undefined
  }

  if (definition.type === "single-select") {
    if (value.kind !== "single") {
      issues.push(issue("METADATA_TYPE_INVALID", path))
      return undefined
    }
    let optionKey: string
    try {
      optionKey = normalizeCanonicalIdentifier(value.optionKey)
    } catch {
      issues.push(issue("METADATA_OPTION_INVALID", path))
      return undefined
    }
    if (!definition.options.includes(optionKey)) {
      issues.push(issue("METADATA_OPTION_INVALID", path))
    }
    const otherText = validateOtherText(
      `${path}.otherText`,
      value.otherText,
      definition,
      issues
    )
    return Object.freeze({
      kind: "single",
      optionKey,
      ...(otherText === undefined ? {} : { otherText }),
    })
  }

  if (definition.type === "multi-select" || definition.type === "string-list") {
    if (value.kind !== "multi") {
      issues.push(issue("METADATA_TYPE_INVALID", path))
      return undefined
    }
    if (new Set(value.optionKeys).size !== value.optionKeys.length) {
      issues.push(issue("METADATA_DUPLICATE_SELECTION", path))
    }
    let optionKeys: readonly string[]
    try {
      optionKeys = normalizeCanonicalIdArray(value.optionKeys)
    } catch {
      issues.push(issue("METADATA_OPTION_INVALID", path))
      return undefined
    }
    if (
      definition.type === "multi-select" &&
      optionKeys.some((option) => !definition.options.includes(option))
    ) {
      issues.push(issue("METADATA_OPTION_INVALID", path))
    }
    if (
      definition.constraints.maxSelections !== undefined &&
      optionKeys.length > definition.constraints.maxSelections
    ) {
      issues.push(issue("METADATA_CONSTRAINT_INVALID", path))
    }
    const otherText = validateOtherText(
      `${path}.otherText`,
      value.otherText,
      definition,
      issues
    )
    return Object.freeze({
      kind: "multi",
      optionKeys,
      ...(otherText === undefined ? {} : { otherText }),
    })
  }

  return undefined
}

export function validateAndNormalizeMetadata(
  values: Readonly<Record<string, MetadataValue>>,
  definitions: readonly ResolvedMetadataDefinition[]
): ServiceGigValidationResult<Readonly<Record<string, MetadataValue>>> {
  const issues: ServiceGigValidationIssue[] = []
  const byKey = new Map(
    definitions.map((definition) => [definition.key, definition])
  )
  const normalized: Record<string, MetadataValue> = {}

  for (const definition of definitions) {
    if (
      definition.required &&
      definition.clientWritable &&
      values[definition.key] === undefined
    ) {
      issues.push(
        issue("METADATA_REQUIRED", `metadataValues.${definition.key}`)
      )
    }
  }

  for (const [key, value] of Object.entries(values)) {
    const path = `metadataValues.${key}`
    const definition = byKey.get(key)
    if (!definition) {
      issues.push(issue("METADATA_UNKNOWN", path))
      continue
    }
    if (!definition.clientWritable) {
      issues.push(issue("METADATA_HIDDEN", path))
      continue
    }
    const result = normalizeMetadataValue(path, value, definition, issues)
    if (result !== undefined) normalized[key] = result
  }

  if (issues.length > 0) return validationFailure(issues)
  const sorted = Object.fromEntries(
    Object.keys(normalized)
      .sort(compareUnicodeCodePoints)
      .map((key) => [key, normalized[key]])
  )
  return validationSuccess(cloneAndDeepFreeze(sorted))
}
