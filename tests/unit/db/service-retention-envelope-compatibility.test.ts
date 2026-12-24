import { describe, expect, it } from "vitest"

import {
  PersistenceDocumentError,
  parseServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"
import {
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
  SERVICE_RETENTION_POLICY_VERSION_PROVISIONAL_2026_08_04,
  findServiceRetentionPolicySet,
  planServiceRetentionPurge,
  resolveServiceRetentionEnvelope,
  type ServiceRetentionClass,
  type ServiceRetentionPolicySet,
} from "@/lib/domain/services/gigs/retention-policy"

const approvedSet = findServiceRetentionPolicySet(
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20
) as ServiceRetentionPolicySet

const NOW = new Date("2026-08-20T10:00:00.000Z")

function envelopeFrom(
  legalHoldActive: boolean,
  retentionClockAt: Date | null,
  retentionClass: ServiceRetentionClass = "service-gig-draft"
): Record<string, unknown> {
  const resolution = resolveServiceRetentionEnvelope({
    policySet: approvedSet,
    environment: "production",
    retentionClass,
    trustedNow: NOW,
    retentionClockAt,
    legalHoldActive,
    requiredJurisdiction: "SA",
  })
  if (!resolution.ok) {
    throw new Error(`unexpected retention failure: ${resolution.code}`)
  }
  return {
    deletionState: "active",
    deletedAt: null,
    retentionClass: resolution.decision.retentionClass,
    retentionPolicyVersion: resolution.decision.retentionPolicyVersion,
    legalHold: {
      active: legalHoldActive,
      holdId: null,
      authorityCode: null,
      reviewAt: null,
      version: 1,
    },
    purgeAfter: resolution.decision.purgeAfter,
  }
}

describe("resolved retention decisions satisfy the Service persistence envelope", () => {
  it("parses a resolved envelope for an unheld draft", () => {
    const parsed = parseServiceRetentionEnvelope(
      envelopeFrom(false, NOW),
      "gig.retention"
    )
    expect(parsed.retentionClass).toBe("service-gig-draft")
    expect(parsed.retentionPolicyVersion).toBe(
      SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20
    )
    expect(parsed.purgeAfter?.toISOString()).toBe("2027-08-20T10:00:00.000Z")
  })

  it("parses a resolved envelope whose retention clock has not started", () => {
    const parsed = parseServiceRetentionEnvelope(
      envelopeFrom(false, null),
      "gig.retention"
    )
    expect(parsed.purgeAfter).toBeNull()
  })

  // The persistence layer rejects an active hold that still carries a deadline,
  // so a hold-aware resolver is the only thing that can produce a valid write.
  it("parses a held envelope because the resolver suspends the deadline", () => {
    const parsed = parseServiceRetentionEnvelope(
      envelopeFrom(true, NOW),
      "gig.retention"
    )
    expect(parsed.legalHold.active).toBe(true)
    expect(parsed.purgeAfter).toBeNull()
  })

  it("still rejects a held envelope that carries a deadline", () => {
    const document = envelopeFrom(true, NOW)
    document.purgeAfter = new Date("2027-08-20T10:00:00.000Z")
    expect(() =>
      parseServiceRetentionEnvelope(document, "gig.retention")
    ).toThrow(PersistenceDocumentError)
  })

  it("emits a retention class and policy version the canonical token parser accepts", () => {
    for (const entry of approvedSet.classes) {
      const document = envelopeFrom(false, NOW, entry.retentionClass)
      expect(
        parseServiceRetentionEnvelope(document, "gig.retention").retentionClass
      ).toBe(entry.retentionClass)
    }
  })

  it("rejects a malformed persistence policy token", () => {
    const document = envelopeFrom(false, NOW)
    document.retentionPolicyVersion = "Service Retention"
    expect(() =>
      parseServiceRetentionEnvelope(document, "gig.retention")
    ).toThrow(PersistenceDocumentError)
  })

  it("blocks a stale persisted policy version at the current-policy purge boundary", () => {
    const document = envelopeFrom(false, NOW)
    document.retentionPolicyVersion =
      SERVICE_RETENTION_POLICY_VERSION_PROVISIONAL_2026_08_04
    const parsed = parseServiceRetentionEnvelope(document, "gig.retention")
    const result = planServiceRetentionPurge({
      policySet: approvedSet,
      environment: "production",
      trustedNow: new Date("2027-08-21T10:00:00.000Z"),
      requiredJurisdiction: "SA",
      candidates: [
        {
          recordId: "service-1",
          retentionClass: parsed.retentionClass,
          retentionPolicyVersion: parsed.retentionPolicyVersion,
          purgeAfter: parsed.purgeAfter,
          legalHoldActive: parsed.legalHold.active,
          referenceActive: false,
        },
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.entries[0].action).toBe("RETAIN")
    expect(result.plan.entries[0].blockedBy).toContain(
      "POLICY_VERSION_MISMATCH"
    )
  })
})
