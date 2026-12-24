import {
  hasForbiddenPlainText,
  normalizeCanonicalIdentifier,
} from "@/lib/domain/services/gigs/normalization"

export const SERVICE_PUBLICATION_RETENTION_CLASSES = Object.freeze([
  "service-publication",
  "service-publication-fence",
] as const)

export const SERVICE_RETENTION_CLASSES = [
  "service-audit-event",
  "service-command-idempotency",
  "service-gig-draft",
  ...SERVICE_PUBLICATION_RETENTION_CLASSES,
] as const

export type ServiceRetentionClass = (typeof SERVICE_RETENTION_CLASSES)[number]

export type ServiceRetentionEnvironment = "development" | "production" | "test"

export type ServiceRetentionDurationUnit = "DAY" | "MONTH"

export type ServiceRetentionDuration = Readonly<{
  unit: ServiceRetentionDurationUnit
  amount: number
}>

/**
 * `LAST_ACTIVITY` and `TERMINAL_OUTCOME` clocks do not start until the record
 * reaches that state, so a null clock is a legitimate "no deadline yet" answer
 * rather than a failure.
 */
export type ServiceRetentionClockAnchor =
  "LAST_ACTIVITY" | "RECORD_CREATION" | "TERMINAL_OUTCOME"

export type ServiceRetentionDisposition = "ANONYMIZE" | "DELETE"

export type ServiceRetentionLegalHoldBehavior = "BLOCK_PURGE"

export type ServiceRetentionReferenceBehavior = "BLOCK_PURGE"

export type ServiceRetentionApprovalState = "APPROVED" | "PROVISIONAL"

export type ServiceRetentionClassPolicy = Readonly<{
  retentionClass: ServiceRetentionClass
  clockAnchor: ServiceRetentionClockAnchor
  retentionPeriod: ServiceRetentionDuration
  warningPeriod: ServiceRetentionDuration | null
  purpose: string | null
  disposition: ServiceRetentionDisposition | null
  backupPropagation: ServiceRetentionDuration | null
  operationalOwner: string | null
  accessBoundary?: string | null
  legalHoldBehavior?: ServiceRetentionLegalHoldBehavior | null
  referenceBehavior?: ServiceRetentionReferenceBehavior | null
}>

export type ServiceRetentionPolicySet = Readonly<{
  policyVersion: string
  approvalState: ServiceRetentionApprovalState
  jurisdiction: string | null
  effectiveFrom: Date
  effectiveUntil: Date | null
  classes: readonly ServiceRetentionClassPolicy[]
}>

export type ServiceRetentionFailureCode =
  | "POLICY_EXPIRED"
  | "POLICY_JURISDICTION_MISMATCH"
  | "POLICY_NOT_PRODUCTION_APPROVED"
  | "POLICY_NOT_YET_EFFECTIVE"
  | "POLICY_PURPOSE_MISMATCH"
  | "POLICY_UNAVAILABLE"
  | "RETENTION_CLASS_UNSUPPORTED"
  | "RETENTION_CLOCK_INVALID"
  | "TRUSTED_TIME_INVALID"

export type ServiceRetentionDecision = Readonly<{
  retentionClass: ServiceRetentionClass
  retentionPolicyVersion: string
  purgeAfter: Date | null
  warnAfter: Date | null
}>

export type ServiceRetentionResolution =
  | Readonly<{ ok: true; decision: ServiceRetentionDecision }>
  | Readonly<{ ok: false; code: ServiceRetentionFailureCode }>

export type ServiceRetentionResolutionInput = Readonly<{
  policySet: ServiceRetentionPolicySet | null
  environment: ServiceRetentionEnvironment
  retentionClass: string
  trustedNow: Date
  retentionClockAt: Date | null
  legalHoldActive: boolean
  requiredJurisdiction?: string | null
  requiredPurpose?: string | null
}>

export const SERVICE_RETENTION_MAX_PURGE_BATCH = 500

export type ServiceRetentionPurgeBlockedCode =
  | "DISPOSITION_UNDECIDED"
  | "LEGAL_HOLD_ACTIVE"
  | "POLICY_VERSION_MISMATCH"
  | "PURGE_DEADLINE_ABSENT"
  | "PURGE_DEADLINE_NOT_REACHED"
  | "REFERENCE_ACTIVE"
  | "RETENTION_CLASS_UNSUPPORTED"

export type ServiceRetentionPurgeFailureCode =
  | ServiceRetentionFailureCode
  | "BATCH_LIMIT_EXCEEDED"
  | "CANDIDATE_INVALID"
  | "DUPLICATE_CANDIDATE"

export type ServiceRetentionPurgeCandidate = Readonly<{
  recordId: string
  retentionClass: string
  retentionPolicyVersion: string
  purgeAfter: Date | null
  legalHoldActive: boolean
  referenceActive: boolean
}>

export type ServiceRetentionPurgeEntry = Readonly<{
  recordId: string
  retentionClass: string
  action: "PURGE" | "RETAIN"
  disposition: ServiceRetentionDisposition | null
  blockedBy: readonly ServiceRetentionPurgeBlockedCode[]
}>

export type ServiceRetentionPurgePlan = Readonly<{
  policyVersion: string
  evaluatedAt: Date
  evaluatedCount: number
  purgeableCount: number
  retainedCount: number
  entries: readonly ServiceRetentionPurgeEntry[]
  blockedCounts: Readonly<Record<ServiceRetentionPurgeBlockedCode, number>>
}>

export type ServiceRetentionPurgePlanResult =
  | Readonly<{ ok: true; plan: ServiceRetentionPurgePlan }>
  | Readonly<{ ok: false; code: ServiceRetentionPurgeFailureCode }>

export type ServiceRetentionPurgePlanInput = Readonly<{
  policySet: ServiceRetentionPolicySet | null
  environment: ServiceRetentionEnvironment
  trustedNow: Date
  candidates: readonly ServiceRetentionPurgeCandidate[]
  requiredJurisdiction?: string | null
}>

const MAX_TIME_VALUE = 8_640_000_000_000_000
const MS_PER_DAY = 86_400_000
const MAX_DAY_AMOUNT = 36_500
const MAX_MONTH_AMOUNT = 1_200
const MAX_RECORD_ID_LENGTH = 128
const MAX_GOVERNANCE_TEXT_LENGTH = 128

const CLOCK_ANCHORS: readonly ServiceRetentionClockAnchor[] = [
  "LAST_ACTIVITY",
  "RECORD_CREATION",
  "TERMINAL_OUTCOME",
]
const DISPOSITIONS: readonly ServiceRetentionDisposition[] = [
  "ANONYMIZE",
  "DELETE",
]
const APPROVAL_STATES: readonly ServiceRetentionApprovalState[] = [
  "APPROVED",
  "PROVISIONAL",
]
const DURATION_UNITS: readonly ServiceRetentionDurationUnit[] = ["DAY", "MONTH"]

function isServicePublicationRetentionClass(
  value: ServiceRetentionClass
): value is (typeof SERVICE_PUBLICATION_RETENTION_CLASSES)[number] {
  return (
    SERVICE_PUBLICATION_RETENTION_CLASSES as readonly ServiceRetentionClass[]
  ).includes(value)
}

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function copyDate(value: Date): Date {
  return new Date(value.getTime())
}

function isServiceRetentionClass(
  value: string
): value is ServiceRetentionClass {
  return (SERVICE_RETENTION_CLASSES as readonly string[]).includes(value)
}

function freezeDuration(
  value: ServiceRetentionDuration,
  label: string
): ServiceRetentionDuration {
  if (!DURATION_UNITS.includes(value.unit)) {
    throw new TypeError(`${label} unit is not supported`)
  }
  const limit = value.unit === "DAY" ? MAX_DAY_AMOUNT : MAX_MONTH_AMOUNT
  if (
    !Number.isSafeInteger(value.amount) ||
    value.amount < 1 ||
    value.amount > limit
  ) {
    throw new TypeError(`${label} amount is not a supported positive integer`)
  }
  return Object.freeze({ unit: value.unit, amount: value.amount })
}

function utcDaysInMonth(year: number, monthIndex: number): number {
  const probe = new Date(0)
  probe.setUTCFullYear(year, monthIndex + 1, 0)
  return probe.getUTCDate()
}

/**
 * Calendar months are added with day-of-month clamping so a 31st never rolls
 * into the following month, and `setUTCFullYear` is used because the two-digit
 * year mapping of the `Date` constructor would silently relocate early years.
 */
function addDuration(
  from: Date,
  duration: ServiceRetentionDuration
): Date | null {
  const fromMs = from.getTime()
  if (!Number.isFinite(fromMs)) return null

  if (duration.unit === "DAY") {
    const result = fromMs + duration.amount * MS_PER_DAY
    return Math.abs(result) > MAX_TIME_VALUE ? null : new Date(result)
  }

  const monthIndex = from.getUTCMonth() + duration.amount
  const targetYear = from.getUTCFullYear() + Math.floor(monthIndex / 12)
  const targetMonth = ((monthIndex % 12) + 12) % 12
  if (!Number.isSafeInteger(targetYear)) return null

  const result = new Date(fromMs)
  result.setUTCDate(1)
  result.setUTCFullYear(
    targetYear,
    targetMonth,
    Math.min(from.getUTCDate(), utcDaysInMonth(targetYear, targetMonth))
  )
  return isValidDate(result) ? result : null
}

/**
 * ISO-3166-1 alpha-2, which is how this repository already represents Saudi
 * Arabia (`SAUDI_COUNTRY_CODE` in `lib/domain/addresses/canonical-location.ts`).
 * The pattern is local rather than an import so an immutable policy version
 * cannot change meaning when an unrelated domain constant moves.
 */
const JURISDICTION_PATTERN = /^[A-Z]{2}$/

function normalizeJurisdiction(value: string): string {
  const normalized = value.normalize("NFKC").trim()
  if (normalized !== value || !JURISDICTION_PATTERN.test(normalized)) {
    throw new TypeError("Service retention jurisdiction is not a country code")
  }
  return normalized
}

function normalizeGovernanceText(value: string, label: string): string {
  const normalized = value.normalize("NFKC").trim()
  if (
    normalized === "" ||
    normalized.length > MAX_GOVERNANCE_TEXT_LENGTH ||
    hasForbiddenPlainText(normalized)
  ) {
    throw new TypeError(`${label} is not a supported governance value`)
  }
  return normalized
}

function freezeClassPolicy(
  input: ServiceRetentionClassPolicy,
  approvalState: ServiceRetentionApprovalState
): ServiceRetentionClassPolicy {
  if (!isServiceRetentionClass(input.retentionClass)) {
    throw new TypeError("Unknown Service retention class")
  }
  if (!CLOCK_ANCHORS.includes(input.clockAnchor)) {
    throw new TypeError("Unknown Service retention clock anchor")
  }
  if (input.disposition !== null && !DISPOSITIONS.includes(input.disposition)) {
    throw new TypeError("Unknown Service retention disposition")
  }

  const retentionPeriod = freezeDuration(
    input.retentionPeriod,
    `${input.retentionClass} retention period`
  )
  const warningPeriod =
    input.warningPeriod === null
      ? null
      : freezeDuration(
          input.warningPeriod,
          `${input.retentionClass} warning period`
        )
  // Same-unit comparison only: a calendar month has no fixed day count, so a
  // cross-unit ordering check could accept a warning that lands after
  // destruction for some anchor dates.
  if (
    warningPeriod !== null &&
    (warningPeriod.unit !== retentionPeriod.unit ||
      warningPeriod.amount >= retentionPeriod.amount)
  ) {
    throw new TypeError(
      `${input.retentionClass} warning period must precede destruction`
    )
  }

  const backupPropagation =
    input.backupPropagation === null
      ? null
      : freezeDuration(
          input.backupPropagation,
          `${input.retentionClass} backup propagation`
        )
  const purpose =
    input.purpose === null
      ? null
      : normalizeGovernanceText(
          input.purpose,
          `${input.retentionClass} purpose`
        )
  const operationalOwner =
    input.operationalOwner === null
      ? null
      : normalizeGovernanceText(
          input.operationalOwner,
          `${input.retentionClass} operational owner`
        )

  const publicationClass = isServicePublicationRetentionClass(
    input.retentionClass
  )
  const accessBoundary = publicationClass
    ? input.accessBoundary === null
      ? null
      : typeof input.accessBoundary === "string"
        ? normalizeGovernanceText(
            input.accessBoundary,
            `${input.retentionClass} access boundary`
          )
        : (() => {
            throw new TypeError(
              `${input.retentionClass} access boundary is required`
            )
          })()
    : undefined
  const legalHoldBehavior = publicationClass
    ? input.legalHoldBehavior
    : undefined
  const referenceBehavior = publicationClass
    ? input.referenceBehavior
    : undefined
  if (
    publicationClass &&
    ((legalHoldBehavior !== null && legalHoldBehavior !== "BLOCK_PURGE") ||
      (referenceBehavior !== null && referenceBehavior !== "BLOCK_PURGE") ||
      legalHoldBehavior === undefined ||
      referenceBehavior === undefined)
  ) {
    throw new TypeError(
      `${input.retentionClass} hold/reference behavior is invalid`
    )
  }

  // An approved set is the only thing production may consume, so it may not
  // carry an undecided governance attribute.
  if (
    approvalState === "APPROVED" &&
    (purpose === null ||
      input.disposition === null ||
      backupPropagation === null ||
      operationalOwner === null ||
      (publicationClass &&
        (accessBoundary === null ||
          legalHoldBehavior === null ||
          referenceBehavior === null)))
  ) {
    throw new TypeError(
      `${input.retentionClass} cannot be approved with undecided governance`
    )
  }

  const common = {
    retentionClass: input.retentionClass,
    clockAnchor: input.clockAnchor,
    retentionPeriod,
    warningPeriod,
    purpose,
    disposition: input.disposition,
    backupPropagation,
    operationalOwner,
  }
  return publicationClass
    ? Object.freeze({
        ...common,
        accessBoundary,
        legalHoldBehavior,
        referenceBehavior,
      })
    : Object.freeze(common)
}

export function createServiceRetentionPolicySet(
  input: Readonly<{
    policyVersion: string
    approvalState: ServiceRetentionApprovalState
    jurisdiction: string | null
    effectiveFrom: Date
    effectiveUntil: Date | null
    classes: readonly ServiceRetentionClassPolicy[]
  }>
): ServiceRetentionPolicySet {
  const policyVersion = normalizeCanonicalIdentifier(input.policyVersion)
  if (!APPROVAL_STATES.includes(input.approvalState)) {
    throw new TypeError("Unknown Service retention approval state")
  }
  const jurisdiction =
    input.jurisdiction === null
      ? null
      : normalizeJurisdiction(input.jurisdiction)
  if (input.approvalState === "APPROVED" && jurisdiction === null) {
    throw new TypeError("Approved Service retention requires a jurisdiction")
  }
  if (!isValidDate(input.effectiveFrom)) {
    throw new TypeError("Service retention effectiveFrom is invalid")
  }
  if (input.effectiveUntil !== null && !isValidDate(input.effectiveUntil)) {
    throw new TypeError("Service retention effectiveUntil is invalid")
  }
  if (
    input.effectiveUntil !== null &&
    input.effectiveUntil.getTime() <= input.effectiveFrom.getTime()
  ) {
    throw new TypeError("Service retention effective window is empty")
  }
  if (input.classes.length === 0) {
    throw new TypeError("Service retention policy set covers no class")
  }

  const seen = new Set<string>()
  const classes = input.classes.map((entry) => {
    const frozen = freezeClassPolicy(entry, input.approvalState)
    if (seen.has(frozen.retentionClass)) {
      throw new TypeError("Duplicate Service retention class")
    }
    seen.add(frozen.retentionClass)
    return frozen
  })
  classes.sort((left, right) =>
    left.retentionClass < right.retentionClass ? -1 : 1
  )

  return Object.freeze({
    policyVersion,
    approvalState: input.approvalState,
    jurisdiction,
    effectiveFrom: copyDate(input.effectiveFrom),
    effectiveUntil:
      input.effectiveUntil === null ? null : copyDate(input.effectiveUntil),
    classes: Object.freeze(classes),
  })
}

function findClassPolicy(
  policySet: ServiceRetentionPolicySet,
  retentionClass: ServiceRetentionClass
): ServiceRetentionClassPolicy | null {
  return (
    policySet.classes.find(
      (entry) => entry.retentionClass === retentionClass
    ) ?? null
  )
}

function failure(
  code: ServiceRetentionFailureCode
): Readonly<{ ok: false; code: ServiceRetentionFailureCode }> {
  return Object.freeze({ ok: false, code })
}

type PolicySetCheck =
  | Readonly<{ ok: true; policySet: ServiceRetentionPolicySet }>
  | Readonly<{ ok: false; code: ServiceRetentionFailureCode }>

function checkPolicySetUsable(
  policySet: ServiceRetentionPolicySet | null,
  environment: ServiceRetentionEnvironment,
  trustedNow: Date,
  requiredJurisdiction: string | null | undefined
): PolicySetCheck {
  if (!isValidDate(trustedNow)) return failure("TRUSTED_TIME_INVALID")
  if (policySet === null) return failure("POLICY_UNAVAILABLE")
  if (environment === "production" && policySet.approvalState !== "APPROVED") {
    return failure("POLICY_NOT_PRODUCTION_APPROVED")
  }
  if (trustedNow.getTime() < policySet.effectiveFrom.getTime()) {
    return failure("POLICY_NOT_YET_EFFECTIVE")
  }
  if (
    policySet.effectiveUntil !== null &&
    trustedNow.getTime() >= policySet.effectiveUntil.getTime()
  ) {
    return failure("POLICY_EXPIRED")
  }
  if (
    requiredJurisdiction !== undefined &&
    requiredJurisdiction !== null &&
    policySet.jurisdiction !== requiredJurisdiction
  ) {
    return failure("POLICY_JURISDICTION_MISMATCH")
  }
  return Object.freeze({ ok: true, policySet })
}

/**
 * Deterministic, fail-closed derivation of the policy-owned retention fields.
 * There is no indefinite or default retention: an unusable policy is an error,
 * never a silently retained record.
 */
export function resolveServiceRetentionEnvelope(
  input: ServiceRetentionResolutionInput
): ServiceRetentionResolution {
  const check = checkPolicySetUsable(
    input.policySet,
    input.environment,
    input.trustedNow,
    input.requiredJurisdiction
  )
  if (!check.ok) return check

  const policySet = check.policySet
  if (!isServiceRetentionClass(input.retentionClass)) {
    return failure("RETENTION_CLASS_UNSUPPORTED")
  }
  const classPolicy = findClassPolicy(policySet, input.retentionClass)
  if (classPolicy === null) return failure("RETENTION_CLASS_UNSUPPORTED")

  if (
    input.requiredPurpose !== undefined &&
    input.requiredPurpose !== null &&
    classPolicy.purpose !== input.requiredPurpose
  ) {
    return failure("POLICY_PURPOSE_MISMATCH")
  }

  if (input.retentionClockAt !== null && !isValidDate(input.retentionClockAt)) {
    return failure("RETENTION_CLOCK_INVALID")
  }

  // An active hold suspends destruction, which the persistence layer enforces
  // as `purgeAfter === null`; the elapsed deadline must not override it.
  if (input.legalHoldActive || input.retentionClockAt === null) {
    return Object.freeze({
      ok: true,
      decision: Object.freeze({
        retentionClass: classPolicy.retentionClass,
        retentionPolicyVersion: policySet.policyVersion,
        purgeAfter: null,
        warnAfter: null,
      }),
    })
  }

  const purgeAfter = addDuration(
    input.retentionClockAt,
    classPolicy.retentionPeriod
  )
  if (purgeAfter === null) return failure("RETENTION_CLOCK_INVALID")

  const warnAfter =
    classPolicy.warningPeriod === null
      ? null
      : addDuration(input.retentionClockAt, classPolicy.warningPeriod)
  if (classPolicy.warningPeriod !== null && warnAfter === null) {
    return failure("RETENTION_CLOCK_INVALID")
  }

  return Object.freeze({
    ok: true,
    decision: Object.freeze({
      retentionClass: classPolicy.retentionClass,
      retentionPolicyVersion: policySet.policyVersion,
      purgeAfter,
      warnAfter,
    }),
  })
}

function isValidRecordId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_RECORD_ID_LENGTH &&
    value.trim() === value &&
    !hasForbiddenPlainText(value)
  )
}

function emptyBlockedCounts(): Record<
  ServiceRetentionPurgeBlockedCode,
  number
> {
  return {
    DISPOSITION_UNDECIDED: 0,
    LEGAL_HOLD_ACTIVE: 0,
    POLICY_VERSION_MISMATCH: 0,
    PURGE_DEADLINE_ABSENT: 0,
    PURGE_DEADLINE_NOT_REACHED: 0,
    REFERENCE_ACTIVE: 0,
    RETENTION_CLASS_UNSUPPORTED: 0,
  }
}

/**
 * Plan-only: this returns the candidates a purge job *would* act on and never
 * performs destruction. Every blocking reason is collected rather than
 * short-circuited so an elapsed deadline can never mask an active hold.
 */
export function planServiceRetentionPurge(
  input: ServiceRetentionPurgePlanInput
): ServiceRetentionPurgePlanResult {
  const check = checkPolicySetUsable(
    input.policySet,
    input.environment,
    input.trustedNow,
    input.requiredJurisdiction
  )
  if (!check.ok) return check

  const policySet = check.policySet
  if (input.candidates.length > SERVICE_RETENTION_MAX_PURGE_BATCH) {
    return Object.freeze({ ok: false, code: "BATCH_LIMIT_EXCEEDED" })
  }

  const seen = new Set<string>()
  const blockedCounts = emptyBlockedCounts()
  const entries: ServiceRetentionPurgeEntry[] = []
  let purgeableCount = 0

  for (const candidate of input.candidates) {
    if (
      !isValidRecordId(candidate.recordId) ||
      (candidate.purgeAfter !== null && !isValidDate(candidate.purgeAfter))
    ) {
      return Object.freeze({ ok: false, code: "CANDIDATE_INVALID" })
    }
    const key = `${candidate.retentionClass}\u0000${candidate.recordId}`
    if (seen.has(key)) {
      return Object.freeze({ ok: false, code: "DUPLICATE_CANDIDATE" })
    }
    seen.add(key)

    const classPolicy = isServiceRetentionClass(candidate.retentionClass)
      ? findClassPolicy(policySet, candidate.retentionClass)
      : null

    const blockedBy: ServiceRetentionPurgeBlockedCode[] = []
    if (classPolicy === null) blockedBy.push("RETENTION_CLASS_UNSUPPORTED")
    else if (classPolicy.disposition === null) {
      blockedBy.push("DISPOSITION_UNDECIDED")
    }
    if (candidate.retentionPolicyVersion !== policySet.policyVersion) {
      blockedBy.push("POLICY_VERSION_MISMATCH")
    }
    if (candidate.legalHoldActive) blockedBy.push("LEGAL_HOLD_ACTIVE")
    if (candidate.referenceActive) blockedBy.push("REFERENCE_ACTIVE")
    if (candidate.purgeAfter === null) blockedBy.push("PURGE_DEADLINE_ABSENT")
    else if (input.trustedNow.getTime() < candidate.purgeAfter.getTime()) {
      blockedBy.push("PURGE_DEADLINE_NOT_REACHED")
    }

    for (const code of blockedBy) blockedCounts[code] += 1
    if (blockedBy.length === 0) purgeableCount += 1

    entries.push(
      Object.freeze({
        recordId: candidate.recordId,
        retentionClass: candidate.retentionClass,
        action: blockedBy.length === 0 ? "PURGE" : "RETAIN",
        disposition: classPolicy?.disposition ?? null,
        blockedBy: Object.freeze(blockedBy),
      })
    )
  }

  return Object.freeze({
    ok: true,
    plan: Object.freeze({
      policyVersion: policySet.policyVersion,
      evaluatedAt: copyDate(input.trustedNow),
      evaluatedCount: entries.length,
      purgeableCount,
      retainedCount: entries.length - purgeableCount,
      entries: Object.freeze(entries),
      blockedCounts: Object.freeze(blockedCounts),
    }),
  })
}

export const SERVICE_RETENTION_POLICY_VERSION_PROVISIONAL_2026_08_04 =
  "service-retention-2026-08-04-provisional"

/**
 * Transcribed verbatim from the owner-approved canonical policy
 * (`docs/03-features/shared/retention-policy.md`, `OD-034`). Governance
 * attributes that were not decided for this historical version remain `null`,
 * which keeps the set `PROVISIONAL` and therefore unusable in production. The
 * object below remains unchanged after approval of the later policy version.
 */
const PROVISIONAL_POLICY_SET_2026_08_04 = createServiceRetentionPolicySet({
  policyVersion: SERVICE_RETENTION_POLICY_VERSION_PROVISIONAL_2026_08_04,
  approvalState: "PROVISIONAL",
  jurisdiction: null,
  effectiveFrom: new Date("2026-08-04T00:00:00.000Z"),
  effectiveUntil: null,
  classes: [
    {
      retentionClass: "service-gig-draft",
      clockAnchor: "LAST_ACTIVITY",
      retentionPeriod: { unit: "MONTH", amount: 12 },
      warningPeriod: { unit: "MONTH", amount: 11 },
      purpose: null,
      disposition: null,
      backupPropagation: null,
      operationalOwner: null,
    },
    {
      retentionClass: "service-command-idempotency",
      clockAnchor: "TERMINAL_OUTCOME",
      retentionPeriod: { unit: "DAY", amount: 90 },
      warningPeriod: null,
      purpose: null,
      disposition: null,
      backupPropagation: null,
      operationalOwner: null,
    },
    {
      retentionClass: "service-audit-event",
      clockAnchor: "RECORD_CREATION",
      retentionPeriod: { unit: "MONTH", amount: 24 },
      warningPeriod: null,
      purpose: null,
      disposition: null,
      backupPropagation: null,
      operationalOwner: null,
    },
  ],
})

export const SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20 =
  "service-retention-2026-08-20-approved"

/**
 * The owner-facing retention operator of record, transcribed from the
 * `PR-RETENTION` lane owner in
 * the private rollout tracker.
 */
const SERVICE_RETENTION_OPERATIONAL_OWNER =
  "Saudi Legal / Data Governance / Platform"

/**
 * Explicit JNBK owner engineering/operations decision for Service data in the
 * 2026-08-20 policy version. This 35-day maximum is owned by the Service policy;
 * it is neither inherited from address/private-alpha retention nor represented
 * as a Saudi statutory retention requirement. A change requires a new immutable
 * Service policy version.
 */
const SERVICE_BACKUP_PROPAGATION_MAXIMUM_2026_08_20: ServiceRetentionDuration =
  {
    unit: "DAY",
    amount: 35,
  }

/**
 * The repository's canonical Saudi country identifier is uppercase `SA`
 * (`SAUDI_COUNTRY_CODE` in `lib/domain/addresses/canonical-location.ts`). It is
 * transcribed locally to keep this pure, immutable Service policy independent
 * from the address domain's module graph.
 */
const SERVICE_RETENTION_JURISDICTION_SA = "SA"

/**
 * The durations are the `OD-034` values from
 * `docs/03-features/shared/retention-policy.md`, transcribed unchanged; this set
 * adds the governance attributes the owner closed on 2026-08-20. They are
 * current JNBK engineering policy and must not be represented as Saudi
 * statutory retention periods. A later statutory review supersedes this set with
 * a new version rather than editing it.
 *
 * Every class disposes by `DELETE`. `docs/06-engineering/database-v2.md` records
 * `audit_events` as "append-only tiered retention; archive/purge by policy"
 * where "corrections append" and there is "no raw PII/secrets/content", so an
 * in-place anonymizing rewrite is both forbidden by the append-only contract and
 * meaningless against opaque identifiers.
 */
const APPROVED_POLICY_SET_2026_08_20 = createServiceRetentionPolicySet({
  policyVersion: SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
  approvalState: "APPROVED",
  jurisdiction: SERVICE_RETENTION_JURISDICTION_SA,
  effectiveFrom: new Date("2026-08-20T00:00:00.000Z"),
  effectiveUntil: null,
  classes: [
    {
      retentionClass: "service-gig-draft",
      clockAnchor: "LAST_ACTIVITY",
      retentionPeriod: { unit: "MONTH", amount: 12 },
      warningPeriod: { unit: "MONTH", amount: 11 },
      purpose: "provider_service_draft_authoring",
      disposition: "DELETE",
      backupPropagation: SERVICE_BACKUP_PROPAGATION_MAXIMUM_2026_08_20,
      operationalOwner: SERVICE_RETENTION_OPERATIONAL_OWNER,
    },
    {
      retentionClass: "service-command-idempotency",
      clockAnchor: "TERMINAL_OUTCOME",
      retentionPeriod: { unit: "DAY", amount: 90 },
      warningPeriod: null,
      purpose: "service_command_reconciliation",
      disposition: "DELETE",
      backupPropagation: SERVICE_BACKUP_PROPAGATION_MAXIMUM_2026_08_20,
      operationalOwner: SERVICE_RETENTION_OPERATIONAL_OWNER,
    },
    {
      retentionClass: "service-audit-event",
      clockAnchor: "RECORD_CREATION",
      retentionPeriod: { unit: "MONTH", amount: 24 },
      warningPeriod: null,
      purpose: "service_security_accountability",
      disposition: "DELETE",
      backupPropagation: SERVICE_BACKUP_PROPAGATION_MAXIMUM_2026_08_20,
      operationalOwner: SERVICE_RETENTION_OPERATIONAL_OWNER,
    },
  ],
})

export const SERVICE_RETENTION_POLICY_SETS: readonly ServiceRetentionPolicySet[] =
  Object.freeze([
    PROVISIONAL_POLICY_SET_2026_08_04,
    APPROVED_POLICY_SET_2026_08_20,
  ])

export function findServiceRetentionPolicySet(
  policyVersion: string
): ServiceRetentionPolicySet | null {
  return (
    SERVICE_RETENTION_POLICY_SETS.find(
      (entry) => entry.policyVersion === policyVersion
    ) ?? null
  )
}

/**
 * Publication and its provider-scoped fence need explicit lifecycle authority.
 * Historical three-class sets remain valid for their original purposes but do
 * not become publication authority merely because the class vocabulary grows.
 */
export function hasServicePublicationRetentionAuthority(
  policySet: ServiceRetentionPolicySet | null
): policySet is ServiceRetentionPolicySet {
  if (policySet?.approvalState !== "APPROVED") return false

  return SERVICE_RETENTION_CLASSES.every((retentionClass) => {
    const entry = policySet.classes.find(
      (candidate) => candidate.retentionClass === retentionClass
    )
    const commonAuthorityComplete =
      entry !== undefined &&
      entry.purpose !== null &&
      entry.disposition !== null &&
      entry.backupPropagation !== null &&
      entry.operationalOwner !== null
    if (!commonAuthorityComplete || entry === undefined) return false
    if (!isServicePublicationRetentionClass(entry.retentionClass)) return true

    return (
      entry.accessBoundary !== null &&
      entry.accessBoundary !== undefined &&
      entry.legalHoldBehavior === "BLOCK_PURGE" &&
      entry.referenceBehavior === "BLOCK_PURGE"
    )
  })
}
