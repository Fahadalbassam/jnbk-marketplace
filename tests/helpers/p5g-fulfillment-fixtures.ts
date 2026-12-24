import legacy from "./p5g-legacy-contracts.json"
import {
  checkoutPublication,
  checkoutSelection,
  syntheticCheckoutPolicy,
} from "./general-checkout-fixtures"
import type { ServiceFulfillmentMode } from "@/lib/contracts/services/service-fulfillment-v1"
import {
  modelPublicationTerms,
  publicationFulfillmentSnapshot,
  publicationCheckoutSnapshotSchema,
  publicationCheckoutSnapshotV3Schema,
} from "@/lib/domain/services/checkout/publication-selection"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import { parsePublicationCheckoutRecord } from "@/lib/db/repositories/managed-service-checkout.repository"
import { parseManagedCheckoutRecord } from "@/lib/db/repositories/managed-service-offer.repository"
import { checkoutRetention } from "@/lib/domain/services/checkout/policy"

export { legacy }
export const P5G_NOW = new Date("2026-09-13T00:00:00.000Z")
export function fulfillmentCheckout(
  mode: ServiceFulfillmentMode = "DIGITAL",
  historical = false,
  options: { serviceId?: string; publicationId?: string } = {}
) {
  const sourceRecord = checkoutPublication({
      ...options,
      fulfillmentMode: mode,
    }),
    publication = sourceRecord.snapshot
  const selection = checkoutSelection(publication),
    policy = syntheticCheckoutPolicy(publication, P5G_NOW)
  const terms = modelPublicationTerms(publication, selection, policy, "test")
  const snapshot = historical
    ? publicationCheckoutSnapshotSchema.parse(legacy.checkout)
    : publicationCheckoutSnapshotV3Schema.parse({
        ...legacy.checkout,
        schemaVersion: 3,
        terms,
        binding: {
          ...legacy.checkout.binding,
          serviceId: publication.snapshot.serviceId,
          publicationId: publication.snapshot.publicationId,
          publicationHash: publication.publicationSnapshotHash,
          sourceToken: selection.sourceToken,
        },
        fulfillment: publicationFulfillmentSnapshot(publication, terms),
      })
  const record = parsePublicationCheckoutRecord({
    sessionId: "99999999-9999-4999-8999-999999999999",
    sourceKind: "publication",
    clientUserId: snapshot.binding.clientUserId,
    providerUserId: snapshot.binding.providerUserId,
    intentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    selectionDigest: digestCanonicalRequest({
      ...selection,
      sourceToken: snapshot.binding.sourceToken,
    }),
    snapshot,
    snapshotHash: hashCanonicalJson(snapshot),
    state: "draft",
    version: 1,
    createdAt: P5G_NOW,
    expiresAt: new Date(P5G_NOW.getTime() + policy.checkoutLifetimeMs),
    cancelledAt: null,
    retention: checkoutRetention(policy, "managed_service_checkout", P5G_NOW),
    evidenceHorizons: {
      retryUntil: new Date(P5G_NOW.getTime() + policy.retention.idempotencyMs),
      auditUntil: new Date(P5G_NOW.getTime() + policy.retention.auditMs),
    },
  })
  return { record, publication, selection, policy, sourceRecord }
}
export function legacyOfferCheckout(mode: ServiceFulfillmentMode = "DIGITAL") {
  const snapshot = {
    ...legacy.offer,
    terms: { ...legacy.offer.terms, fulfillmentMode: mode },
  }
  return parseManagedCheckoutRecord({
    sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    offerId: snapshot.offerId,
    seriesId: snapshot.seriesId,
    revision: snapshot.revision,
    conversationId: snapshot.binding.conversationId,
    clientUserId: snapshot.binding.clientUserId,
    providerUserId: snapshot.binding.providerUserId,
    snapshot,
    snapshotHash: hashCanonicalJson(snapshot),
    state: "draft",
    createdAt: P5G_NOW,
    expiresAt: new Date(P5G_NOW.getTime() + 86400000),
    cancelledAt: null,
    version: 1,
    retention: {
      retentionClass: "managed_service_checkout",
      retentionPolicyVersion: snapshot.retentionPolicyVersion,
      legalHold: false,
      purgeAfter: new Date(P5G_NOW.getTime() + 90 * 86400000),
    },
  })
}
