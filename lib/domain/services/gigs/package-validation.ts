import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  issue,
  validationFailure,
  validationSuccess,
  type ServiceGigValidationIssue,
  type ServiceGigValidationResult,
} from "@/lib/domain/services/gigs/issues"
import {
  canonicalizeStoredServiceMoney,
  parseServiceMoney,
  type PricingPolicy,
  type PricingScope,
} from "@/lib/domain/services/gigs/money"
import { servicePackagePricingReferenceKind } from "@/lib/domain/services/gigs/pricing-policy"
import {
  normalizeCanonicalIdArray,
  normalizeCanonicalIdentifier,
  normalizePlainText,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"
import type {
  CanonicalStoredServiceMoney,
  PackageFeatureValue,
  ResolvedPackageFeatureDefinition,
  ResolvedServiceGigValidationContext,
  ServiceGigExtraSelection,
  ServiceGigPackage,
  ServiceGigPackageMode,
} from "@/lib/domain/services/gigs/types"

const canonicalIntegerPattern = /^(?:0|-?[1-9][0-9]*)$/u

export type NormalizedServiceGigCommercialContent = Readonly<{
  packages: readonly ServiceGigPackage[]
  extras: readonly ServiceGigExtraSelection[]
  normalizedMoney: readonly CanonicalStoredServiceMoney[]
}>

function normalizeFeatureValue(
  value: PackageFeatureValue,
  definition: ResolvedPackageFeatureDefinition,
  path: string,
  issues: ServiceGigValidationIssue[]
): PackageFeatureValue | undefined {
  if (definition.type === "boolean") {
    if (value.kind !== "boolean") {
      issues.push(issue("PACKAGE_FEATURE_INVALID", path))
      return undefined
    }
    return Object.freeze({ kind: "boolean", value: value.value })
  }
  if (definition.type === "number") {
    if (
      value.kind !== "integer" ||
      value.value.length > 80 ||
      !canonicalIntegerPattern.test(value.value)
    ) {
      issues.push(issue("PACKAGE_FEATURE_INVALID", path))
      return undefined
    }
    const number = BigInt(value.value)
    if (
      (definition.min !== undefined &&
        Number.isSafeInteger(definition.min) &&
        number < BigInt(definition.min)) ||
      (definition.max !== undefined &&
        Number.isSafeInteger(definition.max) &&
        number > BigInt(definition.max))
    ) {
      issues.push(issue("PACKAGE_FEATURE_INVALID", path))
    }
    return Object.freeze({ kind: "integer", value: value.value })
  }
  if (definition.type === "single-select") {
    if (
      value.kind !== "single" ||
      !definition.options.includes(value.optionKey)
    ) {
      issues.push(issue("PACKAGE_FEATURE_INVALID", path))
      return undefined
    }
    return Object.freeze({
      kind: "single",
      optionKey: normalizeCanonicalIdentifier(value.optionKey),
    })
  }
  if (value.kind !== "multi") {
    issues.push(issue("PACKAGE_FEATURE_INVALID", path))
    return undefined
  }
  if (new Set(value.optionKeys).size !== value.optionKeys.length) {
    issues.push(issue("PACKAGE_FEATURE_INVALID", path))
  }
  let optionKeys: readonly string[]
  try {
    optionKeys = normalizeCanonicalIdArray(value.optionKeys)
  } catch {
    issues.push(issue("PACKAGE_FEATURE_INVALID", path))
    return undefined
  }
  if (optionKeys.some((option) => !definition.options.includes(option))) {
    issues.push(issue("PACKAGE_FEATURE_INVALID", path))
  }
  return Object.freeze({ kind: "multi", optionKeys })
}

function normalizePackageFeatures(
  values: Readonly<Record<string, PackageFeatureValue>>,
  definitions: readonly ResolvedPackageFeatureDefinition[],
  packageIndex: number,
  issues: ServiceGigValidationIssue[]
): Readonly<Record<string, PackageFeatureValue>> {
  const byKey = new Map(
    definitions.map((definition) => [definition.key, definition])
  )
  const output: Record<string, PackageFeatureValue> = {}
  for (const definition of definitions) {
    const value = values[definition.key]
    if (definition.required && value === undefined) {
      issues.push(
        issue(
          "PACKAGE_FEATURE_INVALID",
          `packages.${packageIndex}.featureValues.${definition.key}`
        )
      )
      continue
    }
    if (value !== undefined) {
      const path = `packages.${packageIndex}.featureValues.${definition.key}`
      const normalized = normalizeFeatureValue(value, definition, path, issues)
      if (normalized !== undefined) output[definition.key] = normalized
    }
  }
  for (const key of Object.keys(values)) {
    if (!byKey.has(key)) {
      issues.push(
        issue(
          "PACKAGE_FEATURE_INVALID",
          `packages.${packageIndex}.featureValues.${key}`
        )
      )
    }
  }
  return output
}

function expectedTiers(
  mode: ServiceGigPackageMode,
  count: number
): readonly string[] {
  if (mode === "fixed") return ["fixed"]
  if (mode === "fixed-unit") return ["unit"]
  return ["basic", "standard", "premium"].slice(0, count)
}

export function validateAndNormalizeCommercialContent(
  mode: ServiceGigPackageMode,
  packages: readonly ServiceGigPackage[],
  extras: readonly ServiceGigExtraSelection[],
  context: ResolvedServiceGigValidationContext,
  pricingPolicy: PricingPolicy | null,
  pricingScope?: PricingScope
): ServiceGigValidationResult<NormalizedServiceGigCommercialContent> {
  const issues: ServiceGigValidationIssue[] = []
  const normalizedPackages: ServiceGigPackage[] = []
  const normalizedExtras: ServiceGigExtraSelection[] = []
  const normalizedMoney: CanonicalStoredServiceMoney[] = []

  if (
    (mode === "packages" && (packages.length < 1 || packages.length > 3)) ||
    (mode !== "packages" && packages.length !== 1)
  ) {
    issues.push(issue("PACKAGE_COUNT_INVALID", "packages"))
  }
  const tiers = expectedTiers(mode, packages.length)
  if (packages.some((item, index) => item.tierKey !== tiers[index])) {
    issues.push(issue("PACKAGE_TIER_INVALID", "packages"))
  }
  if (
    new Set(packages.map((item) => item.packageId)).size !== packages.length
  ) {
    issues.push(issue("PACKAGE_DUPLICATE", "packages"))
  }

  for (let index = 0; index < packages.length; index += 1) {
    const item = packages[index]
    const path = `packages.${index}`
    let title = item.title
    let description = item.description
    let packageId = item.packageId
    try {
      packageId = normalizeCanonicalIdentifier(packageId)
      title = normalizePlainText(title, "single-line")
      description = normalizePlainText(description, "multiline")
    } catch {
      issues.push(issue("PACKAGE_FIELD_INVALID", path))
    }
    if (
      unicodeCodePointLength(title) < 1 ||
      unicodeCodePointLength(title) > 80 ||
      unicodeCodePointLength(description) < 1 ||
      unicodeCodePointLength(description) > 1_000 ||
      !Number.isInteger(item.deliveryDays) ||
      item.deliveryDays < 1 ||
      item.deliveryDays > 365 ||
      (item.revisions.kind === "count" &&
        (!Number.isInteger(item.revisions.count) ||
          item.revisions.count < 0 ||
          item.revisions.count > 99))
    ) {
      issues.push(issue("PACKAGE_FIELD_INVALID", path))
    }

    if (mode === "fixed-unit") {
      if (
        item.unit === undefined ||
        !context.allowedUnitKeys.includes(item.unit.unitKey) ||
        !Number.isSafeInteger(item.unit.minimumQuantity) ||
        item.unit.minimumQuantity < 1 ||
        (item.unit.maximumQuantity !== undefined &&
          (!Number.isSafeInteger(item.unit.maximumQuantity) ||
            item.unit.maximumQuantity < item.unit.minimumQuantity))
      ) {
        issues.push(issue("PACKAGE_FIELD_INVALID", `${path}.unit`))
      }
    } else if (item.unit !== undefined) {
      issues.push(issue("PACKAGE_FIELD_INVALID", `${path}.unit`))
    }

    const money = parseServiceMoney(item.price, pricingPolicy, {
      environment: context.environment,
      requirement: "positive",
      scope: {
        ...pricingScope,
        referenceKind: servicePackagePricingReferenceKind(mode),
        categoryKey: context.category.key,
      },
      ...(context.pricingPolicyVersion === null
        ? {}
        : { expectedPolicyVersion: context.pricingPolicyVersion }),
    })
    if (!money.ok) {
      issues.push(issue(money.code, `${path}.price`))
    } else {
      normalizedMoney.push(canonicalizeStoredServiceMoney(money.value))
    }
    normalizedPackages.push({
      ...item,
      packageId,
      title,
      description,
      ...(money.ok ? { price: money.reference } : {}),
      featureValues: normalizePackageFeatures(
        item.featureValues,
        context.packageFeatures,
        index,
        issues
      ),
    })
  }

  if (extras.length > 20) issues.push(issue("EXTRA_INVALID", "extras"))
  if (new Set(extras.map((item) => item.extraKey)).size !== extras.length) {
    issues.push(issue("EXTRA_DUPLICATE", "extras"))
  }
  if (extras.some((item, index) => item.displayOrder !== index)) {
    issues.push(issue("EXTRA_INVALID", "extras"))
  }
  const extrasByKey = new Map(
    context.allowedExtras.map((item) => [item.key, item])
  )
  for (let index = 0; index < extras.length; index += 1) {
    const item = extras[index]
    const path = `extras.${index}`
    const definition = extrasByKey.get(item.extraKey)
    if (
      !definition ||
      !Number.isInteger(item.additionalDeliveryDays) ||
      item.additionalDeliveryDays < 0 ||
      item.additionalDeliveryDays > 365
    ) {
      issues.push(issue("EXTRA_INVALID", path))
    }
    const money = parseServiceMoney(item.priceEffect, pricingPolicy, {
      environment: context.environment,
      requirement: "positive",
      scope: {
        ...pricingScope,
        referenceKind: "paid-extra",
        categoryKey: context.category.key,
      },
      ...(context.pricingPolicyVersion === null
        ? {}
        : { expectedPolicyVersion: context.pricingPolicyVersion }),
    })
    if (!money.ok) {
      issues.push(issue(money.code, `${path}.priceEffect`))
    } else {
      normalizedMoney.push(canonicalizeStoredServiceMoney(money.value))
    }
    normalizedExtras.push({
      ...item,
      ...(money.ok ? { priceEffect: money.reference } : {}),
    })
  }

  const currencies = new Set(normalizedMoney.map((money) => money.currencyCode))
  if (currencies.size > 1) {
    issues.push(issue("MONEY_INVALID", "packages"))
  }

  if (issues.length > 0) return validationFailure(issues)
  return validationSuccess(
    cloneAndDeepFreeze({
      packages: normalizedPackages,
      extras: normalizedExtras,
      normalizedMoney,
    })
  )
}
