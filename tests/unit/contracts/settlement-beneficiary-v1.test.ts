import { describe, expect, it } from "vitest"

import { normalizeBeneficiaryName } from "@/lib/account/settlement-beneficiary/policy"
import { settlementBeneficiaryCreateSchema } from "@/lib/contracts/account-schemas"
import {
  mapSettlementBeneficiaryCreateToV1,
  type SettlementBeneficiaryProjection,
} from "@/lib/db/repositories/settlement-beneficiary-document"
import { generateSyntheticSaudiIban } from "@/lib/finance/iban"
import { parseInternalUserId } from "@/lib/db/object-id"

const OWNER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const CREATED_AT = new Date("2026-08-27T12:00:00.000Z")

function verifiedProjection(): SettlementBeneficiaryProjection {
  return Object.freeze({
    _id: "00000000-0000-4000-8000-000000000101",
    ownerUserId: OWNER_ID,
    country: "SA",
    ibanEnvelope: {
      format: "jnbk-field-v1" as const,
      keyVersion: 1 as const,
      iv: "iv",
      ciphertext: "cipher",
      tag: "tag",
    },
    ibanFingerprint: "f".repeat(64),
    ibanLastFour: "7519",
    bankCode: "80",
    bankDisplayName: "Al Rajhi Bank",
    beneficiaryName: "Reviewed User",
    bic: null,
    status: "VERIFIED",
    verificationMethod: "OWNER_ATTESTED_STRUCTURAL_V1",
    bankOwnershipVerified: false,
    ownerAttestationVersion: "OWNER_ATTESTED_STRUCTURAL_V1",
    ownerAttestedAt: CREATED_AT,
    verifiedAt: CREATED_AT,
    changeRequestedAt: null,
    settlementHoldUntil: null,
    supersededById: null,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    version: 1,
  })
}

describe("settlement beneficiary v1 contract", () => {
  it("requires explicit owner attestation and rejects caller BIC", () => {
    const iban = generateSyntheticSaudiIban("settlement-contract", "80")
    const valid = settlementBeneficiaryCreateSchema.safeParse({
      iban,
      beneficiaryName: "Reviewed User",
      ownerAttestationAccepted: true,
    })
    expect(valid.success).toBe(true)

    const missingAttestation = settlementBeneficiaryCreateSchema.safeParse({
      iban,
      beneficiaryName: "Reviewed User",
    })
    expect(missingAttestation.success).toBe(false)

    const callerBic = settlementBeneficiaryCreateSchema.safeParse({
      iban,
      beneficiaryName: "Reviewed User",
      ownerAttestationAccepted: true,
      bic: "RIBLSARI",
    })
    expect(callerBic.success).toBe(false)
  })

  it("normalizes beneficiary names once for persistence and digesting", () => {
    expect(normalizeBeneficiaryName("  Reviewed   User  ")).toBe(
      "Reviewed User"
    )
    expect(normalizeBeneficiaryName("")).toBeNull()
    expect(normalizeBeneficiaryName("a".repeat(121))).toBeNull()
    expect(normalizeBeneficiaryName("Reviewed\tUser")).toBeNull()
    expect(normalizeBeneficiaryName("Reviewed\nUser")).toBeNull()
    expect(normalizeBeneficiaryName("Reviewed\fUser")).toBeNull()
    expect(normalizeBeneficiaryName("Reviewed\u202eUser")).toBeNull()
    expect(normalizeBeneficiaryName("Reviewed\u2066User")).toBeNull()
  })

  it("maps the A2 create DTO with explicit false bank-ownership semantics", () => {
    const dto = mapSettlementBeneficiaryCreateToV1(verifiedProjection())

    expect(dto).toEqual({
      beneficiaryId: "00000000-0000-4000-8000-000000000101",
      ibanLastFour: "7519",
      bankDisplayName: "Al Rajhi Bank",
      beneficiaryName: "Reviewed User",
      verificationStatus: "VERIFIED",
      verificationMethod: "OWNER_ATTESTED_STRUCTURAL_V1",
      bankOwnershipVerified: false,
      version: 1,
      createdAt: CREATED_AT.toISOString(),
    })
    expect(dto).not.toHaveProperty("updatedAt")
    expect(dto).not.toHaveProperty("bankCode")
    expect(dto).not.toHaveProperty("ibanFingerprint")
  })
})
