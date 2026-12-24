import { describe, expect, it } from "vitest"

import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION } from "@/lib/account/settlement-beneficiary/readiness"
import {
  mapServicePublicationDocumentToRecord,
  mapServicePublicationToDocument,
} from "@/lib/db/repositories/service-publication-document"
import { mapServiceGigOwnerDraftDto } from "@/lib/api/v1/service-gig-owner-dto"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  createTestBeneficiaryPublicationAuthority,
  createServiceGigHeadRecord,
  createServicePublicationRecord,
} from "@/tests/unit/db/service-gig-test-fixtures"

describe("publication beneficiary readiness v1 contract", () => {
  it("registers the stable publication blocker without route emission", () => {
    expect(API_ERROR_CODES.SETTLEMENT_BENEFICIARY_REQUIRED).toBe(
      "SETTLEMENT_BENEFICIARY_REQUIRED"
    )
  })

  it("round-trips immutable beneficiary authority in publication documents", () => {
    const record = createServicePublicationRecord()
    const authority = record.snapshot.snapshot.beneficiaryPublicationAuthority
    expect(authority.evaluatorVersion).toBe(
      SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION
    )

    const roundTrip = mapServicePublicationDocumentToRecord({
      _id: record.publicationId,
      schemaVersion: 1,
      serviceId: record.serviceId,
      ownerUserId: record.ownerUserId,
      providerProfileId: record.providerProfileId,
      revision: record.revision,
      sourceDraftVersion: record.sourceDraftVersion,
      createdAt: record.createdAt,
      snapshot: record.snapshot,
      dispositionState: record.disposition.dispositionState,
      dispositionVersion: record.disposition.dispositionVersion,
      submittedAt: record.disposition.submittedAt,
      activatedAt: record.disposition.activatedAt,
      lastActivatedAt: record.disposition.lastActivatedAt,
      rejectedAt: record.disposition.rejectedAt,
      withdrawnAt: record.disposition.withdrawnAt,
      supersededAt: record.disposition.supersededAt,
      dispositionReasonCode: record.disposition.dispositionReasonCode,
      deletionState: record.retention.deletionState,
      deletedAt: record.retention.deletedAt,
      retentionClass: record.retention.retentionClass,
      retentionPolicyVersion: record.retention.retentionPolicyVersion,
      legalHold: record.retention.legalHold,
      purgeAfter: record.retention.purgeAfter,
    })
    expect(roundTrip.snapshot.snapshot.beneficiaryPublicationAuthority).toEqual(
      authority
    )
  })

  it("keeps owner/public DTO fixtures free of beneficiary authority fields", () => {
    const ownerDto = mapServiceGigOwnerDraftDto(createServiceGigHeadRecord())
    const serialized = JSON.stringify(ownerDto)
    expect(serialized).not.toContain("beneficiaryPublicationAuthority")
    expect(serialized).not.toContain("beneficiaryId")
    expect(serialized).not.toMatch(/iban/i)
    expect(serialized).not.toMatch(/fingerprint/i)
    expect(serialized).not.toMatch(/ciphertext/i)
  })

  it("accepts only the approved safe authority snapshot fields", () => {
    const authority = createTestBeneficiaryPublicationAuthority()
    expect(Object.keys(authority).sort()).toEqual(
      [
        "beneficiaryId",
        "beneficiaryVersion",
        "decidedAt",
        "evaluatorVersion",
      ].sort()
    )
    expect(authority).not.toHaveProperty("ibanLastFour")
    expect(authority).not.toHaveProperty("maskedIban")
    expect(authority).not.toHaveProperty("fingerprint")
  })

  it("fails closed on rehashed malformed publication authority", () => {
    const document = mapServicePublicationToDocument(
      createServicePublicationRecord()
    )
    const baseSnapshot = document.snapshot.snapshot
    const baseAuthority = baseSnapshot.beneficiaryPublicationAuthority
    const malformedAuthorities = [
      { ...baseAuthority, beneficiaryId: "not-a-beneficiary-uuid" },
      { ...baseAuthority, beneficiaryVersion: 0 },
      { ...baseAuthority, evaluatorVersion: "forged-evaluator" },
      { ...baseAuthority, decidedAt: "2026-08-03T08:00:01.000Z" },
      { ...baseAuthority, ownerUserId: "attacker-controlled" },
    ]

    for (const beneficiaryPublicationAuthority of malformedAuthorities) {
      const driftedSnapshot = {
        ...baseSnapshot,
        beneficiaryPublicationAuthority,
      }
      expect(() =>
        mapServicePublicationDocumentToRecord({
          ...document,
          snapshot: {
            ...document.snapshot,
            snapshot: driftedSnapshot,
            publicationSnapshotHash: hashCanonicalJson({
              ...driftedSnapshot,
              resolvedSchemaSnapshotHash:
                document.snapshot.resolvedSchemaSnapshotHash,
            }),
          },
        })
      ).toThrow()
    }
  })
})
