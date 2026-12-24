import { describe, expect, it } from "vitest"

import { SAUDI_COUNTRY_CODE } from "@/lib/domain/addresses/canonical-location"
import {
  SERVICE_PUBLICATION_RETENTION_CLASSES,
  SERVICE_RETENTION_CLASSES,
  SERVICE_RETENTION_MAX_PURGE_BATCH,
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
  SERVICE_RETENTION_POLICY_VERSION_PROVISIONAL_2026_08_04,
  createServiceRetentionPolicySet,
  findServiceRetentionPolicySet,
  hasServicePublicationRetentionAuthority,
  planServiceRetentionPurge,
  resolveServiceRetentionEnvelope,
  type ServiceRetentionClassPolicy,
  type ServiceRetentionPolicySet,
  type ServiceRetentionPurgeCandidate,
} from "@/lib/domain/services/gigs/retention-policy"

const PROVISIONAL_VERSION =
  SERVICE_RETENTION_POLICY_VERSION_PROVISIONAL_2026_08_04

const provisionalSet = findServiceRetentionPolicySet(
  PROVISIONAL_VERSION
) as ServiceRetentionPolicySet

const APPROVED_VERSION = SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20

const approvedPolicySet = findServiceRetentionPolicySet(
  APPROVED_VERSION
) as ServiceRetentionPolicySet

const NOW = new Date("2026-08-20T10:00:00.000Z")

function classPolicy(
  overrides: Partial<ServiceRetentionClassPolicy> = {}
): ServiceRetentionClassPolicy {
  return {
    retentionClass: "service-gig-draft",
    clockAnchor: "LAST_ACTIVITY",
    retentionPeriod: { unit: "MONTH", amount: 12 },
    warningPeriod: null,
    purpose: null,
    disposition: null,
    backupPropagation: null,
    operationalOwner: null,
    ...overrides,
  }
}

function policySet(
  overrides: Partial<Parameters<typeof createServiceRetentionPolicySet>[0]> = {}
): ServiceRetentionPolicySet {
  return createServiceRetentionPolicySet({
    policyVersion: "service-retention-test",
    approvalState: "PROVISIONAL",
    jurisdiction: null,
    effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
    effectiveUntil: null,
    classes: [classPolicy()],
    ...overrides,
  })
}

function approvedSet(
  overrides: Partial<ServiceRetentionClassPolicy> = {}
): ServiceRetentionPolicySet {
  return policySet({
    approvalState: "APPROVED",
    jurisdiction: "SA",
    classes: [
      classPolicy({
        purpose: "provider-service-draft-authoring",
        disposition: "DELETE",
        backupPropagation: { unit: "DAY", amount: 35 },
        operationalOwner: "data-governance",
        ...overrides,
      }),
    ],
  })
}

function resolve(
  overrides: Partial<Parameters<typeof resolveServiceRetentionEnvelope>[0]> = {}
) {
  return resolveServiceRetentionEnvelope({
    policySet: provisionalSet,
    environment: "test",
    retentionClass: "service-gig-draft",
    trustedNow: NOW,
    retentionClockAt: NOW,
    legalHoldActive: false,
    ...overrides,
  })
}

function candidate(
  overrides: Partial<ServiceRetentionPurgeCandidate> = {}
): ServiceRetentionPurgeCandidate {
  return {
    recordId: "record-1",
    retentionClass: "service-gig-draft",
    retentionPolicyVersion: PROVISIONAL_VERSION,
    purgeAfter: new Date("2026-08-19T00:00:00.000Z"),
    legalHoldActive: false,
    referenceActive: false,
    ...overrides,
  }
}

function plan(
  overrides: Partial<Parameters<typeof planServiceRetentionPurge>[0]> = {}
) {
  return planServiceRetentionPurge({
    policySet: provisionalSet,
    environment: "test",
    trustedNow: NOW,
    candidates: [candidate()],
    ...overrides,
  })
}

describe("owner-approved provisional policy set", () => {
  it("transcribes the approved provisional durations without inventing values", () => {
    expect(provisionalSet.approvalState).toBe("PROVISIONAL")
    expect(provisionalSet.jurisdiction).toBeNull()
    expect(
      provisionalSet.classes.map((entry) => [
        entry.retentionClass,
        entry.clockAnchor,
        entry.retentionPeriod,
        entry.warningPeriod,
      ])
    ).toEqual([
      [
        "service-audit-event",
        "RECORD_CREATION",
        { unit: "MONTH", amount: 24 },
        null,
      ],
      [
        "service-command-idempotency",
        "TERMINAL_OUTCOME",
        { unit: "DAY", amount: 90 },
        null,
      ],
      [
        "service-gig-draft",
        "LAST_ACTIVITY",
        { unit: "MONTH", amount: 12 },
        { unit: "MONTH", amount: 11 },
      ],
    ])
  })

  it("leaves every undecided governance attribute null", () => {
    for (const entry of provisionalSet.classes) {
      expect(entry.purpose).toBeNull()
      expect(entry.disposition).toBeNull()
      expect(entry.backupPropagation).toBeNull()
      expect(entry.operationalOwner).toBeNull()
    }
  })

  it("does not rewrite the historical set when the class vocabulary grows", () => {
    expect(provisionalSet.classes.map((entry) => entry.retentionClass)).toEqual(
      [
        "service-audit-event",
        "service-command-idempotency",
        "service-gig-draft",
      ]
    )
    expect(SERVICE_RETENTION_CLASSES).toEqual([
      "service-audit-event",
      "service-command-idempotency",
      "service-gig-draft",
      "service-publication",
      "service-publication-fence",
    ])
    expect(SERVICE_PUBLICATION_RETENTION_CLASSES).toEqual([
      "service-publication",
      "service-publication-fence",
    ])
    expect(hasServicePublicationRetentionAuthority(provisionalSet)).toBe(false)
    expect(hasServicePublicationRetentionAuthority(approvedPolicySet)).toBe(
      false
    )
  })

  it("returns null for an unknown policy version", () => {
    expect(
      findServiceRetentionPolicySet("service-retention-missing")
    ).toBeNull()
  })
})

describe("current owner-approved Service policy set", () => {
  it("constructs the approved immutable version with canonical Saudi jurisdiction", () => {
    expect(approvedPolicySet.policyVersion).toBe(APPROVED_VERSION)
    expect(approvedPolicySet.approvalState).toBe("APPROVED")
    expect(approvedPolicySet.jurisdiction).toBe(SAUDI_COUNTRY_CODE)
    expect(Object.isFrozen(approvedPolicySet)).toBe(true)
    expect(Object.isFrozen(approvedPolicySet.classes)).toBe(true)
  })

  it("records the exact current class decisions without an audit rewrite", () => {
    expect(
      approvedPolicySet.classes.map((entry) => ({
        retentionClass: entry.retentionClass,
        clockAnchor: entry.clockAnchor,
        retentionPeriod: entry.retentionPeriod,
        warningPeriod: entry.warningPeriod,
        purpose: entry.purpose,
        disposition: entry.disposition,
        backupPropagation: entry.backupPropagation,
        operationalOwner: entry.operationalOwner,
      }))
    ).toEqual([
      {
        retentionClass: "service-audit-event",
        clockAnchor: "RECORD_CREATION",
        retentionPeriod: { unit: "MONTH", amount: 24 },
        warningPeriod: null,
        purpose: "service_security_accountability",
        disposition: "DELETE",
        backupPropagation: { unit: "DAY", amount: 35 },
        operationalOwner: "Saudi Legal / Data Governance / Platform",
      },
      {
        retentionClass: "service-command-idempotency",
        clockAnchor: "TERMINAL_OUTCOME",
        retentionPeriod: { unit: "DAY", amount: 90 },
        warningPeriod: null,
        purpose: "service_command_reconciliation",
        disposition: "DELETE",
        backupPropagation: { unit: "DAY", amount: 35 },
        operationalOwner: "Saudi Legal / Data Governance / Platform",
      },
      {
        retentionClass: "service-gig-draft",
        clockAnchor: "LAST_ACTIVITY",
        retentionPeriod: { unit: "MONTH", amount: 12 },
        warningPeriod: { unit: "MONTH", amount: 11 },
        purpose: "provider_service_draft_authoring",
        disposition: "DELETE",
        backupPropagation: { unit: "DAY", amount: 35 },
        operationalOwner: "Saudi Legal / Data Governance / Platform",
      },
    ])
    expect(
      approvedPolicySet.classes.map((entry) => entry.disposition)
    ).not.toContain("ANONYMIZE")
  })
})

describe("createServiceRetentionPolicySet", () => {
  it("rejects an unknown retention class", () => {
    expect(() =>
      policySet({
        classes: [
          classPolicy({
            retentionClass: "service-invoice" as never,
          }),
        ],
      })
    ).toThrow(TypeError)
  })

  it("rejects an unknown clock anchor and disposition", () => {
    expect(() =>
      policySet({ classes: [classPolicy({ clockAnchor: "NEVER" as never })] })
    ).toThrow(TypeError)
    expect(() =>
      policySet({ classes: [classPolicy({ disposition: "ARCHIVE" as never })] })
    ).toThrow(TypeError)
  })

  it.each([
    ["zero", 0],
    ["negative", -1],
    ["fractional", 1.5],
    ["not a number", Number.NaN],
    ["unsafe", Number.MAX_SAFE_INTEGER + 2],
    ["beyond the supported horizon", 1_201],
  ])("rejects a %s retention duration", (_label, amount) => {
    expect(() =>
      policySet({
        classes: [classPolicy({ retentionPeriod: { unit: "MONTH", amount } })],
      })
    ).toThrow(TypeError)
  })

  it("rejects an unknown duration unit", () => {
    expect(() =>
      policySet({
        classes: [
          classPolicy({
            retentionPeriod: { unit: "YEAR" as never, amount: 1 },
          }),
        ],
      })
    ).toThrow(TypeError)
  })

  it("rejects a warning that does not precede destruction", () => {
    expect(() =>
      policySet({
        classes: [
          classPolicy({ warningPeriod: { unit: "MONTH", amount: 12 } }),
        ],
      })
    ).toThrow(TypeError)
  })

  it("rejects a cross-unit warning comparison it cannot order safely", () => {
    expect(() =>
      policySet({
        classes: [classPolicy({ warningPeriod: { unit: "DAY", amount: 30 } })],
      })
    ).toThrow(TypeError)
  })

  it("rejects a malformed policy version and lowercase jurisdiction", () => {
    expect(() => policySet({ policyVersion: "Service Retention" })).toThrow(
      TypeError
    )
    expect(() => policySet({ jurisdiction: "sa" })).toThrow(TypeError)
  })

  it("accepts the canonical uppercase Saudi jurisdiction", () => {
    expect(policySet({ jurisdiction: SAUDI_COUNTRY_CODE }).jurisdiction).toBe(
      "SA"
    )
  })

  it("rejects an invalid or empty effective window", () => {
    expect(() => policySet({ effectiveFrom: new Date(Number.NaN) })).toThrow(
      TypeError
    )
    expect(() =>
      policySet({
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
        effectiveUntil: new Date("2026-01-01T00:00:00.000Z"),
      })
    ).toThrow(TypeError)
  })

  it("rejects an empty and a duplicated class list", () => {
    expect(() => policySet({ classes: [] })).toThrow(TypeError)
    expect(() =>
      policySet({ classes: [classPolicy(), classPolicy()] })
    ).toThrow(TypeError)
  })

  it.each([
    ["purpose", { purpose: null }],
    ["disposition", { disposition: null }],
    ["backup propagation", { backupPropagation: null }],
    ["operational owner", { operationalOwner: null }],
  ])("refuses approval while %s is undecided", (_label, overrides) => {
    expect(() => approvedSet(overrides)).toThrow(TypeError)
  })

  it("refuses approval without a jurisdiction", () => {
    expect(() =>
      policySet({
        approvalState: "APPROVED",
        jurisdiction: null,
        classes: [
          classPolicy({
            purpose: "p",
            disposition: "DELETE",
            backupPropagation: { unit: "DAY", amount: 1 },
            operationalOwner: "o",
          }),
        ],
      })
    ).toThrow(TypeError)
  })

  it("accepts a fully decided approved set and freezes it", () => {
    const set = approvedSet()
    expect(set.approvalState).toBe("APPROVED")
    expect(Object.isFrozen(set)).toBe(true)
    expect(Object.isFrozen(set.classes)).toBe(true)
    expect(Object.isFrozen(set.classes[0])).toBe(true)
  })

  it("requires explicit publication access, hold, and reference authority", () => {
    expect(() =>
      policySet({
        classes: [classPolicy({ retentionClass: "service-publication" })],
      })
    ).toThrow(TypeError)

    expect(() =>
      approvedSet({
        retentionClass: "service-publication",
        accessBoundary: null,
        legalHoldBehavior: "BLOCK_PURGE",
        referenceBehavior: "BLOCK_PURGE",
      })
    ).toThrow(TypeError)
  })

  it("recognizes only a complete synthetic five-class publication set", () => {
    const common = {
      purpose: "synthetic-test-purpose",
      disposition: "DELETE" as const,
      backupPropagation: { unit: "DAY" as const, amount: 1 },
      operationalOwner: "synthetic-test-owner",
    }
    const set = policySet({
      approvalState: "APPROVED",
      jurisdiction: "SA",
      classes: [
        classPolicy({
          ...common,
          retentionClass: "service-audit-event",
        }),
        classPolicy({
          ...common,
          retentionClass: "service-command-idempotency",
        }),
        classPolicy({ ...common, retentionClass: "service-gig-draft" }),
        classPolicy({
          ...common,
          retentionClass: "service-publication",
          accessBoundary: "synthetic-purpose-scoped-access",
          legalHoldBehavior: "BLOCK_PURGE",
          referenceBehavior: "BLOCK_PURGE",
        }),
        classPolicy({
          ...common,
          retentionClass: "service-publication-fence",
          accessBoundary: "synthetic-internal-access",
          legalHoldBehavior: "BLOCK_PURGE",
          referenceBehavior: "BLOCK_PURGE",
        }),
      ],
    })

    expect(hasServicePublicationRetentionAuthority(set)).toBe(true)
  })

  it("does not retain the caller's mutable dates", () => {
    const effectiveFrom = new Date("2026-01-01T00:00:00.000Z")
    const set = policySet({ effectiveFrom })
    effectiveFrom.setUTCFullYear(2030)
    expect(set.effectiveFrom.toISOString()).toBe("2026-01-01T00:00:00.000Z")
  })
})

describe("resolveServiceRetentionEnvelope fail-closed behaviour", () => {
  it("fails when no policy is configured", () => {
    expect(resolve({ policySet: null })).toEqual({
      ok: false,
      code: "POLICY_UNAVAILABLE",
    })
  })

  it("refuses a provisional policy in production", () => {
    expect(resolve({ environment: "production" })).toEqual({
      ok: false,
      code: "POLICY_NOT_PRODUCTION_APPROVED",
    })
  })

  it("accepts an approved policy in production", () => {
    const result = resolve({
      environment: "production",
      policySet: approvedPolicySet,
      requiredJurisdiction: SAUDI_COUNTRY_CODE,
    })
    expect(result.ok).toBe(true)
  })

  it("refuses a policy that is not yet effective", () => {
    expect(
      resolve({ trustedNow: new Date("2025-12-31T23:59:59.999Z") })
    ).toEqual({ ok: false, code: "POLICY_NOT_YET_EFFECTIVE" })
  })

  it("refuses an expired policy at the exclusive upper bound", () => {
    const expiring = policySet({
      effectiveUntil: new Date("2026-08-20T10:00:00.000Z"),
    })
    expect(resolve({ policySet: expiring })).toEqual({
      ok: false,
      code: "POLICY_EXPIRED",
    })
  })

  it("refuses a jurisdiction the policy does not bind", () => {
    expect(
      resolve({
        policySet: approvedPolicySet,
        requiredJurisdiction: "sa",
      })
    ).toEqual({
      ok: false,
      code: "POLICY_JURISDICTION_MISMATCH",
    })
    expect(
      resolve({
        policySet: approvedPolicySet,
        requiredJurisdiction: "AE",
      })
    ).toEqual({ ok: false, code: "POLICY_JURISDICTION_MISMATCH" })
  })

  it("accepts each current machine-governance purpose only for its class", () => {
    const result = resolve({
      environment: "production",
      policySet: approvedPolicySet,
      retentionClass: "service-audit-event",
      requiredJurisdiction: SAUDI_COUNTRY_CODE,
      requiredPurpose: "service_security_accountability",
    })
    expect(result.ok).toBe(true)
    expect(
      resolve({
        environment: "production",
        policySet: approvedPolicySet,
        retentionClass: "service-audit-event",
        requiredJurisdiction: SAUDI_COUNTRY_CODE,
        requiredPurpose: "provider_service_draft_authoring",
      })
    ).toEqual({ ok: false, code: "POLICY_PURPOSE_MISMATCH" })
  })

  it("refuses a purpose the policy does not declare", () => {
    expect(resolve({ requiredPurpose: "analytics" })).toEqual({
      ok: false,
      code: "POLICY_PURPOSE_MISMATCH",
    })
  })

  it("refuses an unknown or uncovered retention class", () => {
    expect(resolve({ retentionClass: "service-invoice" })).toEqual({
      ok: false,
      code: "RETENTION_CLASS_UNSUPPORTED",
    })
    expect(
      resolve({
        policySet: policySet(),
        retentionClass: "service-audit-event",
      })
    ).toEqual({ ok: false, code: "RETENTION_CLASS_UNSUPPORTED" })
  })

  it("refuses untrusted server time", () => {
    expect(resolve({ trustedNow: new Date(Number.NaN) })).toEqual({
      ok: false,
      code: "TRUSTED_TIME_INVALID",
    })
    expect(resolve({ trustedNow: "2026-08-20" as never })).toEqual({
      ok: false,
      code: "TRUSTED_TIME_INVALID",
    })
  })

  it("refuses an invalid retention clock", () => {
    expect(resolve({ retentionClockAt: new Date(Number.NaN) })).toEqual({
      ok: false,
      code: "RETENTION_CLOCK_INVALID",
    })
  })

  it("refuses a deadline that would overflow the representable range", () => {
    const nearMax = new Date(8_640_000_000_000_000)
    expect(resolve({ retentionClockAt: nearMax })).toEqual({
      ok: false,
      code: "RETENTION_CLOCK_INVALID",
    })
    expect(
      resolve({
        retentionClass: "service-command-idempotency",
        retentionClockAt: nearMax,
      })
    ).toEqual({ ok: false, code: "RETENTION_CLOCK_INVALID" })
  })

  it("never returns a decision on failure", () => {
    for (const result of [
      resolve({ policySet: null }),
      resolve({ environment: "production" }),
      resolve({ retentionClass: "unknown" }),
      resolve({ trustedNow: new Date(Number.NaN) }),
    ]) {
      expect(result.ok).toBe(false)
      expect(result).not.toHaveProperty("decision")
    }
  })
})

describe("resolveServiceRetentionEnvelope deadline derivation", () => {
  it("derives purgeAfter and warnAfter from the trusted retention clock", () => {
    const result = resolve({
      retentionClockAt: new Date("2026-08-20T10:00:00.000Z"),
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.decision.retentionClass).toBe("service-gig-draft")
    expect(result.decision.retentionPolicyVersion).toBe(PROVISIONAL_VERSION)
    expect(result.decision.purgeAfter?.toISOString()).toBe(
      "2027-08-20T10:00:00.000Z"
    )
    expect(result.decision.warnAfter?.toISOString()).toBe(
      "2027-07-20T10:00:00.000Z"
    )
  })

  it("adds day-based retention for terminal idempotency records", () => {
    const result = resolve({
      retentionClass: "service-command-idempotency",
      retentionClockAt: new Date("2026-08-20T10:00:00.000Z"),
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.decision.purgeAfter?.toISOString()).toBe(
      "2026-11-18T10:00:00.000Z"
    )
    expect(result.decision.warnAfter).toBeNull()
  })

  it.each([
    ["2026-01-31T12:00:00.000Z", 1, "2026-02-28T12:00:00.000Z"],
    ["2024-01-31T12:00:00.000Z", 1, "2024-02-29T12:00:00.000Z"],
    ["2026-08-31T00:00:00.000Z", 6, "2027-02-28T00:00:00.000Z"],
    ["2026-12-15T23:59:59.999Z", 1, "2027-01-15T23:59:59.999Z"],
  ])(
    "clamps calendar-month arithmetic from %s by %i months",
    (from, amount, expected) => {
      const set = policySet({
        classes: [classPolicy({ retentionPeriod: { unit: "MONTH", amount } })],
      })
      const result = resolve({
        policySet: set,
        retentionClockAt: new Date(from),
      })
      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(result.decision.purgeAfter?.toISOString()).toBe(expected)
    }
  )

  it("leaves the deadline absent while the retention clock has not started", () => {
    const result = resolve({
      retentionClass: "service-command-idempotency",
      retentionClockAt: null,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.decision.purgeAfter).toBeNull()
    expect(result.decision.warnAfter).toBeNull()
    expect(result.decision.retentionPolicyVersion).toBe(PROVISIONAL_VERSION)
  })

  it("suspends the deadline while a legal hold is active", () => {
    const result = resolve({
      legalHoldActive: true,
      retentionClockAt: new Date("2020-01-01T00:00:00.000Z"),
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.decision.purgeAfter).toBeNull()
    expect(result.decision.warnAfter).toBeNull()
  })

  it("still rejects a malformed clock when a hold is active", () => {
    expect(
      resolve({ legalHoldActive: true, retentionClockAt: new Date(Number.NaN) })
    ).toEqual({ ok: false, code: "RETENTION_CLOCK_INVALID" })
  })

  it("exposes only server-owned fields and stays frozen", () => {
    const result = resolve()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.keys(result.decision).sort()).toEqual([
      "purgeAfter",
      "retentionClass",
      "retentionPolicyVersion",
      "warnAfter",
    ])
    expect(Object.isFrozen(result.decision)).toBe(true)
  })

  it("is deterministic for identical input", () => {
    expect(resolve()).toEqual(resolve())
  })
})

describe("planServiceRetentionPurge", () => {
  it("propagates policy failures before evaluating candidates", () => {
    expect(plan({ policySet: null })).toEqual({
      ok: false,
      code: "POLICY_UNAVAILABLE",
    })
    expect(plan({ environment: "production" })).toEqual({
      ok: false,
      code: "POLICY_NOT_PRODUCTION_APPROVED",
    })
    expect(plan({ trustedNow: new Date(Number.NaN) })).toEqual({
      ok: false,
      code: "TRUSTED_TIME_INVALID",
    })
  })

  it("refuses a batch larger than the supported limit", () => {
    const candidates = Array.from(
      { length: SERVICE_RETENTION_MAX_PURGE_BATCH + 1 },
      (_value, index) => candidate({ recordId: `record-${index}` })
    )
    expect(plan({ candidates })).toEqual({
      ok: false,
      code: "BATCH_LIMIT_EXCEEDED",
    })
  })

  it("refuses a duplicated candidate rather than planning it twice", () => {
    expect(plan({ candidates: [candidate(), candidate()] })).toEqual({
      ok: false,
      code: "DUPLICATE_CANDIDATE",
    })
  })

  it("plans the same candidate id once per distinct retention class", () => {
    const result = plan({
      candidates: [
        candidate(),
        candidate({ retentionClass: "service-audit-event" }),
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.evaluatedCount).toBe(2)
  })

  it.each([
    ["an empty record id", { recordId: "" }],
    ["an untrimmed record id", { recordId: " record-1" }],
    ["a control character in the record id", { recordId: "record\u0000" }],
    ["an oversized record id", { recordId: "r".repeat(129) }],
    ["a malformed purge deadline", { purgeAfter: new Date(Number.NaN) }],
  ])("refuses the whole batch for %s", (_label, overrides) => {
    expect(plan({ candidates: [candidate(overrides)] })).toEqual({
      ok: false,
      code: "CANDIDATE_INVALID",
    })
  })

  it("keeps an elapsed deadline from overriding an active hold", () => {
    const result = plan({
      candidates: [candidate({ legalHoldActive: true })],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.entries[0].action).toBe("RETAIN")
    expect(result.plan.entries[0].blockedBy).toContain("LEGAL_HOLD_ACTIVE")
    expect(result.plan.purgeableCount).toBe(0)
  })

  it("collects every blocking reason instead of stopping at the first", () => {
    const result = plan({
      candidates: [
        candidate({
          retentionClass: "service-warranty",
          retentionPolicyVersion: "service-retention-other",
          purgeAfter: null,
          legalHoldActive: true,
          referenceActive: true,
        }),
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect([...result.plan.entries[0].blockedBy].sort()).toEqual([
      "LEGAL_HOLD_ACTIVE",
      "POLICY_VERSION_MISMATCH",
      "PURGE_DEADLINE_ABSENT",
      "REFERENCE_ACTIVE",
      "RETENTION_CLASS_UNSUPPORTED",
    ])
  })

  it("blocks a record stamped with a different policy version", () => {
    const result = plan({
      candidates: [
        candidate({ retentionPolicyVersion: "service-retention-legacy" }),
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.entries[0].blockedBy).toContain(
      "POLICY_VERSION_MISMATCH"
    )
  })

  it("blocks a deadline that has not been reached", () => {
    const set = approvedSet()
    const result = plan({
      policySet: set,
      candidates: [
        candidate({
          retentionPolicyVersion: set.policyVersion,
          purgeAfter: new Date("2026-08-20T10:00:00.001Z"),
        }),
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.entries[0].blockedBy).toEqual([
      "PURGE_DEADLINE_NOT_REACHED",
    ])
  })

  it("treats the deadline as reached at the exact boundary", () => {
    const set = approvedSet()
    const result = plan({
      policySet: set,
      candidates: [
        candidate({
          retentionPolicyVersion: set.policyVersion,
          purgeAfter: new Date("2026-08-20T10:00:00.000Z"),
        }),
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.entries[0].action).toBe("PURGE")
  })

  it("blocks destruction while the provisional set leaves disposition undecided", () => {
    const result = plan()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.entries[0].action).toBe("RETAIN")
    expect(result.plan.entries[0].disposition).toBeNull()
    expect(result.plan.entries[0].blockedBy).toEqual(["DISPOSITION_UNDECIDED"])
  })

  it("plans destruction only once an approved set decides the disposition", () => {
    const set = approvedSet()
    const result = plan({
      environment: "production",
      policySet: set,
      candidates: [candidate({ retentionPolicyVersion: set.policyVersion })],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.entries[0]).toEqual({
      recordId: "record-1",
      retentionClass: "service-gig-draft",
      action: "PURGE",
      disposition: "DELETE",
      blockedBy: [],
    })
    expect(result.plan.purgeableCount).toBe(1)
    expect(result.plan.retainedCount).toBe(0)
  })

  it("reports sanitized aggregate counts and stays frozen", () => {
    const set = approvedSet()
    const result = plan({
      environment: "production",
      policySet: set,
      candidates: [
        candidate({ retentionPolicyVersion: set.policyVersion }),
        candidate({
          recordId: "record-2",
          retentionPolicyVersion: set.policyVersion,
          legalHoldActive: true,
        }),
        candidate({
          recordId: "record-3",
          retentionPolicyVersion: set.policyVersion,
          purgeAfter: null,
        }),
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.evaluatedCount).toBe(3)
    expect(result.plan.purgeableCount).toBe(1)
    expect(result.plan.retainedCount).toBe(2)
    expect(result.plan.blockedCounts).toEqual({
      DISPOSITION_UNDECIDED: 0,
      LEGAL_HOLD_ACTIVE: 1,
      POLICY_VERSION_MISMATCH: 0,
      PURGE_DEADLINE_ABSENT: 1,
      PURGE_DEADLINE_NOT_REACHED: 0,
      REFERENCE_ACTIVE: 0,
      RETENTION_CLASS_UNSUPPORTED: 0,
    })
    expect(Object.keys(result.plan.entries[0]).sort()).toEqual([
      "action",
      "blockedBy",
      "disposition",
      "recordId",
      "retentionClass",
    ])
    expect(Object.isFrozen(result.plan)).toBe(true)
    expect(Object.isFrozen(result.plan.entries)).toBe(true)
  })

  it("is idempotent across repeated planning runs", () => {
    expect(plan()).toEqual(plan())
  })

  it("plans an empty batch without failing", () => {
    const result = plan({ candidates: [] })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.evaluatedCount).toBe(0)
    expect(result.plan.purgeableCount).toBe(0)
  })
})
