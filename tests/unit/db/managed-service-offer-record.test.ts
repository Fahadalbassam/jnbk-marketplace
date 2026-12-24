// @vitest-environment node
import { randomUUID } from "node:crypto"
import { describe, expect, it } from "vitest"
import { parseManagedOfferRecord } from "@/lib/db/repositories/managed-service-offer.repository"
import {
  prepareOfferTerms,
  freezeManagedOffer,
  type ManagedOfferRecord,
} from "@/lib/domain/services/offers/managed-offer"
import { managedCommercialRetention } from "@/lib/domain/services/offers/policy"
import {
  syntheticManagedOfferPolicy,
  syntheticOfferTerms,
} from "@/tests/helpers/managed-offer-fixtures"
const now = new Date("2026-09-11T18:00:00.000Z"),
  policy = syntheticManagedOfferPolicy(now)
function draft(): ManagedOfferRecord {
  const terms = prepareOfferTerms(syntheticOfferTerms(now), policy, "test", now)
  if (!terms.ok) throw new Error("Invalid fixture")
  return {
    offerId: randomUUID(),
    seriesId: randomUUID(),
    revision: 1,
    predecessorId: null,
    binding: {
      conversationId: randomUUID(),
      providerUserId: randomUUID(),
      clientUserId: randomUUID(),
      providerProfileId: randomUUID(),
      serviceId: randomUUID(),
      publicationId: randomUUID(),
      publicationRevision: 1,
      publicationHash: `sha256:${"b".repeat(64)}`,
      sourceTitle: "Service",
      providerDisplayName: "Provider",
    },
    state: "draft",
    terms: terms.terms,
    snapshot: null,
    snapshotHash: null,
    checkoutSessionId: null,
    createdAt: new Date(now),
    updatedAt: new Date(now),
    sentAt: null,
    acceptedAt: null,
    version: 1,
    retention: managedCommercialRetention(policy, "managed_service_offer", now),
  }
}
describe("managed commercial persistence integrity", () => {
  it("retains detached Mongo dates and deeply frozen commercial JSON", () => {
    const raw = draft(),
      parsed = parseManagedOfferRecord(raw)
    expect(parsed.createdAt).toEqual(now)
    raw.createdAt.setTime(0)
    expect(parsed.createdAt).toEqual(now)
    expect(Object.isFrozen(parsed)).toBe(true)
    expect(Object.isFrozen(parsed.terms.deliverables)).toBe(true)
    expect(() => parsed.terms.deliverables.push("changed")).toThrow()
  })
  it("rejects mutated sent snapshot and detached offer terms", () => {
    const raw = draft(),
      frozen = freezeManagedOffer(raw, policy, 1, now)
    const sent = { ...raw, ...frozen, state: "sent", sentAt: now, version: 2 }
    expect(parseManagedOfferRecord(sent).snapshotHash).toBe(frozen.snapshotHash)
    expect(() =>
      parseManagedOfferRecord({
        ...sent,
        terms: { ...sent.terms, title: "Changed" },
      })
    ).toThrow()
    expect(() =>
      parseManagedOfferRecord({
        ...sent,
        snapshotHash: `sha256:${"c".repeat(64)}`,
      })
    ).toThrow()
    expect(() =>
      parseManagedOfferRecord({
        ...sent,
        state: "accepted",
        acceptedAt: now,
        checkoutSessionId: null,
      })
    ).toThrow()
  })
  it("rejects same-party binding and unrelated retention class", () => {
    const raw = draft()
    expect(() =>
      parseManagedOfferRecord({
        ...raw,
        binding: { ...raw.binding, clientUserId: raw.binding.providerUserId },
      })
    ).toThrow()
    expect(() =>
      parseManagedOfferRecord({
        ...raw,
        retention: {
          ...raw.retention,
          retentionClass: "managed_service_checkout",
        },
      })
    ).toThrow()
  })
})
