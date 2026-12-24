import { randomUUID } from "node:crypto"
import type { Db } from "mongodb"
import type { ManagedOfferPolicy } from "@/lib/domain/services/offers/policy"
import type { OfferTermsInputV1 } from "@/lib/contracts/services/managed-offer-v1"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"

/** Deliberately synthetic TEST bounds; not a registration or owner approval. */
export function syntheticManagedOfferPolicy(
  now: Date,
  categoryKeys: readonly string[] = ["web-development"]
): ManagedOfferPolicy {
  return cloneAndDeepFreeze({
    version: "synthetic-test-managed-offer-v1",
    approval: "synthetic_test_only",
    environment: "test",
    validFrom: new Date(now.getTime() - 60_000).toISOString(),
    validUntil: new Date(now.getTime() + 86400000).toISOString(),
    pricing: {
      version: "synthetic-test-managed-pricing-v1",
      iso4217MetadataVersion: "synthetic-test-sar-exponent-2",
      approvalStatus: "approved",
      compatibleEnvironments: ["test"],
      roundingRule: "reject-inexact",
      currencies: [
        {
          currencyCode: "SAR",
          minorUnitExponent: 2,
          minimumMinor: BigInt(1),
          maximumMinor: BigInt(100000000),
          allowZero: false,
          allowNegative: false,
        },
      ],
      scopedBounds: [
        {
          currencyCode: "SAR",
          scope: { command: "managed-service-offer" },
          minimumMinor: BigInt(1),
          maximumMinor: BigInt(100000000),
          allowZero: false,
          allowNegative: false,
        },
      ],
    },
    allowedFulfillmentModes: ["DIGITAL"],
    allowedCategoryKeys: categoryKeys,
    minimumOfferLifetimeMs: 250,
    maximumOfferLifetimeMs: 30 * 86400000,
    checkoutLifetimeMs: 86400000,
    retention: {
      version: "synthetic-test-managed-retention-v1",
      offerMs: 90 * 86400000,
      checkoutMs: 90 * 86400000,
      auditMs: 90 * 86400000,
      idempotencyMs: 90 * 86400000,
    },
  })
}
export function syntheticOfferTerms(
  now: Date,
  changes: Partial<OfferTermsInputV1> = {}
): OfferTermsInputV1 {
  return {
    title: "Website design and implementation",
    scope: "Design and build the agreed website pages.",
    deliverables: ["Responsive website", "Source files"],
    exclusions: ["Hosting costs"],
    includedRevisions: 2,
    estimatedWorkDays: 7,
    estimateMeaning: "ESTIMATED_WORK_DURATION_NOT_START_DATE",
    fulfillmentMode: "DIGITAL",
    extras: [],
    requirements: ["Please provide the approved brand guidelines."],
    price: { amount: "1250.50", currency: "SAR" },
    expiresAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
    ...changes,
  }
}
/** Real existing field protection and strict document factory, using synthetic IBAN data only. */
export async function seedSyntheticManagedBeneficiary(
  db: Db,
  providerId: string
) {
  const [
    { createInitialVerifiedSettlementBeneficiaryDocument },
    { encryptSettlementBeneficiaryIban, fingerprintSettlementBeneficiaryIban },
    { generateSyntheticSaudiIban },
    { parseInternalUserId },
  ] = await Promise.all([
    import("@/lib/db/repositories/settlement-beneficiary-document"),
    import("@/lib/account/settlement-beneficiary/field-protection"),
    import("@/lib/finance/iban"),
    import("@/lib/db/object-id"),
  ])
  const ownerUserId = parseInternalUserId(providerId),
    beneficiaryId = randomUUID(),
    iban = generateSyntheticSaudiIban("p5d-disposable-proof", "80")
  const document = createInitialVerifiedSettlementBeneficiaryDocument({
    beneficiaryId,
    ownerUserId,
    ibanEnvelope: encryptSettlementBeneficiaryIban({
      beneficiaryId,
      ownerUserId,
      normalizedIban: iban,
    }),
    ibanFingerprint: fingerprintSettlementBeneficiaryIban({
      ownerUserId,
      normalizedIban: iban,
    }),
    ibanLastFour: iban.slice(-4),
    bankCode: "80",
    bankDisplayName: "Al Rajhi Bank",
    beneficiaryName: "Synthetic Provider B",
    commandTime: new Date(Date.now() - 1000),
  })
  await db
    .collection("seller_settlement_beneficiaries")
    .insertOne(document as never)
  return beneficiaryId
}
