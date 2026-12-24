import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  normalizeProviderPublicHandle,
} from "@/lib/domain/providers/provider-profile"
import type {
  DeliveryMode,
  ProviderActivationReadinessProof,
  ProviderProfileContent,
  ProviderProfileState,
  ProviderServiceTypeScope,
  ProviderStateTransitionAuditIntent,
  ProviderType,
} from "@/lib/domain/providers/types"

/**
 * Pre-scope documents stored a flat `serviceTypeCodes` array with no group or
 * category ownership. It survives only as a raw persistence compatibility field
 * so a non-empty value can be detected and failed closed; it is never mapped
 * into the domain and no writer may set it.
 */
type LegacyServiceTypeCodes = Readonly<{ serviceTypeCodes?: string[] }>

export type ProviderProfileDocument = Readonly<{
  _id: string
  userId: InternalUserId
  state: ProviderProfileState
  publicHandle: string | null
  publicVisibility: boolean
  providerType: ProviderType | null
  categoryCodes: string[]
  serviceTypeScopes: readonly ProviderServiceTypeScope[]
  deliveryMode: DeliveryMode | null
  regionCode: string | null
  city: string | null
  serviceAreaSummary: string | null
  publicTitle: string | null
  publicSummary: string | null
  skills: ReadonlyArray<{ skillId: string }>
  languages: ReadonlyArray<{ code: string }>
  workExperience: ProviderProfileContent["workExperience"]
  education: ProviderProfileContent["education"]
  credentials: ProviderProfileContent["credentials"]
  portfolio: ProviderProfileContent["portfolio"]
  availabilitySummary: string | null
  reviewPriority: number
  submittedAt: Date | null
  verificationTier: "standard" | "jnbk_verified_active"
  createdAt: Date
  updatedAt: Date
  version: number
}> &
  LegacyServiceTypeCodes

export type ProviderProfileOwnerProjection = Readonly<{
  _id: string
  userId: InternalUserId
  state: ProviderProfileState
  publicHandle: string | null
  publicVisibility: boolean
  providerType: ProviderType | null
  categoryCodes: string[]
  serviceTypeScopes: readonly ProviderServiceTypeScope[]
  deliveryMode: DeliveryMode | null
  regionCode: string | null
  city: string | null
  serviceAreaSummary: string | null
  publicTitle: string | null
  publicSummary: string | null
  skills: ReadonlyArray<{ skillId: string }>
  languages: ReadonlyArray<{ code: string }>
  workExperience: ProviderProfileContent["workExperience"]
  education: ProviderProfileContent["education"]
  credentials: ProviderProfileContent["credentials"]
  portfolio: ProviderProfileContent["portfolio"]
  availabilitySummary: string | null
  createdAt: Date
  updatedAt: Date
  version: number
}> &
  LegacyServiceTypeCodes

export type ProviderProfilePublicLookupProjection = Readonly<{
  _id: string
  state: ProviderProfileState
  publicHandle: string | null
  publicVisibility: boolean
  providerType: ProviderType | null
  categoryCodes: string[]
  serviceTypeScopes: readonly ProviderServiceTypeScope[]
  deliveryMode: DeliveryMode | null
  regionCode: string | null
  city: string | null
  serviceAreaSummary: string | null
  publicTitle: string | null
  publicSummary: string | null
  skills: ReadonlyArray<{ skillId: string }>
  languages: ReadonlyArray<{ code: string }>
  workExperience: ProviderProfileContent["workExperience"]
  education: ProviderProfileContent["education"]
  credentials: ProviderProfileContent["credentials"]
  portfolio: ProviderProfileContent["portfolio"]
  availabilitySummary: string | null
  version: number
}> &
  LegacyServiceTypeCodes

export const PROVIDER_PROFILE_OWNER_PROJECTION = {
  _id: 1,
  userId: 1,
  state: 1,
  publicHandle: 1,
  publicVisibility: 1,
  providerType: 1,
  categoryCodes: 1,
  serviceTypeScopes: 1,
  serviceTypeCodes: 1,
  deliveryMode: 1,
  regionCode: 1,
  city: 1,
  serviceAreaSummary: 1,
  publicTitle: 1,
  publicSummary: 1,
  skills: 1,
  languages: 1,
  workExperience: 1,
  education: 1,
  credentials: 1,
  portfolio: 1,
  availabilitySummary: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const satisfies Record<keyof ProviderProfileOwnerProjection, 1>

export const PROVIDER_PROFILE_PUBLIC_LOOKUP_PROJECTION = {
  _id: 1,
  state: 1,
  publicHandle: 1,
  publicVisibility: 1,
  providerType: 1,
  categoryCodes: 1,
  serviceTypeScopes: 1,
  serviceTypeCodes: 1,
  deliveryMode: 1,
  regionCode: 1,
  city: 1,
  serviceAreaSummary: 1,
  publicTitle: 1,
  publicSummary: 1,
  skills: 1,
  languages: 1,
  workExperience: 1,
  education: 1,
  credentials: 1,
  portfolio: 1,
  availabilitySummary: 1,
  version: 1,
} as const satisfies Record<keyof ProviderProfilePublicLookupProjection, 1>

/** Owner-editable provider profile content only — not lifecycle or publication. */
export type ProviderProfileContentPatch = Readonly<{
  providerType?: ProviderType | null
  categoryCodes?: string[]
  serviceTypeScopes?: readonly ProviderServiceTypeScope[]
  deliveryMode?: DeliveryMode | null
  regionCode?: string | null
  city?: string | null
  serviceAreaSummary?: string | null
  publicTitle?: string | null
  publicSummary?: string | null
  skills?: ReadonlyArray<{ skillId: string }>
  languages?: ReadonlyArray<{ code: string }>
  workExperience?: ProviderProfileContent["workExperience"]
  education?: ProviderProfileContent["education"]
  credentials?: ProviderProfileContent["credentials"]
  portfolio?: ProviderProfileContent["portfolio"]
  availabilitySummary?: string | null
}>

export type CreateProviderProfileInput = Readonly<{
  providerProfileId: string
  userId: InternalUserId
}>

export type ProviderProfileStateTransition = Readonly<{
  nextState: ProviderProfileState
  reasonCode: string
  activationProof?: ProviderActivationReadinessProof
}>

export type ProviderProfileTransitionResult = Readonly<{
  profile: ProviderProfileOwnerProjection
  auditIntent: ProviderStateTransitionAuditIntent
}>

const ALLOWED_CONTENT_PATCH_KEYS = new Set([
  "providerType",
  "categoryCodes",
  "serviceTypeScopes",
  "deliveryMode",
  "regionCode",
  "city",
  "serviceAreaSummary",
  "publicTitle",
  "publicSummary",
  "skills",
  "languages",
  "workExperience",
  "education",
  "credentials",
  "portfolio",
  "availabilitySummary",
])

const FORBIDDEN_RECORD_KEYS = new Set([
  "__proto__",
  "prototype",
  "constructor",
])

const PROVIDER_TYPES = new Set<ProviderType>(["individual", "business"])
const DELIVERY_MODES = new Set<DeliveryMode>(["remote", "on_site", "hybrid"])

const MAX_ARRAY_ITEMS = 20
const MAX_SERVICE_TYPE_SCOPE_ITEMS = 5
const MAX_SERVICE_TYPE_VALUE_ITEMS = 20
const MAX_SKILL_ITEMS = 20
const MAX_LANGUAGE_ITEMS = 10
const MAX_EXPERIENCE_ITEMS = 5
const MAX_EDUCATION_ITEMS = 5
const MAX_CREDENTIAL_ITEMS = 5
const MAX_PORTFOLIO_ITEMS = 5
const MAX_STRING = 512
const MAX_TITLE = 128
const MAX_SUMMARY = 512
const MAX_REGION = 64
const MAX_CITY = 64
const MAX_SERVICE_AREA = 256
const MAX_AVAILABILITY = 256
const MAX_SKILL_ID = 64
/** Structural text bounds callers must validate against before patching. */
export const PROVIDER_PROFILE_TEXT_LIMITS = Object.freeze({
  publicTitle: MAX_TITLE,
  publicSummary: MAX_SUMMARY,
})
const MAX_CODE_LENGTH = 48
const CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,47}$/
const MAX_CATEGORY_KEY_LENGTH = 64
const CATEGORY_KEY_PATTERN = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/
const SKILL_ID_PATTERN = /^skill\.[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/
const LANGUAGE_CODE_PATTERN = /^[a-z]{2}$/
const MIN_YEAR = 1950
const MAX_YEAR = 2100

function assertPlainPatchObject(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Provider profile patch must be a plain object")
  }
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (
      FORBIDDEN_RECORD_KEYS.has(key) ||
      key.startsWith("$") ||
      key.includes(".")
    ) {
      throw new TypeError(`Forbidden provider profile patch field: ${key}`)
    }
    if (!ALLOWED_CONTENT_PATCH_KEYS.has(key)) {
      throw new TypeError(`Unexpected provider profile patch field: ${key}`)
    }
  }
  return record
}

function normalizeUnicodeText(value: string): string {
  return value.trim().normalize("NFC")
}

function assertNonWhitespaceString(
  value: string,
  label: string,
  maximum: number
): string {
  const normalized = normalizeUnicodeText(value)
  if (normalized.length < 1 || normalized.length > maximum) {
    throw new TypeError(`${label} length is invalid`)
  }
  return normalized
}

function assertOptionalNonWhitespaceString(
  value: unknown,
  label: string,
  maximum: number
): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== "string") {
    throw new TypeError(`${label} must be a string or null`)
  }
  return assertNonWhitespaceString(value, label, maximum)
}

const assertNullableString = assertOptionalNonWhitespaceString

function assertExactProviderType(value: unknown): ProviderType | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== "string" || !PROVIDER_TYPES.has(value as ProviderType)) {
    throw new TypeError("providerType is invalid")
  }
  return value as ProviderType
}

function assertExactDeliveryMode(value: unknown): DeliveryMode | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== "string" || !DELIVERY_MODES.has(value as DeliveryMode)) {
    throw new TypeError("deliveryMode is invalid")
  }
  return value as DeliveryMode
}

function normalizeCodeArray(
  value: unknown,
  label: string,
  maximum: number,
  pattern: RegExp = CODE_PATTERN,
  maxLength: number = MAX_CODE_LENGTH
): string[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`${label} must be an array`)
  }
  if (value.length > maximum) {
    throw new TypeError(`${label} exceeds maximum length`)
  }
  const seen = new Set<string>()
  const normalized: string[] = []
  for (const entry of value) {
    if (typeof entry !== "string") {
      throw new TypeError(`${label} entries must be strings`)
    }
    const code = normalizeUnicodeText(entry).toLowerCase()
    if (code.length < 1 || code.length > maxLength || !pattern.test(code)) {
      throw new TypeError(`${label} entry is invalid`)
    }
    if (seen.has(code)) {
      throw new TypeError(`${label} contains duplicate entries`)
    }
    seen.add(code)
    normalized.push(code)
  }
  return normalized
}

/** Locale-independent canonical ordering; `localeCompare` is deliberately unused. */
function compareCanonicalKeys(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function normalizeServiceTypeScopeEntry(
  value: unknown
): ProviderServiceTypeScope {
  const record = assertPlainRecord(value, "serviceTypeScopes entry")
  const allowed = new Set(["categoryKey", "groupKey", "valueKeys"])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new TypeError(`Unexpected serviceTypeScopes field: ${key}`)
    }
  }
  if (
    typeof record.categoryKey !== "string" ||
    typeof record.groupKey !== "string"
  ) {
    throw new TypeError("serviceTypeScopes categoryKey and groupKey are required")
  }
  const categoryKey = normalizeUnicodeText(record.categoryKey).toLowerCase()
  if (
    categoryKey.length < 1 ||
    categoryKey.length > MAX_CATEGORY_KEY_LENGTH ||
    !CATEGORY_KEY_PATTERN.test(categoryKey)
  ) {
    throw new TypeError("serviceTypeScopes.categoryKey is invalid")
  }
  const groupKey = normalizeUnicodeText(record.groupKey).toLowerCase()
  if (
    groupKey.length < 1 ||
    groupKey.length > MAX_CODE_LENGTH ||
    !CODE_PATTERN.test(groupKey)
  ) {
    throw new TypeError("serviceTypeScopes.groupKey is invalid")
  }
  const valueKeys = normalizeCodeArray(
    record.valueKeys,
    "serviceTypeScopes.valueKeys",
    MAX_SERVICE_TYPE_VALUE_ITEMS
  )
  if (valueKeys.length < 1) {
    throw new TypeError("serviceTypeScopes.valueKeys must not be empty")
  }
  return Object.freeze({
    categoryKey,
    groupKey,
    valueKeys: Object.freeze(valueKeys.sort(compareCanonicalKeys)),
  })
}

function normalizeServiceTypeScopeArray(
  value: unknown
): readonly ProviderServiceTypeScope[] {
  if (!Array.isArray(value)) {
    throw new TypeError("serviceTypeScopes must be an array")
  }
  if (value.length > MAX_SERVICE_TYPE_SCOPE_ITEMS) {
    throw new TypeError("serviceTypeScopes exceeds maximum length")
  }
  const seen = new Set<string>()
  const normalized: ProviderServiceTypeScope[] = []
  for (const entry of value) {
    const scope = normalizeServiceTypeScopeEntry(entry)
    if (seen.has(scope.categoryKey)) {
      throw new TypeError("serviceTypeScopes contains duplicate categories")
    }
    seen.add(scope.categoryKey)
    normalized.push(scope)
  }
  return Object.freeze(
    normalized.sort((left, right) =>
      compareCanonicalKeys(left.categoryKey, right.categoryKey)
    )
  )
}

const EMPTY_SERVICE_TYPE_SCOPES: readonly ProviderServiceTypeScope[] =
  Object.freeze([])

/**
 * Backward-compatible read of the persisted service-type authority.
 *
 * A missing or empty legacy `serviceTypeCodes` is unambiguous and maps to no
 * scopes. A non-empty legacy array carried no group or category ownership, so
 * distributing it across categories would be a guess; that is a bounded
 * data-integrity failure requiring explicit development cleanup. Legacy values
 * are never echoed into the thrown message.
 */
export function resolvePersistedProviderServiceTypeScopes(
  source: Readonly<{ serviceTypeScopes?: unknown; serviceTypeCodes?: unknown }>
): readonly ProviderServiceTypeScope[] {
  const legacy = source.serviceTypeCodes
  if (legacy !== undefined && legacy !== null) {
    if (!Array.isArray(legacy)) {
      throw new TypeError("Legacy provider serviceTypeCodes is malformed")
    }
    if (legacy.length > 0) {
      throw new TypeError(
        "Legacy provider serviceTypeCodes is ambiguous and requires explicit development cleanup"
      )
    }
  }
  const scopes = source.serviceTypeScopes
  if (scopes === undefined || scopes === null) {
    return EMPTY_SERVICE_TYPE_SCOPES
  }
  return normalizeServiceTypeScopeArray(scopes)
}

function normalizeSkillEntry(value: unknown): { skillId: string } {
  const record = assertPlainRecord(value, "skill entry")
  const allowed = new Set(["skillId"])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new TypeError(`Unexpected skill field: ${key}`)
    }
  }
  if (typeof record.skillId !== "string") {
    throw new TypeError("skill.skillId is required")
  }
  const skillId = normalizeUnicodeText(record.skillId)
  if (skillId.length > MAX_SKILL_ID || !SKILL_ID_PATTERN.test(skillId)) {
    throw new TypeError("skill.skillId is invalid")
  }
  return Object.freeze({ skillId })
}

function normalizeLanguageEntry(value: unknown): { code: string } {
  const record = assertPlainRecord(value, "language entry")
  const allowed = new Set(["code"])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new TypeError(`Unexpected language field: ${key}`)
    }
  }
  if (typeof record.code !== "string") {
    throw new TypeError("language.code is required")
  }
  const code = normalizeUnicodeText(record.code).toLowerCase()
  if (!LANGUAGE_CODE_PATTERN.test(code)) {
    throw new TypeError("language.code is invalid")
  }
  return Object.freeze({ code })
}

function normalizeSkillArray(value: unknown): ReadonlyArray<{ skillId: string }> {
  if (!Array.isArray(value)) {
    throw new TypeError("skills must be an array")
  }
  if (value.length > MAX_SKILL_ITEMS) {
    throw new TypeError("skills exceeds maximum length")
  }
  const seen = new Set<string>()
  const normalized: Array<{ skillId: string }> = []
  for (const entry of value) {
    const skill = normalizeSkillEntry(entry)
    if (seen.has(skill.skillId)) {
      throw new TypeError("skills contains duplicate entries")
    }
    seen.add(skill.skillId)
    normalized.push(skill)
  }
  return Object.freeze(normalized)
}

function normalizeLanguageArray(
  value: unknown
): ReadonlyArray<{ code: string }> {
  if (!Array.isArray(value)) {
    throw new TypeError("languages must be an array")
  }
  if (value.length > MAX_LANGUAGE_ITEMS) {
    throw new TypeError("languages exceeds maximum length")
  }
  const seen = new Set<string>()
  const normalized: Array<{ code: string }> = []
  for (const entry of value) {
    const language = normalizeLanguageEntry(entry)
    const key = language.code.toLowerCase()
    if (seen.has(key)) {
      throw new TypeError("languages contains duplicate entries")
    }
    seen.add(key)
    normalized.push(language)
  }
  return Object.freeze(normalized)
}

function assertBoundedArray<T>(
  value: readonly T[],
  maximum: number,
  label: string
): void {
  if (value.length > maximum) {
    throw new TypeError(`${label} exceeds maximum length`)
  }
}

function assertFiniteYear(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`${label} must be a finite integer year`)
  }
  if (value < MIN_YEAR || value > MAX_YEAR) {
    throw new TypeError(`${label} is out of range`)
  }
  return value
}

function assertPlainRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be a plain object`)
  }
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_RECORD_KEYS.has(key) || key.includes(".")) {
      throw new TypeError(`Forbidden ${label} field: ${key}`)
    }
  }
  return record
}

function normalizeWorkExperienceEntry(
  value: unknown
): ProviderProfileContent["workExperience"][number] {
  const record = assertPlainRecord(value, "workExperience entry")
  const allowed = new Set(["title", "organization", "startYear", "endYear"])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new TypeError(`Unexpected workExperience field: ${key}`)
    }
  }
  if (typeof record.title !== "string" || typeof record.organization !== "string") {
    throw new TypeError("workExperience title and organization are required")
  }
  const title = assertNonWhitespaceString(
    record.title,
    "workExperience.title",
    MAX_TITLE
  )
  const organization = assertNonWhitespaceString(
    record.organization,
    "workExperience.organization",
    MAX_STRING
  )
  const startYear = assertFiniteYear(record.startYear, "workExperience.startYear")
  const normalized = {
    title,
    organization,
    startYear,
  } as {
    title: string
    organization: string
    startYear: number
    endYear?: number
  }
  if ("endYear" in record && record.endYear !== undefined) {
    const endYear = assertFiniteYear(record.endYear, "workExperience.endYear")
    if (startYear > endYear) {
      throw new TypeError("workExperience startYear must be <= endYear")
    }
    normalized.endYear = endYear
  }
  return Object.freeze(normalized)
}

function normalizeEducationEntry(
  value: unknown
): ProviderProfileContent["education"][number] {
  const record = assertPlainRecord(value, "education entry")
  const allowed = new Set(["institution", "degree", "year"])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new TypeError(`Unexpected education field: ${key}`)
    }
  }
  if (typeof record.institution !== "string") {
    throw new TypeError("education institution is required")
  }
  const institution = assertNonWhitespaceString(
    record.institution,
    "education.institution",
    MAX_STRING
  )
  const normalized = {
    institution,
  } as {
    institution: string
    degree?: string
    year?: number
  }
  if ("degree" in record && record.degree !== undefined) {
    if (typeof record.degree !== "string") {
      throw new TypeError("education.degree must be a string")
    }
    normalized.degree = assertNonWhitespaceString(
      record.degree,
      "education.degree",
      MAX_TITLE
    )
  }
  if ("year" in record && record.year !== undefined) {
    normalized.year = assertFiniteYear(record.year, "education.year")
  }
  return Object.freeze(normalized)
}

function normalizeCredentialEntry(
  value: unknown
): ProviderProfileContent["credentials"][number] {
  const record = assertPlainRecord(value, "credentials entry")
  const allowed = new Set(["name", "issuer", "year"])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new TypeError(`Unexpected credentials field: ${key}`)
    }
  }
  if (typeof record.name !== "string") {
    throw new TypeError("credentials name is required")
  }
  const name = assertNonWhitespaceString(record.name, "credentials.name", MAX_TITLE)
  const normalized = { name } as {
    name: string
    issuer?: string
    year?: number
  }
  if ("issuer" in record && record.issuer !== undefined) {
    if (typeof record.issuer !== "string") {
      throw new TypeError("credentials.issuer must be a string")
    }
    normalized.issuer = assertNonWhitespaceString(
      record.issuer,
      "credentials.issuer",
      MAX_STRING
    )
  }
  if ("year" in record && record.year !== undefined) {
    normalized.year = assertFiniteYear(record.year, "credentials.year")
  }
  return Object.freeze(normalized)
}

function normalizePortfolioEntry(
  value: unknown
): ProviderProfileContent["portfolio"][number] {
  const record = assertPlainRecord(value, "portfolio entry")
  const allowed = new Set(["title", "description", "showcasePublicly"])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new TypeError(`Unexpected portfolio field: ${key}`)
    }
  }
  if (typeof record.title !== "string" || typeof record.showcasePublicly !== "boolean") {
    throw new TypeError("portfolio title and showcasePublicly are required")
  }
  const title = assertNonWhitespaceString(record.title, "portfolio.title", MAX_TITLE)
  const normalized = {
    title,
    showcasePublicly: record.showcasePublicly,
  } as {
    title: string
    description?: string
    showcasePublicly: boolean
  }
  if ("description" in record && record.description !== undefined) {
    if (typeof record.description !== "string") {
      throw new TypeError("portfolio.description must be a string")
    }
    normalized.description = assertNonWhitespaceString(
      record.description,
      "portfolio.description",
      MAX_SUMMARY
    )
  }
  return Object.freeze(normalized)
}

export function normalizeProviderProfileContentPatch(
  patch: ProviderProfileContentPatch
): ProviderProfileContentPatch {
  const record = assertPlainPatchObject(patch)
  const normalized: Record<string, unknown> = {}

  if ("providerType" in record) {
    normalized.providerType = assertExactProviderType(record.providerType)
  }
  if ("categoryCodes" in record) {
    normalized.categoryCodes = normalizeCodeArray(
      record.categoryCodes,
      "categoryCodes",
      MAX_ARRAY_ITEMS,
      CATEGORY_KEY_PATTERN,
      MAX_CATEGORY_KEY_LENGTH
    )
  }
  if ("serviceTypeScopes" in record) {
    normalized.serviceTypeScopes = normalizeServiceTypeScopeArray(
      record.serviceTypeScopes
    )
  }
  if ("deliveryMode" in record) {
    normalized.deliveryMode = assertExactDeliveryMode(record.deliveryMode)
  }
  if ("regionCode" in record) {
    normalized.regionCode = assertNullableString(
      record.regionCode,
      "regionCode",
      MAX_REGION
    )
  }
  if ("city" in record) {
    normalized.city = assertNullableString(record.city, "city", MAX_CITY)
  }
  if ("serviceAreaSummary" in record) {
    normalized.serviceAreaSummary = assertNullableString(
      record.serviceAreaSummary,
      "serviceAreaSummary",
      MAX_SERVICE_AREA
    )
  }
  if ("publicTitle" in record) {
    normalized.publicTitle = assertOptionalNonWhitespaceString(
      record.publicTitle,
      "publicTitle",
      MAX_TITLE
    )
  }
  if ("publicSummary" in record) {
    normalized.publicSummary = assertOptionalNonWhitespaceString(
      record.publicSummary,
      "publicSummary",
      MAX_SUMMARY
    )
  }
  if ("skills" in record) {
    normalized.skills = normalizeSkillArray(record.skills)
  }
  if ("languages" in record) {
    normalized.languages = normalizeLanguageArray(record.languages)
  }
  if ("workExperience" in record) {
    assertBoundedArray(
      Array.isArray(record.workExperience) ? record.workExperience : [],
      MAX_EXPERIENCE_ITEMS,
      "workExperience"
    )
    if (!Array.isArray(record.workExperience)) {
      throw new TypeError("workExperience must be an array")
    }
    normalized.workExperience = record.workExperience.map((entry) =>
      normalizeWorkExperienceEntry(entry)
    )
  }
  if ("education" in record) {
    assertBoundedArray(
      Array.isArray(record.education) ? record.education : [],
      MAX_EDUCATION_ITEMS,
      "education"
    )
    if (!Array.isArray(record.education)) {
      throw new TypeError("education must be an array")
    }
    normalized.education = record.education.map((entry) =>
      normalizeEducationEntry(entry)
    )
  }
  if ("credentials" in record) {
    assertBoundedArray(
      Array.isArray(record.credentials) ? record.credentials : [],
      MAX_CREDENTIAL_ITEMS,
      "credentials"
    )
    if (!Array.isArray(record.credentials)) {
      throw new TypeError("credentials must be an array")
    }
    normalized.credentials = record.credentials.map((entry) =>
      normalizeCredentialEntry(entry)
    )
  }
  if ("portfolio" in record) {
    assertBoundedArray(
      Array.isArray(record.portfolio) ? record.portfolio : [],
      MAX_PORTFOLIO_ITEMS,
      "portfolio"
    )
    if (!Array.isArray(record.portfolio)) {
      throw new TypeError("portfolio must be an array")
    }
    normalized.portfolio = record.portfolio.map((entry) =>
      normalizePortfolioEntry(entry)
    )
  }
  if ("availabilitySummary" in record) {
    normalized.availabilitySummary = assertOptionalNonWhitespaceString(
      record.availabilitySummary,
      "availabilitySummary",
      MAX_AVAILABILITY
    )
  }

  return normalized as ProviderProfileContentPatch
}

export function mapProviderProfileOwnerProjectionToDomain(
  projection: ProviderProfileOwnerProjection
) {
  return Object.freeze({
    providerProfileId: projection._id,
    ownerUserId: projection.userId,
    state: projection.state,
    publicHandle: normalizeProviderPublicHandle(projection.publicHandle),
    publicVisibility: projection.publicVisibility,
    content: Object.freeze({
      providerType: projection.providerType,
      categoryCodes: projection.categoryCodes,
      serviceTypeScopes: resolvePersistedProviderServiceTypeScopes(projection),
      deliveryMode: projection.deliveryMode,
      regionCode: projection.regionCode,
      city: projection.city,
      serviceAreaSummary: projection.serviceAreaSummary,
      publicTitle: projection.publicTitle,
      publicSummary: projection.publicSummary,
      skills: projection.skills,
      languages: projection.languages,
      workExperience: projection.workExperience,
      education: projection.education,
      credentials: projection.credentials,
      portfolio: projection.portfolio,
      availabilitySummary: projection.availabilitySummary,
    }),
    version: projection.version,
  })
}

export { normalizeProviderPublicHandle }
