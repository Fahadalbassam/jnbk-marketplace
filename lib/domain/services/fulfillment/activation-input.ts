import "server-only"
import { isDeepStrictEqual } from "node:util"
import { customOfferDefinitions } from "@/lib/domain/services/requirements/definitions"
import type { ServiceEngagementActivationInputV1 } from "@/lib/contracts/services/service-engagement-activation-v1"
import {
  parsePublicationCheckoutRecord,
  type PublicationCheckoutRecord,
} from "@/lib/db/repositories/managed-service-checkout.repository"
import { parseManagedCheckoutRecord } from "@/lib/db/repositories/managed-service-offer.repository"
import type { ManagedCheckoutRecord } from "@/lib/domain/services/offers/managed-offer"
import { buildRequirementsPaymentBinding } from "@/lib/domain/services/requirements/handoff"
import { requirementsCheckoutBindingSchema } from "@/lib/domain/services/requirements/persistence"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  buildServiceFulfillmentSnapshot,
  evaluateFulfillmentReadiness,
  parseServiceFulfillmentSnapshot,
} from "./fulfillment"

export function checkoutFulfillmentSnapshot(
  checkout: PublicationCheckoutRecord | ManagedCheckoutRecord
) {
  if ("sourceKind" in checkout) {
    const record = parsePublicationCheckoutRecord(checkout),
      s = record.snapshot,
      b = s.binding
    return s.schemaVersion === 3
      ? parseServiceFulfillmentSnapshot(s.fulfillment)
      : buildServiceFulfillmentSnapshot({
          mode: s.terms.fulfillmentMode,
          estimatedWorkDays: s.terms.delivery.estimatedWorkDays,
          commercialSource: {
            kind: "publication",
            serviceId: b.serviceId,
            publicationId: b.publicationId,
            publicationRevision: b.publicationRevision,
            publicationHash: b.publicationHash,
            packageId: s.terms.package.packageId,
            modeAuthority: "legacy_checkout_policy_v1",
          },
        })
  }
  const record = parseManagedCheckoutRecord(checkout)
  return buildServiceFulfillmentSnapshot({
    mode: record.snapshot.terms.fulfillmentMode,
    estimatedWorkDays: record.snapshot.terms.estimatedWorkDays,
    commercialSource: {
      kind: "custom_offer",
      serviceId: record.snapshot.binding.serviceId,
      offerId: record.offerId,
      offerRevision: record.revision,
      offerSnapshotHash: record.snapshotHash,
      modeAuthority: "frozen_offer_terms_v1",
    },
  })
}

/** Called only by a future trusted backend adapter with current server authority.
 * Validates frozen evidence, including P5F definitions/submission, without fetching
 * mutable commercial terms. Does not call a provider, database or payment API. */
export function buildServiceEngagementActivationInput(
  input: Readonly<{
    checkout: PublicationCheckoutRecord | ManagedCheckoutRecord
    now: Date
    authority: Readonly<{
      policyAvailable: boolean
      sourceCurrent: boolean
      providerAvailable: boolean
    }>
    requirements: Omit<
      Parameters<typeof buildRequirementsPaymentBinding>[0],
      "binding" | "checkoutEligible"
    >
  }>
): ServiceEngagementActivationInputV1 {
  const direct = "sourceKind" in input.checkout
  const c = direct
    ? parsePublicationCheckoutRecord(input.checkout)
    : parseManagedCheckoutRecord(input.checkout)
  if (
    !Number.isFinite(input.now.getTime()) ||
    c.state !== "draft" ||
    c.expiresAt <= input.now ||
    c.createdAt > input.now ||
    c.retention.purgeAfter <= input.now
  )
    throw new TypeError("Checkout is not actionable")
  const fulfillment = checkoutFulfillmentSnapshot(c)
  const readiness = evaluateFulfillmentReadiness({
    mode: fulfillment.mode,
    ...input.authority,
  })
  if (readiness !== "READY") throw new TypeError(readiness)
  const b = c.snapshot.binding
  const definitions = input.requirements.definitions
  if ("sourceKind" in c) {
    const frozen = c.snapshot.terms.requirements,
      ref = c.snapshot.provenance.releaseSet.briefSchema
    if (
      definitions.sourceKind !== "publication_brief_artifact_v1" ||
      !isDeepStrictEqual(definitions.sourceRef, {
        id: ref.id,
        version: ref.version,
        digest: `sha256:${ref.artifactSha256}`,
      }) ||
      definitions.definitions.length !== frozen.length ||
      definitions.definitions.some(
        (d, i) =>
          d.definitionKey !== frozen[i].key ||
          d.sourceKey !== frozen[i].key ||
          d.required !== frozen[i].required ||
          d.displayOrder !== i ||
          !isDeepStrictEqual(d.labels, frozen[i].labels)
      )
    )
      throw new TypeError("Requirements do not match frozen checkout")
  } else if (
    !isDeepStrictEqual(
      definitions,
      customOfferDefinitions({
        offerId: c.offerId,
        revision: c.revision,
        hash: c.snapshotHash,
        requirements: c.snapshot.terms.requirements,
      })
    )
  ) {
    throw new TypeError("Requirements do not match frozen offer")
  }
  const binding = requirementsCheckoutBindingSchema.parse({
    checkoutSessionId: c.sessionId,
    checkoutSchemaVersion: direct ? 2 : 1,
    checkoutSourceKind: direct ? "publication" : "custom_offer",
    checkoutSnapshotHash: c.snapshotHash,
    clientUserId: c.clientUserId,
    providerUserId: c.providerUserId,
    serviceId: b.serviceId,
    publicationId: b.publicationId,
    publicationRevision: b.publicationRevision,
    publicationSnapshotHash: b.publicationHash,
    offerId: "offerId" in c ? c.offerId : null,
    offerRevision: "revision" in c ? c.revision : null,
    conversationId: "conversationId" in c ? c.conversationId : null,
  })
  const requirements = buildRequirementsPaymentBinding({
    ...input.requirements,
    binding,
    checkoutEligible: true,
  })
  return cloneAndDeepFreeze({
    contractVersion: "service-engagement-activation-input-v1",
    checkout: {
      sessionId: c.sessionId,
      documentSchemaVersion: direct ? 2 : 1,
      snapshotSchemaVersion: c.snapshot.schemaVersion,
      snapshotHash: c.snapshotHash,
    },
    clientUserId: c.clientUserId,
    providerUserId: c.providerUserId,
    providerProfileId: b.providerProfileId,
    serviceId: b.serviceId,
    commercialSource: fulfillment.commercialSource,
    fulfillmentMode: fulfillment.mode,
    fulfillment,
    requirements,
    estimatedWorkDays: fulfillment.estimatedWorkDays,
    estimateMeaning: fulfillment.estimateMeaning,
    requiredFutureChecks: [
      "backend_confirmed_capture",
      "current_account_and_risk",
      "current_payment_policy",
      "transactional_activation_idempotency",
    ],
  })
}
