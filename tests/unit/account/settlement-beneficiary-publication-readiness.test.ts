// @vitest-environment node

import { describe, expect, it, vi } from "vitest"

import {
  evaluateSettlementBeneficiaryPublicationReadiness,
  evaluateSettlementBeneficiaryPublicationStructuralAdvisory,
  SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION,
  verifySettlementBeneficiaryPublicationCryptoIntegrity,
} from "@/lib/account/settlement-beneficiary/readiness"
import {
  encryptSettlementBeneficiaryIban,
  fingerprintSettlementBeneficiaryIban,
} from "@/lib/account/settlement-beneficiary/field-protection"
import {
  SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
  SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
  SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
  SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
  SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
  SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
} from "@/lib/account/settlement-beneficiary/policy"
import { generateSyntheticSaudiIban } from "@/lib/finance/iban"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createInitialVerifiedSettlementBeneficiaryDocument,
  type SettlementBeneficiaryProjection,
} from "@/lib/db/repositories/settlement-beneficiary-document"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { ClientSession } from "mongodb"

const NOW = new Date("2026-08-29T12:00:00.000Z")
const OWNER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const OTHER_OWNER_ID = parseInternalUserId(
  "00000000-0000-4000-8000-000000000888"
)
const BENEFICIARY_ID = "00000000-0000-4000-8000-000000000101"
const IBAN = generateSyntheticSaudiIban(
  "settlement-publication-readiness",
  "80"
)
const BENEFICIARY_NAME = "Reviewed User"

function repositoryContext(): RepositoryContext {
  return Object.freeze({
    requestId: "request-settlement-publication-readiness",
    correlationId: "correlation-settlement-publication-readiness",
    actorUserId: OWNER_ID,
    securityVersion: 1,
    session: { inTransaction: vi.fn(() => false) } as unknown as ClientSession,
  })
}

function verifiedCandidate(
  overrides: Partial<SettlementBeneficiaryProjection> = {}
): SettlementBeneficiaryProjection {
  return Object.freeze({
    _id: BENEFICIARY_ID,
    documentKind: SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
    schemaVersion: SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
    ownerUserId: OWNER_ID,
    country: "SA" as const,
    ibanEnvelope: encryptSettlementBeneficiaryIban({
      beneficiaryId: BENEFICIARY_ID,
      ownerUserId: OWNER_ID,
      normalizedIban: IBAN,
    }),
    ibanProtectionContextVersion:
      SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
    ibanFingerprint: fingerprintSettlementBeneficiaryIban({
      ownerUserId: OWNER_ID,
      normalizedIban: IBAN,
    }),
    ibanFingerprintDomain: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
    ibanFingerprintVersion: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
    ibanLastFour: IBAN.slice(-4),
    bankCode: "80",
    bankRegistryVersion: SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
    bankDisplayName: "Al Rajhi Bank",
    beneficiaryName: BENEFICIARY_NAME,
    bic: null,
    status: "VERIFIED" as const,
    verificationMethod: SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
    bankOwnershipVerified: false,
    ownerAttestationVersion: SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
    ownerAttestedAt: NOW,
    verifiedAt: NOW,
    verifiedBy: null,
    changeRequestedAt: null,
    settlementHoldUntil: null,
    supersededById: null,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    ...overrides,
  })
}

function evaluateParsed(
  candidate: SettlementBeneficiaryProjection,
  overrides: {
    ownerUserId?: typeof OWNER_ID
    evaluatedAt?: Date
  } = {}
) {
  return evaluateSettlementBeneficiaryPublicationStructuralAdvisory({
    ownerUserId: overrides.ownerUserId ?? OWNER_ID,
    evaluatedAt: overrides.evaluatedAt ?? NOW,
    candidate,
  })
}

async function evaluateAuthority(
  candidate: SettlementBeneficiaryProjection,
  overrides: {
    ownerUserId?: typeof OWNER_ID
    evaluatedAt?: Date
  } = {}
) {
  const repository = {
    findActiveByOwner: vi.fn(async () => repositorySuccess(candidate)),
  }
  return evaluateSettlementBeneficiaryPublicationReadiness(
    repositoryContext(),
    {
      ownerUserId: overrides.ownerUserId ?? OWNER_ID,
      evaluatedAt: overrides.evaluatedAt ?? NOW,
    },
    { repository }
  )
}

describe("settlement beneficiary publication readiness", () => {
  it("returns ready for an exact valid initial A2 row with bankOwnershipVerified=false", async () => {
    const candidate = verifiedCandidate()
    const cryptoIntegrity =
      verifySettlementBeneficiaryPublicationCryptoIntegrity({
        candidate,
        ownerUserId: OWNER_ID,
      })

    const structuralAdvisory = evaluateParsed(candidate)
    const result = await evaluateAuthority(candidate)

    expect(structuralAdvisory).toEqual({ ready: true })
    expect(structuralAdvisory).not.toHaveProperty("authority")
    expect(result).toEqual({
      ready: true,
      authority: {
        beneficiaryId: BENEFICIARY_ID,
        beneficiaryVersion: 1,
        evaluatorVersion:
          SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION,
        evaluatedAt: NOW,
      },
    })
    expect(cryptoIntegrity).toEqual({ ok: true })
    expect(JSON.stringify(result)).not.toContain(IBAN)
    expect(JSON.stringify(result)).not.toContain(candidate.ibanFingerprint)
    expect(JSON.stringify(result)).not.toContain(candidate.ibanLastFour)
  })

  it("denies pending, rejected, suspended, superseded, held, and change-requested rows", () => {
    const pending = evaluateParsed(
      verifiedCandidate({ status: "PENDING_VERIFICATION" })
    )
    expect(pending).toEqual({ ready: false, reason: "NOT_READY" })

    const rejected = evaluateParsed(verifiedCandidate({ status: "REJECTED" }))
    expect(rejected).toEqual({ ready: false, reason: "NOT_READY" })

    const suspended = evaluateParsed(verifiedCandidate({ status: "SUSPENDED" }))
    expect(suspended).toEqual({ ready: false, reason: "NOT_READY" })

    const superseded = evaluateParsed(
      verifiedCandidate({
        status: "SUPERSEDED",
        supersededById: "00000000-0000-4000-8000-000000000202",
      })
    )
    expect(superseded).toEqual({ ready: false, reason: "NOT_READY" })

    const held = evaluateParsed(
      verifiedCandidate({
        settlementHoldUntil: new Date(NOW.getTime() + 60_000),
      })
    )
    expect(held).toEqual({ ready: false, reason: "NOT_READY" })

    const changeRequested = evaluateParsed(
      verifiedCandidate({
        changeRequestedAt: new Date(NOW.getTime() + 60_000),
      })
    )
    expect(changeRequested).toEqual({ ready: false, reason: "NOT_READY" })
  })

  it("denies wrong owner, future trusted timestamps, and method drift", () => {
    const wrongOwner = evaluateParsed(verifiedCandidate(), {
      ownerUserId: OTHER_OWNER_ID,
    })
    expect(wrongOwner).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const futureVerifiedAt = evaluateParsed(
      verifiedCandidate({
        verifiedAt: new Date(NOW.getTime() + 60_000),
        ownerAttestedAt: new Date(NOW.getTime() + 60_000),
      })
    )
    expect(futureVerifiedAt).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const futureUpdatedAt = evaluateParsed(
      verifiedCandidate({
        updatedAt: new Date(NOW.getTime() + 60_000),
      })
    )
    expect(futureUpdatedAt).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const invalidEvaluationTime =
      evaluateSettlementBeneficiaryPublicationStructuralAdvisory({
        ownerUserId: OWNER_ID,
        evaluatedAt: "invalid" as never,
        candidate: verifiedCandidate(),
      })
    expect(invalidEvaluationTime).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const methodDrift = evaluateParsed(
      verifiedCandidate({
        verificationMethod: "UNEXPECTED_METHOD",
      })
    )
    expect(methodDrift).toEqual({ ready: false, reason: "NOT_READY" })
  })

  it("fails closed on corrupt envelopes, decrypt failure, and derived-field mismatch", async () => {
    const candidate = verifiedCandidate()

    const transplantCandidate = verifiedCandidate({
      ibanEnvelope: encryptSettlementBeneficiaryIban({
        beneficiaryId: "00000000-0000-4000-8000-000000000999",
        ownerUserId: OWNER_ID,
        normalizedIban: IBAN,
      }),
    })
    const transplant = await evaluateAuthority(transplantCandidate)
    expect(transplant).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const fingerprintMismatchCandidate = verifiedCandidate({
      ibanFingerprint: "0".repeat(64),
    })
    const fingerprintMismatch = await evaluateAuthority(
      fingerprintMismatchCandidate
    )
    expect(fingerprintMismatch).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const corruptSuspendedCandidate = verifiedCandidate({
      status: "SUSPENDED",
      ibanFingerprint: "0".repeat(64),
      updatedAt: new Date(NOW.getTime() + 1),
      version: 2,
    })
    const corruptSuspended = await evaluateAuthority(
      corruptSuspendedCandidate,
      { evaluatedAt: new Date(NOW.getTime() + 1) }
    )
    expect(corruptSuspended).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const lastFourMismatchCandidate = verifiedCandidate({
      ibanLastFour: "9999",
    })
    const lastFourMismatch = await evaluateAuthority(lastFourMismatchCandidate)
    expect(lastFourMismatch).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const bankCodeMismatchCandidate = verifiedCandidate({
      bankCode: "10",
    })
    const bankCodeMismatch = await evaluateAuthority(bankCodeMismatchCandidate)
    expect(bankCodeMismatch).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const bankNameMismatchCandidate = verifiedCandidate({
      bankDisplayName: "Saudi National Bank",
    })
    const bankNameMismatch = await evaluateAuthority(bankNameMismatchCandidate)
    expect(bankNameMismatch).toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const cryptoFailure = verifySettlementBeneficiaryPublicationCryptoIntegrity(
      {
        candidate,
        ownerUserId: OTHER_OWNER_ID,
      }
    )
    expect(cryptoFailure).toEqual({ ok: false })
  })

  it("rejects noncanonical plaintext, auth-tag corruption, and crypto configuration failure", async () => {
    const noncanonicalPlaintext = verifiedCandidate({
      ibanEnvelope: encryptSettlementBeneficiaryIban({
        beneficiaryId: BENEFICIARY_ID,
        ownerUserId: OWNER_ID,
        normalizedIban: IBAN.toLowerCase(),
      }),
    })
    await expect(evaluateAuthority(noncanonicalPlaintext)).resolves.toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    const candidate = verifiedCandidate()
    const corruptedTagBytes = Buffer.from(candidate.ibanEnvelope.tag, "base64")
    corruptedTagBytes[0] ^= 1
    const corruptedTag = verifiedCandidate({
      ibanEnvelope: Object.freeze({
        ...candidate.ibanEnvelope,
        tag: corruptedTagBytes.toString("base64"),
      }),
    })
    await expect(evaluateAuthority(corruptedTag)).resolves.toEqual({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })

    try {
      vi.stubEnv("JNBK_FIELD_ENCRYPTION_KEY_V1", "invalid")
      expect(
        verifySettlementBeneficiaryPublicationCryptoIntegrity({
          candidate,
          ownerUserId: OWNER_ID,
        })
      ).toEqual({ ok: false })
    } finally {
      vi.unstubAllEnvs()
    }

    try {
      vi.stubEnv("JNBK_FIELD_HMAC_KEY_V1", "invalid")
      expect(
        verifySettlementBeneficiaryPublicationCryptoIntegrity({
          candidate,
          ownerUserId: OWNER_ID,
        })
      ).toEqual({ ok: false })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("maps repository failures and malformed projections to dependency unavailable", async () => {
    const repository = {
      findActiveByOwner: vi.fn(async () =>
        repositoryFailure("UNAVAILABLE", "Beneficiary lookup unavailable")
      ),
    }

    await expect(
      evaluateSettlementBeneficiaryPublicationReadiness(
        repositoryContext(),
        { ownerUserId: OWNER_ID, evaluatedAt: NOW },
        { repository }
      )
    ).resolves.toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })

    repository.findActiveByOwner.mockImplementationOnce(async () => {
      throw new Error("repository exploded")
    })
    await expect(
      evaluateSettlementBeneficiaryPublicationReadiness(
        repositoryContext(),
        { ownerUserId: OWNER_ID, evaluatedAt: NOW },
        { repository }
      )
    ).resolves.toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })

    repository.findActiveByOwner.mockResolvedValueOnce(
      repositorySuccess("bad" as never)
    )
    await expect(
      evaluateSettlementBeneficiaryPublicationReadiness(
        repositoryContext(),
        { ownerUserId: OWNER_ID, evaluatedAt: NOW },
        { repository }
      )
    ).resolves.toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })

    repository.findActiveByOwner.mockResolvedValueOnce(
      repositorySuccess({
        ...verifiedCandidate(),
        documentKind: "WRONG_DOCUMENT_KIND",
      } as never)
    )
    await expect(
      evaluateSettlementBeneficiaryPublicationReadiness(
        repositoryContext(),
        { ownerUserId: OWNER_ID, evaluatedAt: NOW },
        { repository }
      )
    ).resolves.toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })

    repository.findActiveByOwner.mockResolvedValueOnce(
      repositorySuccess({
        ...verifiedCandidate(),
        status: "PENDING_VERIFICATION",
        documentKind: "WRONG_DOCUMENT_KIND",
      } as never)
    )
    await expect(
      evaluateSettlementBeneficiaryPublicationReadiness(
        repositoryContext(),
        { ownerUserId: OWNER_ID, evaluatedAt: NOW },
        { repository }
      )
    ).resolves.toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
  })

  it("forwards the exact owner filter and repository session", async () => {
    const context = repositoryContext()
    const repository = {
      findActiveByOwner: vi.fn(async () => repositorySuccess(null)),
    }

    await evaluateSettlementBeneficiaryPublicationReadiness(
      context,
      { ownerUserId: OWNER_ID, evaluatedAt: NOW },
      { repository }
    )

    expect(repository.findActiveByOwner).toHaveBeenCalledWith(context, {
      ownerUserId: OWNER_ID,
    })
  })

  it("returns NOT_READY when no active candidate exists", async () => {
    const repository = {
      findActiveByOwner: vi.fn(async () => repositorySuccess(null)),
    }

    await expect(
      evaluateSettlementBeneficiaryPublicationReadiness(
        repositoryContext(),
        { ownerUserId: OWNER_ID, evaluatedAt: NOW },
        { repository }
      )
    ).resolves.toEqual({ ready: false, reason: "NOT_READY" })
  })

  it("classifies recognized non-ready repository rows without treating history as ready", async () => {
    const pendingDocument = createInitialVerifiedSettlementBeneficiaryDocument({
      beneficiaryId: BENEFICIARY_ID,
      ownerUserId: OWNER_ID,
      ibanEnvelope: encryptSettlementBeneficiaryIban({
        beneficiaryId: BENEFICIARY_ID,
        ownerUserId: OWNER_ID,
        normalizedIban: IBAN,
      }),
      ibanFingerprint: fingerprintSettlementBeneficiaryIban({
        ownerUserId: OWNER_ID,
        normalizedIban: IBAN,
      }),
      ibanLastFour: IBAN.slice(-4),
      bankCode: "80",
      bankDisplayName: "Al Rajhi Bank",
      beneficiaryName: BENEFICIARY_NAME,
      commandTime: NOW,
    })

    const repository = {
      findActiveByOwner: vi.fn(async () =>
        repositorySuccess({
          ...pendingDocument,
          status: "PENDING_VERIFICATION" as const,
        })
      ),
    }

    await expect(
      evaluateSettlementBeneficiaryPublicationReadiness(
        repositoryContext(),
        { ownerUserId: OWNER_ID, evaluatedAt: NOW },
        { repository }
      )
    ).resolves.toEqual({ ready: false, reason: "NOT_READY" })

    const corruptTagBytes = Buffer.from(
      pendingDocument.ibanEnvelope.tag,
      "base64"
    )
    corruptTagBytes[0] ^= 1
    repository.findActiveByOwner.mockResolvedValueOnce(
      repositorySuccess({
        ...pendingDocument,
        status: "PENDING_VERIFICATION" as const,
        ibanEnvelope: Object.freeze({
          ...pendingDocument.ibanEnvelope,
          tag: corruptTagBytes.toString("base64"),
        }),
      })
    )

    await expect(
      evaluateSettlementBeneficiaryPublicationReadiness(
        repositoryContext(),
        { ownerUserId: OWNER_ID, evaluatedAt: NOW },
        { repository }
      )
    ).resolves.toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
  })

  it("evaluates the async authority wrapper for a valid owner-scoped row", async () => {
    const candidate = verifiedCandidate()
    const repository = {
      findActiveByOwner: vi.fn(async () => repositorySuccess(candidate)),
    }

    const result = await evaluateSettlementBeneficiaryPublicationReadiness(
      repositoryContext(),
      { ownerUserId: OWNER_ID, evaluatedAt: NOW },
      { repository }
    )

    expect(result.ready).toBe(true)
    if (result.ready) {
      expect(result.authority.beneficiaryId).toBe(BENEFICIARY_ID)
      expect(result.authority.evaluatorVersion).toBe(
        SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION
      )
    }
  })

  it("never exposes raw IBAN or client-controlled readiness inputs", async () => {
    const candidate = verifiedCandidate()
    const repository = {
      findActiveByOwner: vi.fn(async () => repositorySuccess(candidate)),
    }

    const result = await evaluateSettlementBeneficiaryPublicationReadiness(
      repositoryContext(),
      {
        ownerUserId: OWNER_ID,
        evaluatedAt: NOW,
        beneficiaryReady: true,
        beneficiaryId: "client-selected-id",
        verificationStatus: "VERIFIED",
        verificationMethod: SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
        bankOwnershipVerified: true,
        ibanLastFour: "1234",
        maskedIban: "SA00 **** **** 1234",
      } as never,
      { repository }
    )

    expect(result.ready).toBe(true)
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain(IBAN)
    expect(serialized).not.toContain("client-selected-id")
    expect(serialized).not.toContain("maskedIban")
    expect(serialized).not.toContain("beneficiaryReady")
  })

  it("freezes ready result objects and defensively copies trusted time evidence", async () => {
    const result = await evaluateAuthority(verifiedCandidate())
    expect(result.ready).toBe(true)
    if (!result.ready) {
      throw new Error("expected ready result")
    }

    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result.authority)).toBe(true)
    expect(Object.isFrozen(result.authority.evaluatedAt)).toBe(true)
    expect(result.authority.evaluatedAt).not.toBe(NOW)
    expect(() => {
      ;(result.authority as { beneficiaryVersion: number }).beneficiaryVersion =
        2
    }).toThrow()
  })

  it("is deterministic across repeated pure evaluations", () => {
    const candidate = verifiedCandidate()
    const first = evaluateParsed(candidate)
    const second = evaluateParsed(candidate)
    expect(first).toEqual(second)
  })
})
