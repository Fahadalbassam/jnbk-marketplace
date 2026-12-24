// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  canonicalOfferMoneySchema,
  createOfferRequestSchema,
  managedOfferMessageReferenceSchema,
  offerActionRequestSchema,
} from "@/lib/contracts/services/managed-offer-v1"
import { messageCreateRequestSchema } from "@/lib/contracts/conversations/conversation-v1"
import {
  effectiveOfferState,
  prepareOfferTerms,
} from "@/lib/domain/services/offers/managed-offer"
import {
  isManagedOfferPolicyUsable,
  resolveProductionManagedOfferPolicy,
} from "@/lib/domain/services/offers/policy"
import {
  syntheticManagedOfferPolicy,
  syntheticOfferTerms,
} from "@/tests/helpers/managed-offer-fixtures"
const now = new Date("2026-09-11T18:00:00.000Z"),
  policy = syntheticManagedOfferPolicy(now)
describe("managed service offer contract and policy", () => {
  it("does not activate synthetic policy through environment or production registration", () => {
    expect(resolveProductionManagedOfferPolicy(null)).toBeNull()
    expect(resolveProductionManagedOfferPolicy(policy.version)).toBeNull()
    expect(isManagedOfferPolicyUsable(null, "production", now)).toBe(false)
    expect(isManagedOfferPolicyUsable(policy, "test", now)).toBe(false)
    expect(isManagedOfferPolicyUsable(policy, "production", now, true)).toBe(
      false
    )
    expect(isManagedOfferPolicyUsable(policy, "test", now, true)).toBe(true)
    expect(
      isManagedOfferPolicyUsable(
        policy,
        "test",
        new Date(policy.validUntil),
        true
      )
    ).toBe(false)
  })
  it("rejects unknown fulfillment and incomplete commercial retention", () => {
    expect(
      isManagedOfferPolicyUsable(
        { ...policy, allowedFulfillmentModes: ["UNKNOWN" as never] },
        "test",
        now,
        true
      )
    ).toBe(false)
    expect(
      isManagedOfferPolicyUsable(
        { ...policy, retention: { ...policy.retention, idempotencyMs: 1 } },
        "test",
        now,
        true
      )
    ).toBe(false)
  })
  it("rejects retry retention longer than either recoverable evidence horizon", () => {
    for (const field of ["offerMs", "checkoutMs"] as const)
      expect(
        isManagedOfferPolicyUsable(
          {
            ...policy,
            retention: {
              ...policy.retention,
              [field]: policy.retention.idempotencyMs - 1,
            },
          },
          "test",
          now,
          true
        )
      ).toBe(false)
  })
  it("uses exact minor units and enforces int64 on stored snapshots", () => {
    const result = prepareOfferTerms(
      syntheticOfferTerms(now),
      policy,
      "test",
      now
    )
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.terms.subtotal.amountMinor).toBe("125050")
    expect(
      canonicalOfferMoneySchema.safeParse({
        currencyCode: "SAR",
        minorUnitExponent: 2,
        pricingPolicyVersion: "v1",
        amountMinor: "9223372036854775808",
      }).success
    ).toBe(false)
  })
  it.each(["1.001", "1e3", "-1", "0", "01.00"])(
    "rejects invalid money %s",
    (amount) => {
      expect(
        prepareOfferTerms(
          syntheticOfferTerms(now, { price: { amount, currency: "SAR" } }),
          policy,
          "test",
          now
        ).ok
      ).toBe(false)
    }
  )
  it("rejects forged commercial authority and hashes in create input", () => {
    for (const field of [
      "providerUserId",
      "clientUserId",
      "publicationId",
      "snapshotHash",
      "payableTotal",
    ])
      expect(
        createOfferRequestSchema.safeParse({
          terms: syntheticOfferTerms(now),
          [field]: "forged",
        }).success
      ).toBe(false)
    expect(
      offerActionRequestSchema.safeParse({
        expectedVersion: 1,
        snapshotHash: null,
        price: { amount: "1.00", currency: "SAR" },
      }).success
    ).toBe(false)
  })
  it("preserves modes while denying unavailable execution prerequisites", () => {
    for (const fulfillmentMode of [
      "REMOTE_SESSION",
      "ONSITE",
      "PHYSICAL_SHIPMENT",
      "HYBRID",
    ] as const)
      expect(
        prepareOfferTerms(
          syntheticOfferTerms(now, { fulfillmentMode }),
          { ...policy, allowedFulfillmentModes: [fulfillmentMode] },
          "test",
          now
        )
      ).toEqual({ ok: false, code: "FULFILLMENT_UNAVAILABLE" })
  })
  it("enforces expiry at the boundary and B1 private text controls", () => {
    const terms = syntheticOfferTerms(now, { expiresAt: now.toISOString() })
    expect(prepareOfferTerms(terms, policy, "test", now).ok).toBe(false)
    expect(
      effectiveOfferState(
        {
          state: "sent",
          terms: {
            ...terms,
            subtotal: {
              currencyCode: "SAR",
              amountMinor: "100",
              minorUnitExponent: 2,
              pricingPolicyVersion: "test",
            },
          },
        },
        now
      )
    ).toBe("expired")
    expect(
      prepareOfferTerms(
        syntheticOfferTerms(now, {
          scope: "Pay me directly outside JNBK by bank transfer.",
        }),
        policy,
        "test",
        now
      ).ok
    ).toBe(false)
  })
  it("ordinary message send cannot forge a structured offer activity", () => {
    const reference = {
      type: "managed_service_offer",
      offerId: "11111111-1111-4111-8111-111111111111",
      revision: 1,
      snapshotHash: `sha256:${"a".repeat(64)}`,
      action: "sent",
    }
    expect(
      managedOfferMessageReferenceSchema.safeParse(reference).success
    ).toBe(true)
    expect(
      messageCreateRequestSchema.safeParse({
        conversationId: reference.offerId,
        clientEventId: "test-client-event-123",
        expectedConversationVersion: 1,
        body: "New offer",
        structuredReference: reference,
      }).success
    ).toBe(false)
  })
})
