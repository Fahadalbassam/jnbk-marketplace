import type { ProviderServiceTypeScope } from "@/lib/domain/providers/types"
import type { Locale } from "@/lib/i18n/locales"
import {
  getProviderWorkFocusReleaseIds,
  isEnabledProviderWorkFocusLeaf,
} from "@/lib/taxonomy/provider-work-focus"
import { resolveServiceGigWizard } from "@/lib/taxonomy/services"

/**
 * Narrow published-only provider service-type authority.
 *
 * Provider work focus is strictly narrower than Gig creation: a category must be
 * an `ENABLED` provider leaf *and* resolve under the current published Gig
 * contract. Candidate-review authority is structurally unreachable from here,
 * and no caller may supply release identity.
 */

/** Canonical keys are locale-independent; labels are projection-only. */
const CANONICAL_LOCALE: Locale = "en"

export const MAX_PROVIDER_SERVICE_TYPE_SCOPES = 5

export const PROVIDER_SERVICE_TYPE_REJECTIONS = Object.freeze([
  "CATEGORY_REQUIRED",
  "CATEGORY_UNRESOLVABLE",
  "SCOPE_STRUCTURE_INVALID",
  "SCOPE_TOO_MANY",
  "SCOPE_CATEGORY_NOT_SELECTED",
  "SCOPE_CATEGORY_DUPLICATE",
  "SCOPE_NOT_ALLOWED",
  "SCOPE_MISSING",
  "SCOPE_GROUP_MISMATCH",
  "SCOPE_VALUE_REQUIRED",
  "SCOPE_VALUE_DUPLICATE",
  "SCOPE_VALUE_NOT_ALLOWED",
] as const)

export type ProviderServiceTypeRejection =
  (typeof PROVIDER_SERVICE_TYPE_REJECTIONS)[number]

export type ProviderServiceTypeScopeResult =
  | Readonly<{ ok: true; value: readonly ProviderServiceTypeScope[] }>
  | Readonly<{ ok: false; rejection: ProviderServiceTypeRejection }>

export type ProviderServiceTypeAllowedValue = Readonly<{
  valueKey: string
  label: string
}>

export type ProviderServiceTypeRequirement = Readonly<{
  categoryKey: string
  required: boolean
  groupKey: string | null
  groupLabel: string | null
  allowedValues: readonly ProviderServiceTypeAllowedValue[]
}>

/**
 * Persisted scope partitions during a category pivot. `DATA_INTEGRITY` covers
 * persisted data that canonicalization could never have produced, which is never
 * silently removable owner data.
 */
export type ProviderServiceTypeScopePartition =
  | Readonly<{
      status: "OK"
      compatible: readonly ProviderServiceTypeScope[]
      removesIncompatible: boolean
    }>
  | Readonly<{ status: "DATA_INTEGRITY" }>

type PublishedServiceTypeContract = Readonly<{
  categoryKey: string
  required: boolean
  groupKey: string | null
  allowedValueKeys: readonly string[]
  allowedValueKeySet: ReadonlySet<string>
}>

const EMPTY_ALLOWED_VALUES: readonly ProviderServiceTypeAllowedValue[] =
  Object.freeze([])
const EMPTY_SCOPES: readonly ProviderServiceTypeScope[] = Object.freeze([])
const EMPTY_KEY_SET: ReadonlySet<string> = Object.freeze(
  new Set<string>()
) as ReadonlySet<string>

let cachedBundleId: string | null = null
let cachedContracts: Map<string, PublishedServiceTypeContract> | null = null

function contractCache(): Map<string, PublishedServiceTypeContract> {
  const bundleId = getProviderWorkFocusReleaseIds().bundle
  if (cachedContracts === null || cachedBundleId !== bundleId) {
    cachedContracts = new Map<string, PublishedServiceTypeContract>()
    cachedBundleId = bundleId
  }
  return cachedContracts
}

function requireGovernedLabel(value: unknown, context: string): string {
  if (typeof value !== "string" || value.trim().length < 1) {
    throw new TypeError(
      `Governed service type label is missing from the published authority: ${context}`
    )
  }
  return value
}

function buildContract(categoryKey: string): PublishedServiceTypeContract {
  if (!isEnabledProviderWorkFocusLeaf(categoryKey)) {
    throw new TypeError(
      `Category is not an enabled provider work focus leaf: ${categoryKey}`
    )
  }

  const { serviceType } = resolveServiceGigWizard(
    categoryKey,
    CANONICAL_LOCALE,
    "published-only"
  )
  if (serviceType.required !== true) {
    return Object.freeze({
      categoryKey,
      required: false,
      groupKey: null,
      allowedValueKeys: Object.freeze([]),
      allowedValueKeySet: EMPTY_KEY_SET,
    })
  }

  const { groupKey, allowedValues } = serviceType
  if (
    typeof groupKey !== "string" ||
    groupKey.trim().length < 1 ||
    !Array.isArray(allowedValues) ||
    allowedValues.length < 1 ||
    allowedValues.some(
      (value) => typeof value !== "string" || value.trim().length < 1
    )
  ) {
    throw new TypeError(
      `Published service type contract is incomplete for ${categoryKey}`
    )
  }

  const allowedValueKeySet = new Set(allowedValues)
  if (allowedValueKeySet.size !== allowedValues.length) {
    throw new TypeError(
      `Published service type contract has duplicate values for ${categoryKey}`
    )
  }

  return Object.freeze({
    categoryKey,
    required: true,
    groupKey,
    allowedValueKeys: Object.freeze([...allowedValues]),
    allowedValueKeySet,
  })
}

function requireContract(categoryKey: string): PublishedServiceTypeContract {
  const cache = contractCache()
  const cached = cache.get(categoryKey)
  if (cached) return cached
  const built = buildContract(categoryKey)
  cache.set(categoryKey, built)
  return built
}

function tryContract(categoryKey: string): PublishedServiceTypeContract | null {
  try {
    return requireContract(categoryKey)
  } catch {
    return null
  }
}

/**
 * Owner-safe published requirement for one selected category. Throws for any
 * category the current published authority cannot resolve, and for blank
 * governed labels, so callers fail closed instead of rendering raw keys.
 */
export function resolveProviderServiceTypeRequirement(
  categoryKey: unknown,
  locale: Locale
): ProviderServiceTypeRequirement {
  if (typeof categoryKey !== "string") {
    throw new TypeError("Unknown provider service type category key")
  }

  const contract = requireContract(categoryKey)
  if (!contract.required) {
    return Object.freeze({
      categoryKey: contract.categoryKey,
      required: false,
      groupKey: null,
      groupLabel: null,
      allowedValues: EMPTY_ALLOWED_VALUES,
    })
  }

  const { serviceType } = resolveServiceGigWizard(
    categoryKey,
    locale,
    "published-only"
  )
  const localized = serviceType.allowedValuesLocalized
  if (
    serviceType.required !== true ||
    serviceType.groupKey !== contract.groupKey ||
    !Array.isArray(localized) ||
    localized.length !== contract.allowedValueKeys.length ||
    localized.some(
      (entry, index) => entry.value !== contract.allowedValueKeys[index]
    )
  ) {
    throw new TypeError(
      `Published service type contract is locale-unstable for ${categoryKey}`
    )
  }

  return Object.freeze({
    categoryKey: contract.categoryKey,
    required: true,
    groupKey: contract.groupKey,
    groupLabel: requireGovernedLabel(
      serviceType.groupLabel,
      `${categoryKey}.groupLabel`
    ),
    allowedValues: Object.freeze(
      localized.map((entry) =>
        Object.freeze({
          valueKey: entry.value,
          label: requireGovernedLabel(
            entry.label,
            `${categoryKey}.${entry.value}`
          ),
        })
      )
    ),
  })
}

function reject(
  rejection: ProviderServiceTypeRejection
): ProviderServiceTypeScopeResult {
  return Object.freeze({ ok: false, rejection })
}

function compareKeys(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

type StructuralScope = Readonly<{
  categoryKey: string
  groupKey: string
  valueKeys: readonly string[]
}>

/**
 * Structural read of one candidate scope. Deliberately does not coerce: a
 * non-string key, a missing array, or an unknown field is a rejection, never a
 * silently repaired value.
 */
function readStructuralScope(value: unknown): StructuralScope | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (
    keys.length !== 3 ||
    !keys.includes("categoryKey") ||
    !keys.includes("groupKey") ||
    !keys.includes("valueKeys")
  ) {
    return null
  }
  const { categoryKey, groupKey, valueKeys } = record
  if (
    typeof categoryKey !== "string" ||
    categoryKey.trim().length < 1 ||
    typeof groupKey !== "string" ||
    groupKey.trim().length < 1 ||
    !Array.isArray(valueKeys) ||
    valueKeys.some(
      (entry) => typeof entry !== "string" || entry.trim().length < 1
    )
  ) {
    return null
  }
  return Object.freeze({
    categoryKey,
    groupKey,
    valueKeys: valueKeys as readonly string[],
  })
}

/**
 * The single authority for whether a service-type selection satisfies the
 * current published contract for a given set of selected categories.
 *
 * Returns the canonical, deterministically sorted scopes on success. Locale
 * never changes the semantic result.
 */
export function validateProviderServiceTypeScopes(
  selectedCategoryKeys: readonly string[],
  submittedScopes: unknown
): ProviderServiceTypeScopeResult {
  if (!Array.isArray(selectedCategoryKeys) || selectedCategoryKeys.length < 1) {
    return reject("CATEGORY_REQUIRED")
  }
  if (!Array.isArray(submittedScopes)) {
    return reject("SCOPE_STRUCTURE_INVALID")
  }
  if (submittedScopes.length > MAX_PROVIDER_SERVICE_TYPE_SCOPES) {
    return reject("SCOPE_TOO_MANY")
  }

  const selected = new Set<string>()
  const contracts = new Map<string, PublishedServiceTypeContract>()
  for (const categoryKey of selectedCategoryKeys) {
    if (typeof categoryKey !== "string") {
      return reject("CATEGORY_UNRESOLVABLE")
    }
    const contract = tryContract(categoryKey)
    if (contract === null) {
      return reject("CATEGORY_UNRESOLVABLE")
    }
    selected.add(categoryKey)
    contracts.set(categoryKey, contract)
  }

  const canonical: ProviderServiceTypeScope[] = []
  const seenCategories = new Set<string>()
  for (const candidate of submittedScopes) {
    const scope = readStructuralScope(candidate)
    if (scope === null) {
      return reject("SCOPE_STRUCTURE_INVALID")
    }
    if (!selected.has(scope.categoryKey)) {
      return reject("SCOPE_CATEGORY_NOT_SELECTED")
    }
    if (seenCategories.has(scope.categoryKey)) {
      return reject("SCOPE_CATEGORY_DUPLICATE")
    }
    seenCategories.add(scope.categoryKey)

    const contract = contracts.get(scope.categoryKey)
    if (contract === undefined) {
      return reject("CATEGORY_UNRESOLVABLE")
    }
    if (!contract.required) {
      return reject("SCOPE_NOT_ALLOWED")
    }
    if (scope.groupKey !== contract.groupKey) {
      return reject("SCOPE_GROUP_MISMATCH")
    }
    if (scope.valueKeys.length < 1) {
      return reject("SCOPE_VALUE_REQUIRED")
    }

    const seenValues = new Set<string>()
    for (const valueKey of scope.valueKeys) {
      if (seenValues.has(valueKey)) {
        return reject("SCOPE_VALUE_DUPLICATE")
      }
      if (!contract.allowedValueKeySet.has(valueKey)) {
        return reject("SCOPE_VALUE_NOT_ALLOWED")
      }
      seenValues.add(valueKey)
    }

    canonical.push(
      Object.freeze({
        categoryKey: scope.categoryKey,
        groupKey: contract.groupKey as string,
        valueKeys: Object.freeze([...scope.valueKeys].sort(compareKeys)),
      })
    )
  }

  for (const [categoryKey, contract] of contracts) {
    if (contract.required && !seenCategories.has(categoryKey)) {
      return reject("SCOPE_MISSING")
    }
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze(
      canonical.sort((left, right) =>
        compareKeys(left.categoryKey, right.categoryKey)
      )
    ),
  })
}

/**
 * The shared category-aware completeness predicate. Both
 * `collectMandatoryContentSteps` and `isProfileContentCompleteForActivation`
 * consume this exact function so the two can never drift apart.
 */
export function areProviderServiceTypeScopesComplete(
  selectedCategoryKeys: readonly string[],
  persistedScopes: readonly ProviderServiceTypeScope[]
): boolean {
  return validateProviderServiceTypeScopes(selectedCategoryKeys, persistedScopes)
    .ok
}

/**
 * Server-computed pivot partition. The browser never names which persisted
 * scope survives; it may only confirm that the server-proven incompatible
 * remainder may be dropped.
 */
export function partitionProviderServiceTypeScopes(
  intendedCategoryKeys: readonly string[],
  persistedScopes: readonly ProviderServiceTypeScope[]
): ProviderServiceTypeScopePartition {
  if (!Array.isArray(persistedScopes)) {
    return Object.freeze({ status: "DATA_INTEGRITY" as const })
  }

  const intended = new Set(intendedCategoryKeys)
  const seenCategories = new Set<string>()
  const compatible: ProviderServiceTypeScope[] = []
  let removesIncompatible = false

  for (const candidate of persistedScopes) {
    const scope = readStructuralScope(candidate)
    if (scope === null || scope.valueKeys.length < 1) {
      return Object.freeze({ status: "DATA_INTEGRITY" as const })
    }
    if (new Set(scope.valueKeys).size !== scope.valueKeys.length) {
      return Object.freeze({ status: "DATA_INTEGRITY" as const })
    }
    if (seenCategories.has(scope.categoryKey)) {
      return Object.freeze({ status: "DATA_INTEGRITY" as const })
    }
    seenCategories.add(scope.categoryKey)

    const contract = intended.has(scope.categoryKey)
      ? tryContract(scope.categoryKey)
      : null
    const survives =
      contract !== null &&
      contract.required &&
      scope.groupKey === contract.groupKey &&
      scope.valueKeys.every((valueKey) =>
        contract.allowedValueKeySet.has(valueKey)
      )

    if (!survives) {
      removesIncompatible = true
      continue
    }

    compatible.push(
      Object.freeze({
        categoryKey: scope.categoryKey,
        groupKey: scope.groupKey,
        valueKeys: Object.freeze([...scope.valueKeys].sort(compareKeys)),
      })
    )
  }

  return Object.freeze({
    status: "OK" as const,
    compatible:
      compatible.length < 1
        ? EMPTY_SCOPES
        : Object.freeze(
            compatible.sort((left, right) =>
              compareKeys(left.categoryKey, right.categoryKey)
            )
          ),
    removesIncompatible,
  })
}
