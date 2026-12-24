import {
  cloneAndDeepFreeze,
  isPlainRecord,
} from "@/lib/domain/services/gigs/immutability"
import { normalizeCanonicalIdentifier } from "@/lib/domain/services/gigs/normalization"
import type { ServiceGigIssueCode } from "@/lib/domain/services/gigs/issues"
import type {
  CanonicalStoredServiceMoney,
  MoneyReference,
  StoredServiceMoney,
} from "@/lib/domain/services/gigs/types"

const hasOwn = Object.prototype.hasOwnProperty
const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/
const DECIMAL_AMOUNT_PATTERN = /^[0-9]+(?:\.[0-9]+)?$/

const BIGINT_ZERO = BigInt(0)

export const SIGNED_INT64_MIN = BigInt("-9223372036854775808")
export const SIGNED_INT64_MAX = BigInt("9223372036854775807")
export const MAX_MINOR_UNIT_EXPONENT = 18
export const MAX_CANONICAL_MONEY_AMOUNT_LENGTH = 64
export const MAX_PRICING_SCOPED_BOUNDS = 64

export type PricingEnvironment = "production" | "development" | "test"

export type PricingPolicyApprovalStatus =
  "approved" | "draft" | "deprecated" | "revoked"

/** Decimal text that cannot be represented exactly is always rejected. */
export type PricingRoundingRule = "reject-inexact"

export const PRICING_REFERENCE_KINDS = [
  "fixed-base",
  "package",
  "paid-extra",
  "fixed-unit",
] as const

export type PricingReferenceKind = (typeof PRICING_REFERENCE_KINDS)[number]

/**
 * Optional policy selectors. Values use the same canonical identifier format
 * as the rest of the service-gig contract.
 */
export type PricingScope = Readonly<{
  referenceKind?: PricingReferenceKind
  command?: string
  categoryKey?: string
  providerProfileId?: string
}>

export type PricingCurrencyPolicy = Readonly<{
  currencyCode: string
  minorUnitExponent: number
  minimumMinor: bigint
  maximumMinor: bigint
  allowZero: boolean
  allowNegative: boolean
}>

/**
 * A scope-specific override of a currency's generic bounds. A rule must have
 * at least one scope selector; the currency policy remains the generic
 * fallback for callers that do not supply a scope.
 */
export type PricingScopedBounds = Readonly<{
  currencyCode: string
  scope: PricingScope
  minimumMinor: bigint
  maximumMinor: bigint
  allowZero: boolean
  allowNegative: boolean
}>

/**
 * Versioned, approved money policy. Currency exponents are always explicit;
 * no currency-code defaults are inferred by this module.
 */
export type PricingPolicy = Readonly<{
  version: string
  iso4217MetadataVersion: string
  approvalStatus: PricingPolicyApprovalStatus
  compatibleEnvironments: readonly PricingEnvironment[]
  roundingRule: PricingRoundingRule
  currencies: readonly PricingCurrencyPolicy[]
  scopedBounds: readonly PricingScopedBounds[]
}>

export type MoneyRequirement = "positive" | "non-negative" | "signed"

export type ParseServiceMoneyOptions = Readonly<{
  environment: PricingEnvironment
  requirement: MoneyRequirement
  expectedPolicyVersion?: string
  scope?: PricingScope
}>

export type PricingPolicyUnavailableReason =
  | "policy_missing"
  | "policy_invalid"
  | "policy_version_mismatch"
  | "policy_not_approved"
  | "policy_environment_incompatible"
  | "policy_scope_ambiguous"

export type MoneyInvalidReason =
  | "reference_invalid"
  | "currency_invalid"
  | "currency_unsupported"
  | "amount_syntax_invalid"
  | "amount_leading_zero"
  | "amount_negative_zero"
  | "amount_too_long"
  | "fraction_not_allowed"
  | "fraction_precision_exceeded"
  | "amount_outside_int64"
  | "amount_outside_policy_bounds"
  | "zero_not_allowed"
  | "negative_not_allowed"
  | "scope_invalid"
  | "requirement_invalid"
  | "requirement_not_satisfied"

export type ServiceMoneyFailureCode = Extract<
  ServiceGigIssueCode,
  "PRICING_POLICY_UNAVAILABLE" | "MONEY_INVALID"
>

export type ServiceMoneyFailure = Readonly<{
  ok: false
  code: ServiceMoneyFailureCode
  reason: PricingPolicyUnavailableReason | MoneyInvalidReason
}>

export type ServiceMoneySuccess = Readonly<{
  ok: true
  value: StoredServiceMoney
  reference: MoneyReference
}>

export type ParseServiceMoneyResult = ServiceMoneySuccess | ServiceMoneyFailure

type ParsedReference = Readonly<{
  ok: true
  amount: string
  currency: string
}>

type ParsedAmount = Readonly<{
  ok: true
  value: bigint
}>

type ResolvedOptions = Readonly<{
  ok: true
  value: Readonly<{
    environment: PricingEnvironment
    requirement: MoneyRequirement
    expectedPolicyVersion?: string
    scope?: PricingScope
  }>
}>

type ResolvedPolicy = Readonly<{
  ok: true
  value: Readonly<{
    version: string
    iso4217MetadataVersion: string
    roundingRule: PricingRoundingRule
    currencyByCode: ReadonlyMap<string, PricingCurrencyPolicy>
    scopedBounds: readonly PricingScopedBounds[]
  }>
}>

type AppliedPricingBounds = Readonly<{
  minimumMinor: bigint
  maximumMinor: bigint
  allowZero: boolean
  allowNegative: boolean
}>

type ResolvedPricingBounds = Readonly<{
  ok: true
  value: AppliedPricingBounds
}>

function pricingPolicyUnavailable(
  reason: PricingPolicyUnavailableReason
): ServiceMoneyFailure {
  return Object.freeze({
    ok: false as const,
    code: "PRICING_POLICY_UNAVAILABLE" as const,
    reason,
  })
}

function moneyInvalid(reason: MoneyInvalidReason): ServiceMoneyFailure {
  return Object.freeze({
    ok: false as const,
    code: "MONEY_INVALID" as const,
    reason,
  })
}

function readDataRecord(
  value: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = []
): Record<string, unknown> | null {
  if (!isPlainRecord(value)) return null

  const permittedKeys = requiredKeys.concat(optionalKeys)
  const ownKeys = Reflect.ownKeys(value)
  if (
    ownKeys.length < requiredKeys.length ||
    ownKeys.length > permittedKeys.length
  ) {
    return null
  }

  const copy: Record<string, unknown> = Object.create(null) as Record<
    string,
    unknown
  >

  for (const key of ownKeys) {
    if (typeof key !== "string" || !permittedKeys.includes(key)) {
      return null
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (
      !descriptor ||
      !descriptor.enumerable ||
      !hasOwn.call(descriptor, "value")
    ) {
      return null
    }
    copy[key] = descriptor.value
  }

  for (const key of requiredKeys) {
    if (!hasOwn.call(copy, key)) return null
  }

  return copy
}

function readDataArray(value: unknown): readonly unknown[] | null {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype
  ) {
    return null
  }

  const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length")
  if (
    !lengthDescriptor ||
    !hasOwn.call(lengthDescriptor, "value") ||
    typeof lengthDescriptor.value !== "number" ||
    !Number.isSafeInteger(lengthDescriptor.value) ||
    lengthDescriptor.value < 0
  ) {
    return null
  }

  const length = lengthDescriptor.value
  const ownKeys = Reflect.ownKeys(value)
  if (ownKeys.length !== length + 1) return null

  const copy: unknown[] = []
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
    if (
      !descriptor ||
      !descriptor.enumerable ||
      !hasOwn.call(descriptor, "value")
    ) {
      return null
    }
    copy.push(descriptor.value)
  }

  for (const key of ownKeys) {
    if (key === "length") continue
    if (
      typeof key !== "string" ||
      !/^(?:0|[1-9][0-9]*)$/.test(key) ||
      BigInt(key) >= BigInt(length)
    ) {
      return null
    }
  }

  return copy
}

function isPricingEnvironment(value: unknown): value is PricingEnvironment {
  return value === "production" || value === "development" || value === "test"
}

function isMoneyRequirement(value: unknown): value is MoneyRequirement {
  return value === "positive" || value === "non-negative" || value === "signed"
}

function isApprovalStatus(
  value: unknown
): value is PricingPolicyApprovalStatus {
  return (
    value === "approved" ||
    value === "draft" ||
    value === "deprecated" ||
    value === "revoked"
  )
}

function isCanonicalPolicyVersion(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value
  )
}

function isPricingRoundingRule(value: unknown): value is PricingRoundingRule {
  return value === "reject-inexact"
}

function isPricingReferenceKind(
  value: unknown
): value is PricingReferenceKind {
  return (PRICING_REFERENCE_KINDS as readonly unknown[]).includes(value)
}

function isCurrencyCode(value: unknown): value is string {
  return typeof value === "string" && CURRENCY_CODE_PATTERN.test(value)
}

function readCanonicalScopeIdentifier(value: unknown): string | null {
  if (typeof value !== "string") return null

  try {
    return normalizeCanonicalIdentifier(value)
  } catch {
    return null
  }
}

function readPricingScope(value: unknown): PricingScope | null {
  const data = readDataRecord(
    value,
    [],
    ["referenceKind", "command", "categoryKey", "providerProfileId"]
  )
  if (data === null || Object.keys(data).length === 0) return null

  const referenceKind = hasOwn.call(data, "referenceKind")
    ? isPricingReferenceKind(data.referenceKind)
      ? data.referenceKind
      : null
    : undefined
  const command = hasOwn.call(data, "command")
    ? readCanonicalScopeIdentifier(data.command)
    : undefined
  const categoryKey = hasOwn.call(data, "categoryKey")
    ? readCanonicalScopeIdentifier(data.categoryKey)
    : undefined
  const providerProfileId = hasOwn.call(data, "providerProfileId")
    ? readCanonicalScopeIdentifier(data.providerProfileId)
    : undefined
  if (
    referenceKind === null ||
    command === null ||
    categoryKey === null ||
    providerProfileId === null
  ) {
    return null
  }

  return Object.freeze({
    ...(referenceKind === undefined ? {} : { referenceKind }),
    ...(command === undefined ? {} : { command }),
    ...(categoryKey === undefined ? {} : { categoryKey }),
    ...(providerProfileId === undefined ? {} : { providerProfileId }),
  })
}

function scopeSpecificity(scope: PricingScope): number {
  return (
    Number(scope.referenceKind !== undefined) +
    Number(scope.command !== undefined) +
    Number(scope.categoryKey !== undefined) +
    Number(scope.providerProfileId !== undefined)
  )
}

function scopedBoundsKey(currencyCode: string, scope: PricingScope): string {
  return (
    currencyCode +
    "\u0000" +
    (scope.referenceKind ?? "") +
    "\u0000" +
    (scope.command ?? "") +
    "\u0000" +
    (scope.categoryKey ?? "") +
    "\u0000" +
    (scope.providerProfileId ?? "")
  )
}

function scopeMatches(
  rule: PricingScope,
  scope: PricingScope | undefined
): boolean {
  return (
    (rule.referenceKind === undefined ||
      rule.referenceKind === scope?.referenceKind) &&
    (rule.command === undefined || rule.command === scope?.command) &&
    (rule.categoryKey === undefined ||
      rule.categoryKey === scope?.categoryKey) &&
    (rule.providerProfileId === undefined ||
      rule.providerProfileId === scope?.providerProfileId)
  )
}

function asAppliedPricingBounds(
  bounds: Pick<
    PricingCurrencyPolicy,
    "minimumMinor" | "maximumMinor" | "allowZero" | "allowNegative"
  >
): AppliedPricingBounds {
  return Object.freeze({
    minimumMinor: bounds.minimumMinor,
    maximumMinor: bounds.maximumMinor,
    allowZero: bounds.allowZero,
    allowNegative: bounds.allowNegative,
  })
}

function resolvePricingBounds(
  currency: PricingCurrencyPolicy,
  scopedBounds: readonly PricingScopedBounds[],
  scope: PricingScope | undefined
): ResolvedPricingBounds | ServiceMoneyFailure {
  let selected: PricingScopedBounds | undefined
  let selectedSpecificity = 0
  let selectedCount = 0

  for (const current of scopedBounds) {
    if (
      current.currencyCode !== currency.currencyCode ||
      !scopeMatches(current.scope, scope)
    ) {
      continue
    }

    const currentSpecificity = scopeSpecificity(current.scope)
    if (selected === undefined || currentSpecificity > selectedSpecificity) {
      selected = current
      selectedSpecificity = currentSpecificity
      selectedCount = 1
    } else if (currentSpecificity === selectedSpecificity) {
      selectedCount += 1
    }
  }

  if (selectedCount > 1) {
    return pricingPolicyUnavailable("policy_scope_ambiguous")
  }

  return Object.freeze({
    ok: true as const,
    value: asAppliedPricingBounds(selected ?? currency),
  })
}

function resolveOptions(
  options: unknown
): ResolvedOptions | ServiceMoneyFailure {
  const data = readDataRecord(
    options,
    ["environment", "requirement"],
    ["expectedPolicyVersion", "scope"]
  )
  if (
    !data ||
    !isPricingEnvironment(data.environment) ||
    !isMoneyRequirement(data.requirement)
  ) {
    return moneyInvalid("requirement_invalid")
  }

  let expectedPolicyVersion: string | undefined
  if (hasOwn.call(data, "expectedPolicyVersion")) {
    if (!isCanonicalPolicyVersion(data.expectedPolicyVersion)) {
      return moneyInvalid("requirement_invalid")
    }
    expectedPolicyVersion = data.expectedPolicyVersion
  }

  let scope: PricingScope | undefined
  if (hasOwn.call(data, "scope")) {
    const parsedScope = readPricingScope(data.scope)
    if (parsedScope === null) return moneyInvalid("scope_invalid")
    scope = parsedScope
  }

  return Object.freeze({
    ok: true as const,
    value: Object.freeze({
      environment: data.environment,
      requirement: data.requirement,
      ...(expectedPolicyVersion === undefined ? {} : { expectedPolicyVersion }),
      ...(scope === undefined ? {} : { scope }),
    }),
  })
}

function resolvePolicy(
  policy: PricingPolicy | null,
  options: ResolvedOptions["value"]
): ResolvedPolicy | ServiceMoneyFailure {
  if (policy === null) return pricingPolicyUnavailable("policy_missing")

  const data = readDataRecord(policy, [
    "version",
    "iso4217MetadataVersion",
    "approvalStatus",
    "compatibleEnvironments",
    "roundingRule",
    "currencies",
    "scopedBounds",
  ])
  if (
    !data ||
    !isCanonicalPolicyVersion(data.version) ||
    !isCanonicalPolicyVersion(data.iso4217MetadataVersion) ||
    !isApprovalStatus(data.approvalStatus) ||
    !isPricingRoundingRule(data.roundingRule)
  ) {
    return pricingPolicyUnavailable("policy_invalid")
  }

  if (
    options.expectedPolicyVersion !== undefined &&
    data.version !== options.expectedPolicyVersion
  ) {
    return pricingPolicyUnavailable("policy_version_mismatch")
  }
  if (data.approvalStatus !== "approved") {
    return pricingPolicyUnavailable("policy_not_approved")
  }

  const compatibleEnvironments = readDataArray(data.compatibleEnvironments)
  if (compatibleEnvironments === null || compatibleEnvironments.length === 0) {
    return pricingPolicyUnavailable("policy_invalid")
  }
  const environments = new Set<PricingEnvironment>()
  for (const environment of compatibleEnvironments) {
    if (!isPricingEnvironment(environment) || environments.has(environment)) {
      return pricingPolicyUnavailable("policy_invalid")
    }
    environments.add(environment)
  }
  if (!environments.has(options.environment)) {
    return pricingPolicyUnavailable("policy_environment_incompatible")
  }

  const currencies = readDataArray(data.currencies)
  if (currencies === null || currencies.length === 0) {
    return pricingPolicyUnavailable("policy_invalid")
  }

  const currencyByCode = new Map<string, PricingCurrencyPolicy>()
  for (const current of currencies) {
    const currency = readDataRecord(current, [
      "currencyCode",
      "minorUnitExponent",
      "minimumMinor",
      "maximumMinor",
      "allowZero",
      "allowNegative",
    ])
    if (
      !currency ||
      !isCurrencyCode(currency.currencyCode) ||
      typeof currency.minorUnitExponent !== "number" ||
      !Number.isInteger(currency.minorUnitExponent) ||
      currency.minorUnitExponent < 0 ||
      currency.minorUnitExponent > MAX_MINOR_UNIT_EXPONENT ||
      typeof currency.minimumMinor !== "bigint" ||
      typeof currency.maximumMinor !== "bigint" ||
      typeof currency.allowZero !== "boolean" ||
      typeof currency.allowNegative !== "boolean" ||
      currency.minimumMinor < SIGNED_INT64_MIN ||
      currency.maximumMinor > SIGNED_INT64_MAX ||
      currency.minimumMinor > currency.maximumMinor ||
      currencyByCode.has(currency.currencyCode)
    ) {
      return pricingPolicyUnavailable("policy_invalid")
    }

    currencyByCode.set(
      currency.currencyCode,
      Object.freeze({
        currencyCode: currency.currencyCode,
        minorUnitExponent: currency.minorUnitExponent,
        minimumMinor: currency.minimumMinor,
        maximumMinor: currency.maximumMinor,
        allowZero: currency.allowZero,
        allowNegative: currency.allowNegative,
      })
    )
  }

  const scopedBoundsData = readDataArray(data.scopedBounds)
  if (
    scopedBoundsData === null ||
    scopedBoundsData.length > MAX_PRICING_SCOPED_BOUNDS
  ) {
    return pricingPolicyUnavailable("policy_invalid")
  }

  const scopedBounds: PricingScopedBounds[] = []
  const scopedBoundsKeys = new Set<string>()
  for (const current of scopedBoundsData) {
    const bounds = readDataRecord(current, [
      "currencyCode",
      "scope",
      "minimumMinor",
      "maximumMinor",
      "allowZero",
      "allowNegative",
    ])
    if (!bounds) return pricingPolicyUnavailable("policy_invalid")

    const scope = readPricingScope(bounds.scope)
    if (
      !isCurrencyCode(bounds.currencyCode) ||
      !currencyByCode.has(bounds.currencyCode) ||
      scope === null ||
      typeof bounds.minimumMinor !== "bigint" ||
      typeof bounds.maximumMinor !== "bigint" ||
      typeof bounds.allowZero !== "boolean" ||
      typeof bounds.allowNegative !== "boolean" ||
      bounds.minimumMinor < SIGNED_INT64_MIN ||
      bounds.maximumMinor > SIGNED_INT64_MAX ||
      bounds.minimumMinor > bounds.maximumMinor
    ) {
      return pricingPolicyUnavailable("policy_invalid")
    }

    const key = scopedBoundsKey(bounds.currencyCode, scope)
    if (scopedBoundsKeys.has(key)) {
      return pricingPolicyUnavailable("policy_invalid")
    }
    scopedBoundsKeys.add(key)

    scopedBounds.push(
      Object.freeze({
        currencyCode: bounds.currencyCode,
        scope,
        minimumMinor: bounds.minimumMinor,
        maximumMinor: bounds.maximumMinor,
        allowZero: bounds.allowZero,
        allowNegative: bounds.allowNegative,
      })
    )
  }

  return Object.freeze({
    ok: true as const,
    value: Object.freeze({
      version: data.version,
      iso4217MetadataVersion: data.iso4217MetadataVersion,
      roundingRule: data.roundingRule,
      currencyByCode,
      scopedBounds: Object.freeze(scopedBounds),
    }),
  })
}

function parseReference(
  reference: MoneyReference
): ParsedReference | ServiceMoneyFailure {
  const data = readDataRecord(reference, ["amount", "currency"])
  if (
    !data ||
    typeof data.amount !== "string" ||
    typeof data.currency !== "string"
  ) {
    return moneyInvalid("reference_invalid")
  }
  if (!isCurrencyCode(data.currency)) return moneyInvalid("currency_invalid")

  return Object.freeze({
    ok: true as const,
    amount: data.amount,
    currency: data.currency,
  })
}

function parseCanonicalDecimalToMinorUnits(
  amount: string,
  exponent: number,
  roundingRule: PricingRoundingRule
): ParsedAmount | ServiceMoneyFailure {
  if (amount.length > MAX_CANONICAL_MONEY_AMOUNT_LENGTH) {
    return moneyInvalid("amount_too_long")
  }

  const negative = amount.startsWith("-")
  const unsignedAmount = negative ? amount.slice(1) : amount
  if (!DECIMAL_AMOUNT_PATTERN.test(unsignedAmount)) {
    return moneyInvalid("amount_syntax_invalid")
  }

  const parts = unsignedAmount.split(".")
  const integerPart = parts[0]
  const fractionPart = parts[1]
  if (integerPart.length > 1 && integerPart.startsWith("0")) {
    return moneyInvalid("amount_leading_zero")
  }
  if (negative && /^0(?:\.0+)?$/.test(unsignedAmount)) {
    return moneyInvalid("amount_negative_zero")
  }
  if (exponent === 0 && fractionPart !== undefined) {
    return moneyInvalid("fraction_not_allowed")
  }
  if (
    roundingRule === "reject-inexact" &&
    fractionPart !== undefined &&
    fractionPart.length > exponent
  ) {
    return moneyInvalid("fraction_precision_exceeded")
  }

  const normalizedFraction =
    fractionPart === undefined
      ? "".padEnd(exponent, "0")
      : fractionPart.padEnd(exponent, "0")
  const absoluteMinor = BigInt(integerPart + normalizedFraction)
  const value = negative ? -absoluteMinor : absoluteMinor
  if (value < SIGNED_INT64_MIN || value > SIGNED_INT64_MAX) {
    return moneyInvalid("amount_outside_int64")
  }

  return Object.freeze({ ok: true as const, value })
}

function readStoredServiceMoney(
  value: StoredServiceMoney
): StoredServiceMoney | null {
  const data = readDataRecord(value, [
    "currencyCode",
    "amountMinor",
    "minorUnitExponent",
    "pricingPolicyVersion",
  ])
  if (
    !data ||
    !isCurrencyCode(data.currencyCode) ||
    typeof data.amountMinor !== "bigint" ||
    data.amountMinor < SIGNED_INT64_MIN ||
    data.amountMinor > SIGNED_INT64_MAX ||
    typeof data.minorUnitExponent !== "number" ||
    !Number.isInteger(data.minorUnitExponent) ||
    data.minorUnitExponent < 0 ||
    data.minorUnitExponent > MAX_MINOR_UNIT_EXPONENT ||
    !isCanonicalPolicyVersion(data.pricingPolicyVersion)
  ) {
    return null
  }

  return Object.freeze({
    currencyCode: data.currencyCode,
    amountMinor: data.amountMinor,
    minorUnitExponent: data.minorUnitExponent,
    pricingPolicyVersion: data.pricingPolicyVersion,
  })
}

function renderCanonicalDecimal(amountMinor: bigint, exponent: number): string {
  const negative = amountMinor < BIGINT_ZERO
  const absolute = (negative ? -amountMinor : amountMinor).toString()
  if (exponent === 0) return negative ? "-" + absolute : absolute

  const padded = absolute.padStart(exponent + 1, "0")
  const integerPart = padded.slice(0, -exponent)
  const fractionPart = padded.slice(-exponent).replace(/0+$/u, "")
  const rendered = fractionPart ? integerPart + "." + fractionPart : integerPart
  return negative ? "-" + rendered : rendered
}

/**
 * Parses canonical user-facing money into explicit minor units under a
 * versioned pricing policy. It never infers a currency exponent or converts
 * amount text through Number.
 */
export function parseServiceMoney(
  reference: MoneyReference,
  policy: PricingPolicy | null,
  options: ParseServiceMoneyOptions
): ParseServiceMoneyResult {
  const resolvedOptions = resolveOptions(options)
  if (!resolvedOptions.ok) return resolvedOptions

  const resolvedPolicy = resolvePolicy(policy, resolvedOptions.value)
  if (!resolvedPolicy.ok) return resolvedPolicy

  const parsedReference = parseReference(reference)
  if (!parsedReference.ok) return parsedReference

  const currencyPolicy = resolvedPolicy.value.currencyByCode.get(
    parsedReference.currency
  )
  if (!currencyPolicy) return moneyInvalid("currency_unsupported")

  const resolvedBounds = resolvePricingBounds(
    currencyPolicy,
    resolvedPolicy.value.scopedBounds,
    resolvedOptions.value.scope
  )
  if (!resolvedBounds.ok) return resolvedBounds

  const parsedAmount = parseCanonicalDecimalToMinorUnits(
    parsedReference.amount,
    currencyPolicy.minorUnitExponent,
    resolvedPolicy.value.roundingRule
  )
  if (!parsedAmount.ok) return parsedAmount

  if (
    parsedAmount.value < resolvedBounds.value.minimumMinor ||
    parsedAmount.value > resolvedBounds.value.maximumMinor
  ) {
    return moneyInvalid("amount_outside_policy_bounds")
  }
  if (parsedAmount.value === BIGINT_ZERO && !resolvedBounds.value.allowZero) {
    return moneyInvalid("zero_not_allowed")
  }
  if (parsedAmount.value < BIGINT_ZERO && !resolvedBounds.value.allowNegative) {
    return moneyInvalid("negative_not_allowed")
  }
  if (
    (resolvedOptions.value.requirement === "positive" &&
      parsedAmount.value <= BIGINT_ZERO) ||
    (resolvedOptions.value.requirement === "non-negative" &&
      parsedAmount.value < BIGINT_ZERO)
  ) {
    return moneyInvalid("requirement_not_satisfied")
  }

  const value = cloneAndDeepFreeze<StoredServiceMoney>({
    currencyCode: currencyPolicy.currencyCode,
    amountMinor: parsedAmount.value,
    minorUnitExponent: currencyPolicy.minorUnitExponent,
    pricingPolicyVersion: resolvedPolicy.value.version,
  })

  return Object.freeze({
    ok: true as const,
    value,
    reference: formatServiceMoney(value),
  })
}

/**
 * Renders explicitly stored minor units as the sole accepted decimal syntax.
 */
export function formatServiceMoney(value: StoredServiceMoney): MoneyReference {
  const stored = readStoredServiceMoney(value)
  if (!stored) throw new TypeError("Stored service money is invalid")

  return cloneAndDeepFreeze<MoneyReference>({
    amount: renderCanonicalDecimal(
      stored.amountMinor,
      stored.minorUnitExponent
    ),
    currency: stored.currencyCode,
  })
}

/**
 * Converts bigint minor units into a JSON-safe canonical representation.
 */
export function canonicalizeStoredServiceMoney(
  value: StoredServiceMoney
): CanonicalStoredServiceMoney {
  const stored = readStoredServiceMoney(value)
  if (!stored) throw new TypeError("Stored service money is invalid")

  return cloneAndDeepFreeze<CanonicalStoredServiceMoney>({
    currencyCode: stored.currencyCode,
    amountMinor: stored.amountMinor.toString(),
    minorUnitExponent: stored.minorUnitExponent,
    pricingPolicyVersion: stored.pricingPolicyVersion,
  })
}
