import {
  offerTermsInputSchema,
  frozenOfferTermsSchema,
  type OfferTermsInputV1,
  type FrozenOfferTermsV1,
  type ManagedOfferState,
} from "@/lib/contracts/services/managed-offer-v1"
import { validateAndNormalizeMessageBody } from "@/lib/domain/conversations/message-body"
import {
  parseServiceMoney,
  canonicalizeStoredServiceMoney,
} from "@/lib/domain/services/gigs/money"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { JNBK_JSON_CANONICALIZATION_VERSION } from "@/lib/domain/services/gigs/canonical-json"
import type { ManagedOfferPolicy, ManagedCommercialRetention } from "./policy"

export type ManagedOfferBinding = Readonly<{
  conversationId: string
  clientUserId: string
  providerUserId: string
  providerProfileId: string
  serviceId: string
  publicationId: string
  publicationRevision: number
  publicationHash: string
  sourceTitle: string
  providerDisplayName: string
}>
export type ManagedOfferSnapshot = Readonly<{
  schemaVersion: 1
  canonicalizationVersion: typeof JNBK_JSON_CANONICALIZATION_VERSION
  offerId: string
  seriesId: string
  revision: number
  binding: ManagedOfferBinding
  terms: FrozenOfferTermsV1
  policyVersion: string
  retentionPolicyVersion: string
  sourceSchemaVersion: number
  frozenAt: string
}>
export type ManagedOfferRecord = Readonly<{
  offerId: string
  seriesId: string
  revision: number
  predecessorId: string | null
  binding: ManagedOfferBinding
  state: Exclude<ManagedOfferState, "expired">
  terms: FrozenOfferTermsV1
  snapshot: ManagedOfferSnapshot | null
  snapshotHash: string | null
  checkoutSessionId: string | null
  createdAt: Date
  updatedAt: Date
  sentAt: Date | null
  acceptedAt: Date | null
  version: number
  retention: ManagedCommercialRetention
}>
export type ManagedCheckoutRecord = Readonly<{
  sessionId: string
  offerId: string
  seriesId: string
  revision: number
  conversationId: string
  clientUserId: string
  providerUserId: string
  snapshot: ManagedOfferSnapshot
  snapshotHash: string
  state: "draft" | "cancelled"
  createdAt: Date
  expiresAt: Date
  cancelledAt: Date | null
  version: number
  retention: ManagedCommercialRetention
}>
export function effectiveOfferState(
  offer: Pick<ManagedOfferRecord, "state" | "terms">,
  now: Date
): ManagedOfferState {
  return offer.state === "sent" &&
    Date.parse(offer.terms.expiresAt) <= now.getTime()
    ? "expired"
    : offer.state
}
export function effectiveCheckoutState(
  checkout: Pick<ManagedCheckoutRecord, "state" | "expiresAt">,
  now: Date
): "draft" | "cancelled" | "expired" {
  return checkout.state === "draft" &&
    checkout.expiresAt.getTime() <= now.getTime()
    ? "expired"
    : checkout.state
}
export function prepareOfferTerms(
  raw: OfferTermsInputV1,
  policy: ManagedOfferPolicy,
  environment: "production" | "development" | "test",
  now: Date
):
  | { ok: true; terms: FrozenOfferTermsV1 }
  | {
      ok: false
      code:
        | "VALIDATION_FAILED"
        | "CONTACT_POLICY_BLOCKED"
        | "POLICY_UNAVAILABLE"
        | "FULFILLMENT_UNAVAILABLE"
    } {
  const parsed = offerTermsInputSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, code: "VALIDATION_FAILED" }
  const input = parsed.data
  if (!policy.allowedFulfillmentModes.includes(input.fulfillmentMode))
    return { ok: false, code: "FULFILLMENT_UNAVAILABLE" }
  // Physical/session/onsite execution prerequisites are not available yet.
  if (input.fulfillmentMode !== "DIGITAL")
    return { ok: false, code: "FULFILLMENT_UNAVAILABLE" }
  const lifetime = Date.parse(input.expiresAt) - now.getTime()
  if (
    lifetime < policy.minimumOfferLifetimeMs ||
    lifetime > policy.maximumOfferLifetimeMs
  )
    return { ok: false, code: "VALIDATION_FAILED" }
  const textFields = [
    input.title,
    input.scope,
    ...input.deliverables,
    ...input.exclusions,
    ...input.requirements,
  ]
  const normalized: string[] = []
  for (const text of textFields) {
    const checked = validateAndNormalizeMessageBody(text, environment)
    if (!checked.ok)
      return {
        ok: false,
        code:
          checked.code === "CONTACT_POLICY_BLOCKED"
            ? "CONTACT_POLICY_BLOCKED"
            : "VALIDATION_FAILED",
      }
    normalized.push(checked.normalizedBody)
  }
  const normalizedInput = {
    ...input,
    expiresAt: new Date(input.expiresAt).toISOString(),
    title: normalized.shift()!,
    scope: normalized.shift()!,
    deliverables: normalized.splice(0, input.deliverables.length),
    exclusions: normalized.splice(0, input.exclusions.length),
    requirements: normalized,
  }
  if (!offerTermsInputSchema.safeParse(normalizedInput).success)
    return { ok: false, code: "VALIDATION_FAILED" }
  const money = parseServiceMoney(input.price, policy.pricing, {
    environment,
    requirement: "positive",
    expectedPolicyVersion: policy.pricing.version,
    scope: { command: "managed-service-offer" },
  })
  if (!money.ok)
    return {
      ok: false,
      code:
        money.code === "PRICING_POLICY_UNAVAILABLE"
          ? "POLICY_UNAVAILABLE"
          : "VALIDATION_FAILED",
    }
  const { price, ...terms } = normalizedInput
  void price
  const frozen = frozenOfferTermsSchema.safeParse({
    ...terms,
    subtotal: canonicalizeStoredServiceMoney(money.value),
  })
  return frozen.success
    ? { ok: true, terms: cloneAndDeepFreeze(frozen.data) }
    : { ok: false, code: "VALIDATION_FAILED" }
}
export function freezeManagedOffer(
  offer: ManagedOfferRecord,
  policy: ManagedOfferPolicy,
  sourceSchemaVersion: number,
  now: Date
) {
  const snapshot = cloneAndDeepFreeze<ManagedOfferSnapshot>({
    schemaVersion: 1,
    canonicalizationVersion: JNBK_JSON_CANONICALIZATION_VERSION,
    offerId: offer.offerId,
    seriesId: offer.seriesId,
    revision: offer.revision,
    binding: offer.binding,
    terms: offer.terms,
    policyVersion: policy.version,
    retentionPolicyVersion: policy.retention.version,
    sourceSchemaVersion,
    frozenAt: now.toISOString(),
  })
  return { snapshot, snapshotHash: hashCanonicalJson(snapshot) }
}
