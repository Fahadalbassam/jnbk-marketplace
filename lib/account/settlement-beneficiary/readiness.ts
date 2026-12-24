import "server-only"

import {
  decryptSettlementBeneficiaryIban,
  fingerprintSettlementBeneficiaryIban,
} from "@/lib/account/settlement-beneficiary/field-protection"
import { SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD } from "@/lib/account/settlement-beneficiary/policy"
import { lookupSaudiBankByCode } from "@/lib/finance/saudi-bank-registry"
import { normalizeSaudiIban } from "@/lib/finance/iban"
import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"
import {
  parseInitialVerifiedSettlementBeneficiaryDocument,
  type SettlementBeneficiaryProjection,
  type SettlementBeneficiaryStatus,
} from "@/lib/db/repositories/settlement-beneficiary-document"
import type { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

export const SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION =
  "settlement-beneficiary-publication-readiness-v1" as const

export type SettlementBeneficiaryPublicationReadiness =
  | Readonly<{
      ready: true
      authority: Readonly<{
        beneficiaryId: string
        beneficiaryVersion: number
        evaluatorVersion: typeof SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION
        evaluatedAt: Date
      }>
    }>
  | Readonly<{
      ready: false
      reason: "NOT_READY" | "DEPENDENCY_UNAVAILABLE"
    }>

export type SettlementBeneficiaryPublicationStructuralAdvisory =
  | Readonly<{ ready: true }>
  | Readonly<{
      ready: false
      reason: "NOT_READY" | "DEPENDENCY_UNAVAILABLE"
    }>

export type SettlementBeneficiaryPublicationReadinessCryptoIntegrity =
  Readonly<{ ok: true }> | Readonly<{ ok: false }>

export type SettlementBeneficiaryPublicationReadinessDependencies = Readonly<{
  repository: Pick<SettlementBeneficiaryRepository, "findActiveByOwner">
}>

const UNPARSED_NON_READY_STATUSES = new Set<SettlementBeneficiaryStatus>([
  "PENDING_VERIFICATION",
  "REJECTED",
])

function notReady(): SettlementBeneficiaryPublicationReadiness {
  return Object.freeze({ ready: false, reason: "NOT_READY" })
}

function dependencyUnavailable(): SettlementBeneficiaryPublicationReadiness {
  return Object.freeze({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
}

function validTrustedDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function parseStrictNonReadyCandidate(
  raw: unknown
): SettlementBeneficiaryProjection | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }

  const record = raw as Record<string, unknown>
  const status = record.status
  if (
    typeof status !== "string" ||
    !UNPARSED_NON_READY_STATUSES.has(status as SettlementBeneficiaryStatus)
  ) {
    return null
  }

  return parseInitialVerifiedSettlementBeneficiaryDocument({
    ...record,
    status: "VERIFIED",
  })
}

export function verifySettlementBeneficiaryPublicationCryptoIntegrity(
  input: Readonly<{
    candidate: SettlementBeneficiaryProjection
    ownerUserId: InternalUserId
  }>
): SettlementBeneficiaryPublicationReadinessCryptoIntegrity {
  try {
    const decryptedIban = decryptSettlementBeneficiaryIban({
      beneficiaryId: input.candidate._id,
      ownerUserId: input.ownerUserId,
      envelope: input.candidate.ibanEnvelope,
    })
    const normalized = normalizeSaudiIban(decryptedIban)
    if (!normalized.ok || decryptedIban !== normalized.value.iban) {
      return Object.freeze({ ok: false })
    }

    const fingerprint = fingerprintSettlementBeneficiaryIban({
      ownerUserId: input.ownerUserId,
      normalizedIban: normalized.value.iban,
    })
    if (fingerprint !== input.candidate.ibanFingerprint) {
      return Object.freeze({ ok: false })
    }

    if (normalized.value.iban.slice(-4) !== input.candidate.ibanLastFour) {
      return Object.freeze({ ok: false })
    }

    if (normalized.value.bankCode !== input.candidate.bankCode) {
      return Object.freeze({ ok: false })
    }

    const bank = lookupSaudiBankByCode(normalized.value.bankCode)
    if (!bank || bank.displayNameEn !== input.candidate.bankDisplayName) {
      return Object.freeze({ ok: false })
    }

    return Object.freeze({ ok: true })
  } catch {
    return Object.freeze({ ok: false })
  }
}

/**
 * Non-decrypting structural preflight only. This result is advisory and cannot
 * establish publication authority; callers that can increase visibility must
 * use evaluateSettlementBeneficiaryPublicationReadiness().
 */
export function evaluateSettlementBeneficiaryPublicationStructuralAdvisory(
  input: Readonly<{
    ownerUserId: InternalUserId
    evaluatedAt: Date
    candidate: SettlementBeneficiaryProjection
  }>
): SettlementBeneficiaryPublicationStructuralAdvisory {
  if (!validTrustedDate(input.evaluatedAt)) {
    return dependencyUnavailable()
  }
  const evaluatedAtMs = input.evaluatedAt.getTime()

  if (input.candidate.ownerUserId !== input.ownerUserId) {
    return dependencyUnavailable()
  }

  if (input.candidate.verifiedBy !== null) {
    return dependencyUnavailable()
  }

  if (
    !validTrustedDate(input.candidate.createdAt) ||
    !validTrustedDate(input.candidate.updatedAt) ||
    !validTrustedDate(input.candidate.ownerAttestedAt) ||
    !validTrustedDate(input.candidate.verifiedAt) ||
    input.candidate.createdAt.getTime() > evaluatedAtMs ||
    input.candidate.updatedAt.getTime() > evaluatedAtMs ||
    input.candidate.ownerAttestedAt.getTime() > evaluatedAtMs ||
    input.candidate.verifiedAt.getTime() > evaluatedAtMs
  ) {
    return dependencyUnavailable()
  }

  if (input.candidate.status !== "VERIFIED") {
    return notReady()
  }

  if (
    input.candidate.verificationMethod !==
    SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD
  ) {
    return notReady()
  }

  if (input.candidate.bankOwnershipVerified !== false) {
    return notReady()
  }

  if (input.candidate.changeRequestedAt !== null) {
    return notReady()
  }

  if (input.candidate.settlementHoldUntil !== null) {
    return notReady()
  }

  if (input.candidate.supersededById !== null) {
    return notReady()
  }

  return Object.freeze({ ready: true })
}

export async function evaluateSettlementBeneficiaryPublicationReadiness(
  context: RepositoryContext,
  input: Readonly<{
    ownerUserId: InternalUserId
    evaluatedAt: Date
  }>,
  dependencies: SettlementBeneficiaryPublicationReadinessDependencies
): Promise<SettlementBeneficiaryPublicationReadiness> {
  const ownerUserId = input.ownerUserId
  const evaluatedAt = input.evaluatedAt

  if (
    !(evaluatedAt instanceof Date) ||
    !Number.isFinite(evaluatedAt.getTime())
  ) {
    return dependencyUnavailable()
  }

  try {
    parseInternalUserId(ownerUserId)
  } catch {
    return dependencyUnavailable()
  }

  let repositoryResult
  try {
    repositoryResult = await dependencies.repository.findActiveByOwner(
      context,
      {
        ownerUserId,
      }
    )
  } catch {
    return dependencyUnavailable()
  }

  if (!repositoryResult.ok) {
    return dependencyUnavailable()
  }

  const rawCandidate = repositoryResult.value
  if (rawCandidate === null) {
    return notReady()
  }

  if (typeof rawCandidate !== "object" || Array.isArray(rawCandidate)) {
    return dependencyUnavailable()
  }

  let parsed: SettlementBeneficiaryProjection | null
  try {
    parsed = parseInitialVerifiedSettlementBeneficiaryDocument(rawCandidate)
  } catch {
    return dependencyUnavailable()
  }
  if (!parsed) {
    let strictNonReadyCandidate: SettlementBeneficiaryProjection | null
    try {
      strictNonReadyCandidate = parseStrictNonReadyCandidate(rawCandidate)
    } catch {
      return dependencyUnavailable()
    }
    if (!strictNonReadyCandidate) {
      return dependencyUnavailable()
    }

    const structuralIntegrity =
      evaluateSettlementBeneficiaryPublicationStructuralAdvisory({
        ownerUserId,
        evaluatedAt,
        candidate: strictNonReadyCandidate,
      })
    if (!structuralIntegrity.ready) {
      return dependencyUnavailable()
    }

    const cryptoIntegrity =
      verifySettlementBeneficiaryPublicationCryptoIntegrity({
        candidate: strictNonReadyCandidate,
        ownerUserId,
      })
    return cryptoIntegrity.ok ? notReady() : dependencyUnavailable()
  }

  const structuralAdvisory =
    evaluateSettlementBeneficiaryPublicationStructuralAdvisory({
      ownerUserId,
      evaluatedAt,
      candidate: parsed,
    })
  if (
    !structuralAdvisory.ready &&
    structuralAdvisory.reason === "DEPENDENCY_UNAVAILABLE"
  ) {
    return structuralAdvisory
  }

  const cryptoIntegrity = verifySettlementBeneficiaryPublicationCryptoIntegrity(
    {
      candidate: parsed,
      ownerUserId,
    }
  )
  if (!cryptoIntegrity.ok) {
    return dependencyUnavailable()
  }

  if (!structuralAdvisory.ready) {
    return structuralAdvisory
  }

  return Object.freeze({
    ready: true,
    authority: Object.freeze({
      beneficiaryId: parsed._id,
      beneficiaryVersion: parsed.version,
      evaluatorVersion:
        SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION,
      evaluatedAt: Object.freeze(new Date(evaluatedAt.getTime())),
    }),
  })
}
