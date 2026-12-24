import "server-only"
import { randomUUID } from "node:crypto"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import type { Db, Document } from "mongodb"
import { z } from "zod"
import {
  MANAGED_SERVICE_COMMERCE_DOMAIN as DOMAIN,
  offerIdSchema,
  offerHashSchema,
} from "@/lib/contracts/services/managed-offer-v1"
import {
  checkoutCommandResultSchema,
  type CheckoutCommandResultV1,
} from "@/lib/contracts/services/managed-checkout-v2"
import { persistedPublicationCheckoutSnapshotSchema } from "@/lib/domain/services/checkout/publication-selection"
import { parseServiceFulfillmentSnapshot } from "@/lib/domain/services/fulfillment/fulfillment"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import type { ManagedCommercialRetention } from "@/lib/domain/services/offers/policy"
import {
  ManagedOfferPersistenceError,
  type ManagedOfferCommandIdentity,
} from "./managed-service-offer.repository"
import {
  assertTransactionalRepositoryContext,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "./repository.types"

const retentionSchema = z
  .object({
    retentionClass: z.enum([
      "managed_service_checkout",
      "managed_service_audit",
      "managed_service_idempotency",
    ]),
    retentionPolicyVersion: z.string().min(1).max(128),
    legalHold: z.boolean(),
    purgeAfter: z.date(),
  })
  .strict()
const recordSchema = z
  .object({
    sessionId: offerIdSchema,
    sourceKind: z.literal("publication"),
    clientUserId: offerIdSchema,
    providerUserId: offerIdSchema,
    intentId: offerIdSchema,
    selectionDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    snapshot: persistedPublicationCheckoutSnapshotSchema,
    snapshotHash: offerHashSchema,
    state: z.enum(["draft", "cancelled"]),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    createdAt: z.date(),
    expiresAt: z.date(),
    cancelledAt: z.date().nullable(),
    retention: retentionSchema,
    evidenceHorizons: z
      .object({ retryUntil: z.date(), auditUntil: z.date() })
      .strict(),
  })
  .strict()
export type PublicationCheckoutRecord = z.infer<typeof recordSchema>
function integrity(value: unknown): asserts value {
  if (!value) throw new ManagedOfferPersistenceError("DATA_INTEGRITY_FAILURE")
}
export function isCheckoutRetained(
  retention: ManagedCommercialRetention,
  now: Date
) {
  return retention.legalHold || retention.purgeAfter > now
}
export function parsePublicationCheckoutRecord(
  raw: unknown
): PublicationCheckoutRecord {
  const p = recordSchema.safeParse(raw)
  integrity(p.success)
  const r = p.data
  integrity(
    r.retention.retentionClass === "managed_service_checkout" &&
      r.expiresAt > r.createdAt &&
      r.retention.purgeAfter >= r.expiresAt
  )
  integrity(
    r.clientUserId !== r.providerUserId &&
      r.snapshot.binding.clientUserId === r.clientUserId &&
      r.snapshot.binding.providerUserId === r.providerUserId
  )
  integrity(
    r.snapshot.provenance.retentionPolicyVersion ===
      r.retention.retentionPolicyVersion &&
      r.snapshot.frozenAt === r.createdAt.toISOString()
  )
  integrity(
    r.evidenceHorizons.retryUntil >= r.expiresAt &&
      r.evidenceHorizons.retryUntil <= r.retention.purgeAfter &&
      r.evidenceHorizons.auditUntil >= r.retention.purgeAfter
  )
  integrity(hashCanonicalJson(r.snapshot) === r.snapshotHash)
  if (r.snapshot.schemaVersion === 3) {
    const f = parseServiceFulfillmentSnapshot(r.snapshot.fulfillment),
      b = r.snapshot.binding
    integrity(
      f.mode === r.snapshot.terms.fulfillmentMode &&
        f.estimatedWorkDays === r.snapshot.terms.delivery.estimatedWorkDays
    )
    integrity(
      f.commercialSource.kind === "publication" &&
        f.commercialSource.serviceId === b.serviceId &&
        f.commercialSource.publicationId === b.publicationId &&
        f.commercialSource.publicationRevision === b.publicationRevision &&
        f.commercialSource.publicationHash === b.publicationHash &&
        f.commercialSource.packageId === r.snapshot.terms.package.packageId
    )
  }
  integrity(
    r.snapshot.binding.sourceToken ===
      hashCanonicalJson({
        serviceId: r.snapshot.binding.serviceId,
        publicationId: r.snapshot.binding.publicationId,
        revision: r.snapshot.binding.publicationRevision,
        publicationHash: r.snapshot.binding.publicationHash,
      })
  )
  integrity((r.state === "cancelled") === (r.cancelledAt !== null))
  integrity(r.state === "draft" ? r.version === 1 : r.version === 2)
  integrity(
    r.cancelledAt === null ||
      (r.cancelledAt >= r.createdAt && r.cancelledAt < r.expiresAt)
  )
  const terms = r.snapshot.terms
  integrity(
    r.selectionDigest ===
      digestCanonicalRequest({
        serviceId: r.snapshot.binding.serviceId,
        sourceToken: r.snapshot.binding.sourceToken,
        packageId: terms.package.packageId,
        extraKeys: terms.extras.map((e) => e.extraKey).sort(),
      })
  )
  integrity(
    new Set(terms.extras.map((e) => e.extraKey)).size === terms.extras.length
  )
  integrity(BigInt(terms.package.price.amountMinor) > BigInt(0))
  integrity(
    [
      terms.package.price,
      ...terms.extras.map((e) => e.priceEffect),
      terms.subtotal,
    ].every(
      (m) =>
        m.pricingPolicyVersion ===
        r.snapshot.provenance.sourcePricingPolicyVersion
    )
  )
  integrity(
    BigInt(terms.subtotal.amountMinor) ===
      BigInt(terms.package.price.amountMinor) +
        terms.extras.reduce(
          (n, e) => n + BigInt(e.priceEffect.amountMinor),
          BigInt(0)
        )
  )
  integrity(
    terms.delivery.estimatedWorkDays ===
      terms.package.deliveryDays +
        terms.extras.reduce((n, e) => n + e.additionalDeliveryDays, 0)
  )
  return r
}
function unstore(raw: Document) {
  const {
    _id,
    commerceDomain,
    schemaVersion,
    requirementsMutationFence,
    ...r
  } = raw
  integrity(
    requirementsMutationFence === undefined ||
      (Number.isSafeInteger(requirementsMutationFence) &&
        requirementsMutationFence >= 0)
  )
  integrity(
    commerceDomain === DOMAIN && schemaVersion === 2 && _id === r.sessionId
  )
  return parsePublicationCheckoutRecord(r)
}
const commandSchema = z
  .object({
    _id: offerIdSchema,
    commerceDomain: z.literal(DOMAIN),
    schemaVersion: z.literal(2),
    recordType: z.literal("managed_checkout_command_v2"),
    actorUserId: offerIdSchema,
    operation: z.enum([
      "managed.service.checkout.create",
      "managed.service.checkout.cancel",
    ]),
    keyFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
    requestDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    state: z.literal("COMPLETED"),
    safeResponseRef: checkoutCommandResultSchema,
    createdAt: z.date(),
    retention: retentionSchema,
  })
  .strict()

/** Versioned direct source adapter in the canonical shared collections. */
export class ManagedServiceCheckoutRepository {
  constructor(private readonly deps: { db: Db }) {}
  async sourceKind(
    ctx: RepositoryContext,
    id: string
  ): Promise<"publication" | "custom_offer" | null> {
    const row = await this.deps.db.collection("checkout_sessions").findOne(
      {
        _id: id as never,
        commerceDomain: DOMAIN,
        clientUserId: ctx.actorUserId,
      },
      {
        session: ctx.session,
        projection: { schemaVersion: 1, sourceKind: 1 },
      }
    )
    if (!row) return null
    if (row.schemaVersion === 1 && row.sourceKind === undefined)
      return "custom_offer"
    if (row.schemaVersion === 2 && row.sourceKind === "publication")
      return "publication"
    throw new ManagedOfferPersistenceError("DATA_INTEGRITY_FAILURE")
  }
  async find(
    ctx: RepositoryContext,
    id: string,
    now: Date
  ): Promise<PublicationCheckoutRecord | null> {
    const raw = await this.deps.db.collection("checkout_sessions").findOne(
      {
        _id: id as never,
        commerceDomain: DOMAIN,
        schemaVersion: 2,
        sourceKind: "publication",
        clientUserId: ctx.actorUserId,
      },
      { session: ctx.session }
    )
    if (!raw) return null
    const r = unstore(raw)
    return isCheckoutRetained(r.retention, now) ? r : null
  }
  async findIntent(ctx: RepositoryContext, intentId: string, now: Date) {
    const raw = await this.deps.db.collection("checkout_sessions").findOne(
      {
        commerceDomain: DOMAIN,
        sourceKind: "publication",
        clientUserId: ctx.actorUserId,
        intentId,
      },
      { session: ctx.session }
    )
    if (!raw) return null
    const r = unstore(raw)
    // Expired evidence cannot make the same durable intent a fresh purchase.
    if (!isCheckoutRetained(r.retention, now))
      throw new ManagedOfferPersistenceError("VERSION_CONFLICT")
    return r
  }
  async insert(
    ctx: TransactionalRepositoryContext,
    record: PublicationCheckoutRecord
  ) {
    assertTransactionalRepositoryContext(ctx)
    integrity(
      record.clientUserId === ctx.actorUserId &&
        record.state === "draft" &&
        record.version === 1
    )
    const r = parsePublicationCheckoutRecord(record)
    await this.deps.db.collection("checkout_sessions").insertOne(
      {
        _id: r.sessionId as never,
        commerceDomain: DOMAIN,
        schemaVersion: 2,
        ...r,
      },
      { session: ctx.session }
    )
  }
  async cancel(
    ctx: TransactionalRepositoryContext,
    record: PublicationCheckoutRecord,
    now: Date
  ) {
    assertTransactionalRepositoryContext(ctx)
    const changed = await this.deps.db
      .collection("checkout_sessions")
      .updateOne(
        {
          _id: record.sessionId as never,
          commerceDomain: DOMAIN,
          schemaVersion: 2,
          sourceKind: "publication",
          clientUserId: ctx.actorUserId,
          state: "draft",
          version: record.version,
          snapshotHash: record.snapshotHash,
          expiresAt: { $gt: now },
          $expr: { $gt: ["$expiresAt", "$$NOW"] },
        },
        {
          $set: { state: "cancelled", cancelledAt: now },
          $inc: { version: 1 },
        },
        { session: ctx.session }
      )
    if (changed.modifiedCount !== 1)
      throw new ManagedOfferPersistenceError("VERSION_CONFLICT")
    return parsePublicationCheckoutRecord({
      ...record,
      state: "cancelled",
      cancelledAt: now,
      version: record.version + 1,
    })
  }
  async readCommand(
    ctx: RepositoryContext,
    identity: ManagedOfferCommandIdentity,
    now: Date
  ) {
    const raw = await this.deps.db
      .collection("unsafe_command_idempotency")
      .findOne(
        {
          commerceDomain: DOMAIN,
          recordType: "managed_checkout_command_v2",
          actorUserId: ctx.actorUserId,
          operation: identity.operation,
          keyFingerprint: identity.keyFingerprint,
        },
        { session: ctx.session }
      )
    if (!raw) return null
    const r = commandSchema.parse(raw)
    integrity(r.retention.retentionClass === "managed_service_idempotency")
    // A legal hold preserves evidence, but does not extend the retry horizon.
    if (r.retention.purgeAfter <= now)
      throw new ManagedOfferPersistenceError("VERSION_CONFLICT")
    return { requestDigest: r.requestDigest, result: r.safeResponseRef }
  }
  async completeCommand(
    ctx: TransactionalRepositoryContext,
    identity: ManagedOfferCommandIdentity,
    result: CheckoutCommandResultV1,
    retention: ManagedCommercialRetention,
    now: Date
  ) {
    assertTransactionalRepositoryContext(ctx)
    const row = commandSchema.parse({
      _id: randomUUID(),
      commerceDomain: DOMAIN,
      schemaVersion: 2,
      recordType: "managed_checkout_command_v2",
      actorUserId: ctx.actorUserId,
      ...identity,
      state: "COMPLETED",
      safeResponseRef: result,
      retention,
      createdAt: now,
    })
    await this.deps.db
      .collection("unsafe_command_idempotency")
      .insertOne(row as never, { session: ctx.session })
  }
  async audit(
    ctx: TransactionalRepositoryContext,
    identity: ManagedOfferCommandIdentity,
    result: CheckoutCommandResultV1,
    retention: ManagedCommercialRetention,
    now: Date
  ) {
    assertTransactionalRepositoryContext(ctx)
    integrity(retention.retentionClass === "managed_service_audit")
    const eventId = randomUUID(),
      evidence = {
        eventId,
        actorId: ctx.actorUserId,
        action: identity.operation,
        ...result,
      }
    await this.deps.db.collection("audit_events").insertOne(
      {
        _id: eventId as never,
        schemaVersion: 2,
        commerceDomain: DOMAIN,
        sourceSystem: "jnbk_managed_services_v2",
        sourceEventDigest: hashCanonicalJson(evidence).slice(7),
        actorType: "user",
        actorId: ctx.actorUserId,
        actionCode: identity.operation,
        targetType: "checkout_session",
        targetId: result.sessionId,
        resultCode: "SUCCEEDED",
        requestId: ctx.requestId,
        correlationId: ctx.correlationId,
        snapshotHash: result.snapshotHash,
        version: result.version,
        retention,
        createdAt: now,
      },
      { session: ctx.session }
    )
  }
}
