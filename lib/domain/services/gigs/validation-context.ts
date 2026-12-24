import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  normalizeCanonicalIdentifier,
  normalizeSafeObjectKey,
} from "@/lib/domain/services/gigs/normalization"
import { createResolvedReleaseRef } from "@/lib/domain/services/gigs/release-reference"
import type {
  ResolvedMetadataDefinition,
  ResolvedPackageFeatureDefinition,
  ResolvedServiceGigValidationContext,
} from "@/lib/domain/services/gigs/types"

const metadataTypes = new Set<ResolvedMetadataDefinition["type"]>([
  "boolean",
  "number",
  "string",
  "single-select",
  "multi-select",
  "string-list",
  "text",
  "textarea",
  "files",
])

const packageFeatureTypes = new Set<ResolvedPackageFeatureDefinition["type"]>([
  "boolean",
  "number",
  "single-select",
  "multi-select",
])

const constraintKeys = [
  "min",
  "max",
  "step",
  "integerOnly",
  "maxSelections",
  "allowOtherText",
  "otherTextMaxLen",
  "maxLength",
  "minLength",
] as const

function assertKeys(
  value: object,
  required: readonly string[],
  optional: readonly string[] = [],
  label: string
): void {
  const permitted = new Set([...required, ...optional])
  const keys = Reflect.ownKeys(value)
  if (
    keys.some((key) => typeof key !== "string" || !permitted.has(key)) ||
    required.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    throw new TypeError(`${label} has an unsupported field`)
  }
}

function assertBoundedArray(
  value: readonly unknown[],
  maximum: number,
  label: string
): void {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new TypeError(`${label} is not a bounded array`)
  }
}

function assertUniqueKeys(
  name: string,
  values: readonly Readonly<{ key: string }>[]
): void {
  const keys = new Set<string>()
  for (const value of values) {
    if (keys.has(value.key)) {
      throw new TypeError(`Duplicate ${name} key`)
    }
    keys.add(value.key)
  }
}

function normalizedOptions(
  values: readonly string[],
  label = "option"
): readonly string[] {
  assertBoundedArray(values, 200, `${label} values`)
  const seen = new Set<string>()
  const output: string[] = []
  for (const value of values) {
    const normalized = normalizeCanonicalIdentifier(value)
    if (seen.has(normalized)) throw new TypeError(`Duplicate ${label} key`)
    seen.add(normalized)
    output.push(normalized)
  }
  return output
}

function assertConstraintNumber(key: string, value: number | undefined): void {
  if (value === undefined) return
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`Metadata constraint ${key} must be a safe integer`)
  }
  if (
    (key === "step" && value <= 0) ||
    ((key === "maxSelections" ||
      key === "otherTextMaxLen" ||
      key === "maxLength" ||
      key === "minLength") &&
      value < 0)
  ) {
    throw new TypeError(`Metadata constraint ${key} is out of range`)
  }
}

function normalizeMetadataDefinition(
  definition: ResolvedMetadataDefinition
): ResolvedMetadataDefinition {
  assertKeys(
    definition,
    ["key", "type", "required", "clientWritable", "options", "constraints"],
    [],
    "Metadata definition"
  )
  assertKeys(definition.constraints, [], constraintKeys, "Metadata constraints")
  if (
    !metadataTypes.has(definition.type) ||
    typeof definition.required !== "boolean" ||
    typeof definition.clientWritable !== "boolean"
  ) {
    throw new TypeError("Metadata definition is invalid")
  }
  for (const key of [
    "min",
    "max",
    "step",
    "maxSelections",
    "otherTextMaxLen",
    "maxLength",
    "minLength",
  ] as const) {
    assertConstraintNumber(key, definition.constraints[key])
  }
  for (const key of ["integerOnly", "allowOtherText"] as const) {
    const value = definition.constraints[key]
    if (value !== undefined && typeof value !== "boolean") {
      throw new TypeError(`Metadata constraint ${key} must be boolean`)
    }
  }
  if (
    definition.constraints.min !== undefined &&
    definition.constraints.max !== undefined &&
    definition.constraints.min > definition.constraints.max
  ) {
    throw new TypeError("Metadata minimum exceeds maximum")
  }
  if (
    definition.constraints.minLength !== undefined &&
    definition.constraints.maxLength !== undefined &&
    definition.constraints.minLength > definition.constraints.maxLength
  ) {
    throw new TypeError("Metadata minimum length exceeds maximum length")
  }
  return {
    key: normalizeSafeObjectKey(definition.key),
    type: definition.type,
    required: definition.required,
    clientWritable: definition.clientWritable,
    options: normalizedOptions(definition.options, "metadata option"),
    constraints: { ...definition.constraints },
  }
}

function normalizePackageFeature(
  definition: ResolvedPackageFeatureDefinition
): ResolvedPackageFeatureDefinition {
  assertKeys(
    definition,
    ["key", "type", "required", "options"],
    ["min", "max", "integerOnly"],
    "Package feature definition"
  )
  if (
    !packageFeatureTypes.has(definition.type) ||
    typeof definition.required !== "boolean" ||
    (definition.integerOnly !== undefined &&
      typeof definition.integerOnly !== "boolean")
  ) {
    throw new TypeError("Package feature definition is invalid")
  }
  for (const value of [definition.min, definition.max]) {
    if (value !== undefined && !Number.isSafeInteger(value)) {
      throw new TypeError("Package feature constraints must be safe integers")
    }
  }
  if (
    definition.min !== undefined &&
    definition.max !== undefined &&
    definition.min > definition.max
  ) {
    throw new TypeError("Package feature minimum exceeds maximum")
  }
  return {
    key: normalizeSafeObjectKey(definition.key),
    type: definition.type,
    required: definition.required,
    options: normalizedOptions(definition.options, "package feature option"),
    ...(definition.min === undefined ? {} : { min: definition.min }),
    ...(definition.max === undefined ? {} : { max: definition.max }),
    ...(definition.integerOnly === undefined
      ? {}
      : { integerOnly: definition.integerOnly }),
  }
}

function normalizePolicyVersion(
  value: string | null,
  label: string
): string | null {
  if (value === null) return null
  try {
    return normalizeCanonicalIdentifier(value)
  } catch {
    throw new TypeError(`${label} policy version is invalid`)
  }
}

/**
 * Builds the exact bounded, already-resolved validator input. This function
 * never loads or selects a taxonomy/schema release and never retains unknown
 * fields from an adapter or candidate artifact.
 */
export function createResolvedServiceGigValidationContext(
  input: ResolvedServiceGigValidationContext
): ResolvedServiceGigValidationContext {
  const contextKeys = [
    "environment",
    "releaseAccess",
    "releaseUsage",
    "taxonomyRelease",
    "gigSchemaRelease",
    "briefSchemaRelease",
    "category",
    "skills",
    "metadataDefinitions",
    "serviceType",
    "packageFeatures",
    "allowedExtras",
    "allowedUnitKeys",
    "buyerRequirements",
    "contactPolicyVersion",
    "pricingPolicyVersion",
    "retentionPolicyVersion",
  ] as const
  assertKeys(input, contextKeys, [], "Service Gig validation context")
  const source = cloneAndDeepFreeze(input)
  if (
    !["production", "development", "test"].includes(source.environment) ||
    !["published-only", "candidate-review"].includes(source.releaseAccess) ||
    !["new-draft", "existing-draft"].includes(source.releaseUsage)
  ) {
    throw new TypeError("Validation context access mode is invalid")
  }
  if (
    source.releaseAccess === "candidate-review" &&
    source.environment === "production"
  ) {
    throw new TypeError("Candidate review is unavailable in production")
  }
  if (
    source.taxonomyRelease.kind !== "service-taxonomy" ||
    source.gigSchemaRelease.kind !== "service-gig-schema" ||
    (source.briefSchemaRelease !== null &&
      source.briefSchemaRelease.kind !== "service-brief-schema")
  ) {
    throw new TypeError("Release kind does not match validation context slot")
  }

  assertKeys(
    source.category,
    ["key", "domain", "nodeType", "selectable", "active"],
    [],
    "Service category"
  )
  if (
    source.category.domain !== "services" ||
    source.category.nodeType !== "leaf" ||
    source.category.selectable !== true ||
    typeof source.category.active !== "boolean"
  ) {
    throw new TypeError("Service category contract is invalid")
  }

  assertBoundedArray(source.skills, 500, "Skills")
  assertBoundedArray(source.metadataDefinitions, 100, "Metadata definitions")
  assertBoundedArray(source.packageFeatures, 100, "Package features")
  assertBoundedArray(source.allowedExtras, 20, "Allowed extras")
  assertBoundedArray(source.allowedUnitKeys, 100, "Allowed unit keys")
  assertBoundedArray(source.buyerRequirements, 100, "Buyer requirements")

  const metadataDefinitions = source.metadataDefinitions.map(
    normalizeMetadataDefinition
  )
  const packageFeatures = source.packageFeatures.map(normalizePackageFeature)
  const skills = source.skills.map((skill) => {
    assertKeys(skill, ["id", "active", "categoryKeys"], [], "Skill")
    if (typeof skill.active !== "boolean") {
      throw new TypeError("Skill activity is invalid")
    }
    return {
      id: normalizeCanonicalIdentifier(skill.id),
      active: skill.active,
      categoryKeys: normalizedOptions(skill.categoryKeys, "skill category"),
    }
  })
  const allowedExtras = source.allowedExtras.map((extra) => {
    assertKeys(extra, ["key", "allowZeroEffect"], [], "Allowed extra")
    if (typeof extra.allowZeroEffect !== "boolean") {
      throw new TypeError("Allowed extra policy is invalid")
    }
    return {
      key: normalizeCanonicalIdentifier(extra.key),
      allowZeroEffect: extra.allowZeroEffect,
    }
  })
  const buyerRequirements = source.buyerRequirements.map((definition) => {
    assertKeys(definition, ["key", "required"], [], "Buyer requirement")
    if (typeof definition.required !== "boolean") {
      throw new TypeError("Buyer requirement is invalid")
    }
    return {
      key: normalizeCanonicalIdentifier(definition.key),
      required: definition.required,
    }
  })

  assertUniqueKeys("metadata", metadataDefinitions)
  assertUniqueKeys("package feature", packageFeatures)
  assertUniqueKeys("extra", allowedExtras)
  assertUniqueKeys("buyer requirement", buyerRequirements)
  if (new Set(skills.map((skill) => skill.id)).size !== skills.length) {
    throw new TypeError("Duplicate skill ID")
  }

  assertKeys(
    source.serviceType,
    ["required", "allowedValues"],
    ["groupKey"],
    "Service type"
  )
  if (typeof source.serviceType.required !== "boolean") {
    throw new TypeError("Service type requiredness is invalid")
  }
  if (
    (source.serviceType.required &&
      (source.serviceType.groupKey === undefined ||
        source.serviceType.allowedValues.length === 0)) ||
    (!source.serviceType.required &&
      (source.serviceType.groupKey !== undefined ||
        source.serviceType.allowedValues.length > 0))
  ) {
    throw new TypeError("Service type contract is inconsistent")
  }

  return cloneAndDeepFreeze({
    environment: source.environment,
    releaseAccess: source.releaseAccess,
    releaseUsage: source.releaseUsage,
    taxonomyRelease: createResolvedReleaseRef(source.taxonomyRelease),
    gigSchemaRelease: createResolvedReleaseRef(source.gigSchemaRelease),
    briefSchemaRelease:
      source.briefSchemaRelease === null
        ? null
        : createResolvedReleaseRef(source.briefSchemaRelease),
    category: {
      key: normalizeCanonicalIdentifier(source.category.key),
      domain: "services" as const,
      nodeType: "leaf" as const,
      selectable: true as const,
      active: source.category.active,
    },
    skills,
    metadataDefinitions,
    serviceType: {
      required: source.serviceType.required,
      ...(source.serviceType.groupKey === undefined
        ? {}
        : {
            groupKey: normalizeCanonicalIdentifier(source.serviceType.groupKey),
          }),
      allowedValues: normalizedOptions(
        source.serviceType.allowedValues,
        "service type"
      ),
    },
    packageFeatures,
    allowedExtras,
    allowedUnitKeys: normalizedOptions(source.allowedUnitKeys, "unit"),
    buyerRequirements,
    contactPolicyVersion: normalizePolicyVersion(
      source.contactPolicyVersion,
      "Contact"
    ),
    pricingPolicyVersion: normalizePolicyVersion(
      source.pricingPolicyVersion,
      "Pricing"
    ),
    retentionPolicyVersion: normalizePolicyVersion(
      source.retentionPolicyVersion,
      "Retention"
    ),
  })
}
