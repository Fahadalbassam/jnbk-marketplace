import "server-only"

import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import type { Db, Document, Filter } from "mongodb"
import { z } from "zod"
import {
  MANAGED_SERVICE_COMMERCE_DOMAIN as DOMAIN,
  frozenOfferTermsSchema,
  offerHashSchema,
  offerIdSchema,
  type ManagedOfferCommandResultV1,
} from "@/lib/contracts/services/managed-offer-v1"
import type {
  ManagedOfferRecord,
  ManagedOfferSnapshot,
  ManagedCheckoutRecord,
} from "@/lib/domain/services/offers/managed-offer"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { JNBK_JSON_CANONICALIZATION_VERSION } from "@/lib/domain/services/gigs/canonical-json"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import type { ManagedCommercialRetention } from "@/lib/domain/services/offers/policy"
import {
  assertTransactionalRepositoryContext,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "./repository.types"

const id = offerIdSchema
const userId = z
  .uuid({ version: "v4" })
  .transform((value) => value.toLowerCase())
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const bindingSchema = z
  .object({
    conversationId: id,
    clientUserId: userId,
    providerUserId: userId,
    providerProfileId: id,
    serviceId: id,
    publicationId: id,
    publicationRevision: version,
    publicationHash: offerHashSchema,
    sourceTitle: z.string().min(1).max(500),
    providerDisplayName: z.string().min(1).max(500),
  })
  .strict()
const retentionSchema = z
  .object({
    retentionClass: z.enum([
      "managed_service_offer",
      "managed_service_checkout",
      "managed_service_audit",
      "managed_service_idempotency",
    ]),
    retentionPolicyVersion: z.string().min(1).max(128),
    legalHold: z.boolean(),
    purgeAfter: z.date(),
  })
  .strict()
const snapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    canonicalizationVersion: z.literal(JNBK_JSON_CANONICALIZATION_VERSION),
    offerId: id,
    seriesId: id,
    revision: version,
    binding: bindingSchema,
    terms: frozenOfferTermsSchema,
    policyVersion: z.string().min(1).max(128),
    retentionPolicyVersion: z.string().min(1).max(128),
    sourceSchemaVersion: version,
    frozenAt: z.iso.datetime(),
  })
  .strict()
const offerSchema = z
  .object({
    offerId: id,
    seriesId: id,
    revision: version,
    predecessorId: id.nullable(),
    binding: bindingSchema,
    state: z.enum([
      "draft",
      "sent",
      "withdrawn",
      "declined",
      "superseded",
      "accepted",
    ]),
    terms: frozenOfferTermsSchema,
    snapshot: snapshotSchema.nullable(),
    snapshotHash: offerHashSchema.nullable(),
    checkoutSessionId: id.nullable(),
    createdAt: z.date(),
    updatedAt: z.date(),
    sentAt: z.date().nullable(),
    acceptedAt: z.date().nullable(),
    version,
    retention: retentionSchema,
  })
  .strict()
const checkoutSchema = z
  .object({
    sessionId: id,
    offerId: id,
    seriesId: id,
    revision: version,
    conversationId: id,
    clientUserId: userId,
    providerUserId: userId,
    snapshot: snapshotSchema,
    snapshotHash: offerHashSchema,
    state: z.enum(["draft", "cancelled"]),
    createdAt: z.date(),
    expiresAt: z.date(),
    cancelledAt: z.date().nullable(),
    version,
    retention: retentionSchema,
  })
  .strict()
const resultSchema = z
  .object({
    offerId: id,
    revision: version,
    version,
    snapshotHash: offerHashSchema.nullable(),
    checkoutSessionId: id.nullable(),
    replayed: z.boolean(),
  })
  .strict()
const commandSchema = z
  .object({
    _id: id,
    commerceDomain: z.literal(DOMAIN),
    schemaVersion: z.literal(1),
    recordType: z.literal("managed_service_command_v1"),
    actorUserId: userId,
    operation: z
      .string()
      .regex(/^managed\.service\.(?:offer|checkout)\.[a-z]+$/u),
    keyFingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
    requestDigest: z.string().regex(/^[0-9a-f]{64}$/u),
    state: z.literal("COMPLETED"),
    safeResponseRef: resultSchema,
    createdAt: z.date(),
    retention: retentionSchema,
  })
  .strict()
export class ManagedOfferPersistenceError extends Error {
  constructor(
    readonly code:
      "DATA_INTEGRITY_FAILURE" | "VERSION_CONFLICT" | "AUTHORIZATION_DENIED"
  ) {
    super(code)
  }
}
export type ManagedOfferCommandIdentity = Readonly<{
  operation: string
  keyFingerprint: string
  requestDigest: string
}>
function integrity(condition: unknown): asserts condition {
  if (!condition)
    throw new ManagedOfferPersistenceError("DATA_INTEGRITY_FAILURE")
}
function retained(retention: ManagedCommercialRetention, now: Date) {
  return retention.legalHold || retention.purgeAfter.getTime() > now.getTime()
}
export function parseManagedOfferRecord(raw: unknown): ManagedOfferRecord {
  const parsed = offerSchema.safeParse(raw)
  integrity(parsed.success)
  const value = parsed.data
  integrity(value.binding.clientUserId !== value.binding.providerUserId)
  integrity(value.retention.retentionClass === "managed_service_offer")
  integrity(value.updatedAt >= value.createdAt)
  if (value.state === "draft") {
    integrity(
      value.snapshot === null &&
        value.snapshotHash === null &&
        value.sentAt === null &&
        value.acceptedAt === null &&
        value.checkoutSessionId === null
    )
  } else {
    integrity(
      value.snapshot !== null &&
        value.snapshotHash !== null &&
        value.sentAt !== null
    )
    integrity(hashCanonicalJson(value.snapshot) === value.snapshotHash)
    integrity(
      value.snapshot.offerId === value.offerId &&
        value.snapshot.seriesId === value.seriesId &&
        value.snapshot.revision === value.revision
    )
    integrity(
      isDeepStrictEqual(value.snapshot.binding, value.binding) &&
        isDeepStrictEqual(value.snapshot.terms, value.terms)
    )
    integrity(
      value.snapshot.retentionPolicyVersion ===
        value.retention.retentionPolicyVersion
    )
    integrity(
      value.state === "accepted"
        ? value.checkoutSessionId !== null && value.acceptedAt !== null
        : value.checkoutSessionId === null && value.acceptedAt === null
    )
  }
  return Object.freeze({
    ...value,
    binding: cloneAndDeepFreeze(value.binding),
    terms: cloneAndDeepFreeze(value.terms),
    snapshot: value.snapshot ? cloneAndDeepFreeze(value.snapshot) : null,
    createdAt: new Date(value.createdAt),
    updatedAt: new Date(value.updatedAt),
    sentAt: value.sentAt ? new Date(value.sentAt) : null,
    acceptedAt: value.acceptedAt ? new Date(value.acceptedAt) : null,
    retention: Object.freeze({
      ...value.retention,
      purgeAfter: new Date(value.retention.purgeAfter),
    }),
  })
}
export function parseManagedCheckoutRecord(
  raw: unknown
): ManagedCheckoutRecord {
  const parsed = checkoutSchema.safeParse(raw)
  integrity(parsed.success)
  const value = parsed.data
  integrity(value.retention.retentionClass === "managed_service_checkout")
  integrity(value.expiresAt > value.createdAt)
  integrity(
    value.retention.retentionPolicyVersion ===
      value.snapshot.retentionPolicyVersion
  )
  integrity(hashCanonicalJson(value.snapshot) === value.snapshotHash)
  integrity(
    value.snapshot.offerId === value.offerId &&
      value.snapshot.seriesId === value.seriesId &&
      value.snapshot.revision === value.revision
  )
  integrity(
    value.snapshot.binding.conversationId === value.conversationId &&
      value.snapshot.binding.clientUserId === value.clientUserId &&
      value.snapshot.binding.providerUserId === value.providerUserId
  )
  integrity(
    value.state === "cancelled"
      ? value.cancelledAt !== null
      : value.cancelledAt === null
  )
  return Object.freeze({
    ...value,
    snapshot: cloneAndDeepFreeze(value.snapshot),
    createdAt: new Date(value.createdAt),
    expiresAt: new Date(value.expiresAt),
    cancelledAt: value.cancelledAt ? new Date(value.cancelledAt) : null,
    retention: Object.freeze({
      ...value.retention,
      purgeAfter: new Date(value.retention.purgeAfter),
    }),
  })
}
function stored(record: ManagedOfferRecord | ManagedCheckoutRecord) {
  const { _id, ...rest } = { _id: "", ...record } as Document
  void _id
  return {
    _id:
      "offerId" in record && !("sessionId" in record)
        ? record.offerId
        : (record as ManagedCheckoutRecord).sessionId,
    commerceDomain: DOMAIN,
    schemaVersion: 1,
    ...rest,
  }
}
function unstore(raw: Document) {
  integrity(raw.commerceDomain === DOMAIN && raw.schemaVersion === 1)
  const {
    _id,
    commerceDomain,
    schemaVersion,
    requirementsMutationFence,
    ...record
  } = raw
  integrity(
    requirementsMutationFence === undefined ||
      (Number.isSafeInteger(requirementsMutationFence) &&
        requirementsMutationFence >= 0)
  )
  integrity(
    requirementsMutationFence === undefined ||
      typeof record.sessionId === "string"
  )
  void commerceDomain
  void schemaVersion
  integrity(_id === (record.sessionId ?? record.offerId))
  return record
}
function offerActor(ctx: RepositoryContext): Filter<Document> {
  return {
    $or: [
      { "binding.providerUserId": ctx.actorUserId },
      { "binding.clientUserId": ctx.actorUserId, state: { $ne: "draft" } },
    ],
  }
}

/** Canonical managed-domain records; every lookup and CAS carries its discriminator. */
export class ManagedServiceOfferRepository {
  constructor(private readonly deps: { db: Db }) {}
  async findOffer(
    ctx: RepositoryContext,
    offerId: string,
    now: Date
  ): Promise<ManagedOfferRecord | null> {
    const raw = await this.deps.db
      .collection("offers")
      .findOne(
        { commerceDomain: DOMAIN, _id: offerId as never, ...offerActor(ctx) },
        { session: ctx.session }
      )
    if (!raw) return null
    const offer = parseManagedOfferRecord(unstore(raw))
    return retained(offer.retention, now) ? offer : null
  }
  async listOffers(
    ctx: RepositoryContext,
    conversationId: string,
    now: Date,
    cursor: { createdAt: Date; offerId: string } | null,
    limit = 20
  ) {
    const rows = await this.deps.db
      .collection("offers")
      .find(
        {
          commerceDomain: DOMAIN,
          "binding.conversationId": conversationId,
          ...offerActor(ctx),
          ...(cursor
            ? {
                $and: [
                  {
                    $or: [
                      { createdAt: { $lt: cursor.createdAt } },
                      {
                        createdAt: cursor.createdAt,
                        _id: { $lt: cursor.offerId as never },
                      },
                    ],
                  },
                ],
              }
            : {}),
        },
        { session: ctx.session }
      )
      .sort({ createdAt: -1, _id: -1 })
      .limit(Math.min(50, limit) + 1)
      .toArray()
    const offers = rows.map((row) => parseManagedOfferRecord(unstore(row)))
    const more = offers.length > limit
    const page = offers.slice(0, limit)
    return {
      items: page.filter((offer) => retained(offer.retention, now)),
      next: more ? (page.at(-1) ?? null) : null,
    }
  }
  async insertOffer(
    ctx: TransactionalRepositoryContext,
    offer: ManagedOfferRecord
  ) {
    assertTransactionalRepositoryContext(ctx)
    integrity(offer.version === 1 && offer.state === "draft")
    if (offer.binding.providerUserId !== ctx.actorUserId)
      throw new ManagedOfferPersistenceError("AUTHORIZATION_DENIED")
    const record = parseManagedOfferRecord(offer)
    await this.deps.db
      .collection("offers")
      .insertOne(stored(record) as never, { session: ctx.session })
  }
  async replaceOffer(
    ctx: TransactionalRepositoryContext,
    before: ManagedOfferRecord,
    after: ManagedOfferRecord
  ) {
    assertTransactionalRepositoryContext(ctx)
    integrity(
      after.offerId === before.offerId && after.version === before.version + 1
    )
    integrity(
      isDeepStrictEqual(after.binding, before.binding) &&
        after.seriesId === before.seriesId &&
        after.revision === before.revision &&
        after.predecessorId === before.predecessorId &&
        after.createdAt.getTime() === before.createdAt.getTime()
    )
    if (before.state !== "draft")
      integrity(
        isDeepStrictEqual(before.terms, after.terms) &&
          isDeepStrictEqual(before.snapshot, after.snapshot) &&
          before.snapshotHash === after.snapshotHash
      )
    const transitions = {
      draft: ["draft", "sent"],
      sent: ["accepted", "withdrawn", "declined", "superseded"],
      withdrawn: [],
      declined: [],
      superseded: [],
      accepted: [],
    } as const
    integrity(
      (transitions[before.state] as readonly string[]).includes(after.state)
    )
    const actorRole =
      after.state === "accepted" || after.state === "declined"
        ? "clientUserId"
        : "providerUserId"
    if (before.binding[actorRole] !== ctx.actorUserId)
      throw new ManagedOfferPersistenceError("AUTHORIZATION_DENIED")
    const record = parseManagedOfferRecord(after)
    const changed = await this.deps.db.collection("offers").replaceOne(
      {
        commerceDomain: DOMAIN,
        _id: before.offerId as never,
        version: before.version,
        state: before.state,
        [`binding.${actorRole}`]: ctx.actorUserId,
        ...(before.state === "sent" || after.state === "sent"
          ? {
              $expr: {
                $lt: [
                  "$$NOW",
                  { $dateFromString: { dateString: "$terms.expiresAt" } },
                ],
              },
            }
          : {}),
      },
      stored(record),
      { session: ctx.session }
    )
    if (changed.modifiedCount !== 1)
      throw new ManagedOfferPersistenceError("VERSION_CONFLICT")
  }
  async findCheckout(
    ctx: RepositoryContext,
    sessionId: string,
    now: Date
  ): Promise<ManagedCheckoutRecord | null> {
    const raw = await this.deps.db.collection("checkout_sessions").findOne(
      {
        commerceDomain: DOMAIN,
        _id: sessionId as never,
        clientUserId: ctx.actorUserId,
      },
      { session: ctx.session }
    )
    if (!raw) return null
    const value = parseManagedCheckoutRecord(unstore(raw))
    return retained(value.retention, now) ? value : null
  }
  async insertCheckout(
    ctx: TransactionalRepositoryContext,
    checkout: ManagedCheckoutRecord
  ) {
    assertTransactionalRepositoryContext(ctx)
    if (checkout.clientUserId !== ctx.actorUserId)
      throw new ManagedOfferPersistenceError("AUTHORIZATION_DENIED")
    integrity(checkout.state === "draft" && checkout.version === 1)
    const value = parseManagedCheckoutRecord(checkout)
    await this.deps.db
      .collection("checkout_sessions")
      .insertOne(stored(value) as never, { session: ctx.session })
  }
  async cancelCheckout(
    ctx: TransactionalRepositoryContext,
    before: ManagedCheckoutRecord,
    now: Date
  ) {
    assertTransactionalRepositoryContext(ctx)
    if (before.clientUserId !== ctx.actorUserId)
      throw new ManagedOfferPersistenceError("AUTHORIZATION_DENIED")
    const changed = await this.deps.db
      .collection("checkout_sessions")
      .updateOne(
        {
          commerceDomain: DOMAIN,
          _id: before.sessionId as never,
          clientUserId: ctx.actorUserId,
          version: before.version,
          state: "draft",
          expiresAt: { $gt: now },
        },
        {
          $set: { state: "cancelled", cancelledAt: now },
          $inc: { version: 1 },
        },
        { session: ctx.session }
      )
    if (changed.modifiedCount !== 1)
      throw new ManagedOfferPersistenceError("VERSION_CONFLICT")
    return parseManagedCheckoutRecord({
      ...before,
      state: "cancelled",
      cancelledAt: now,
      version: before.version + 1,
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
          recordType: "managed_service_command_v1",
          actorUserId: ctx.actorUserId,
          operation: identity.operation,
          keyFingerprint: identity.keyFingerprint,
        },
        { session: ctx.session }
      )
    if (!raw) return null
    const parsed = commandSchema.safeParse(raw)
    integrity(parsed.success)
    integrity(
      parsed.data.retention.retentionClass === "managed_service_idempotency"
    )
    if (!retained(parsed.data.retention, now)) return null
    return {
      requestDigest: parsed.data.requestDigest,
      result: parsed.data.safeResponseRef,
    }
  }
  async completeCommand(
    ctx: TransactionalRepositoryContext,
    identity: ManagedOfferCommandIdentity,
    result: ManagedOfferCommandResultV1,
    retention: ManagedCommercialRetention,
    now: Date
  ) {
    assertTransactionalRepositoryContext(ctx)
    const record = commandSchema.parse({
      _id: randomUUID(),
      commerceDomain: DOMAIN,
      schemaVersion: 1,
      recordType: "managed_service_command_v1",
      actorUserId: ctx.actorUserId,
      ...identity,
      state: "COMPLETED",
      safeResponseRef: result,
      createdAt: now,
      retention,
    })
    await this.deps.db
      .collection("unsafe_command_idempotency")
      .insertOne(record as never, { session: ctx.session })
  }
  async audit(
    ctx: TransactionalRepositoryContext,
    input: {
      action: string
      offerId: string
      conversationId: string
      revision: number
      version: number
      snapshotHash: string | null
      checkoutSessionId: string | null
    },
    retention: ManagedCommercialRetention,
    now: Date
  ) {
    assertTransactionalRepositoryContext(ctx)
    integrity(
      /^managed\.service\.(?:offer|checkout)\.[a-z]+$/u.test(input.action)
    )
    integrity(retention.retentionClass === "managed_service_audit")
    const checkoutAction = input.action.includes(".checkout.")
    integrity(!checkoutAction || input.checkoutSessionId !== null)
    const eventId = randomUUID()
    const evidence = { eventId, actorId: ctx.actorUserId, ...input }
    await this.deps.db.collection("audit_events").insertOne(
      {
        _id: eventId as never,
        schemaVersion: 1,
        commerceDomain: DOMAIN,
        sourceSystem: "jnbk_managed_services_v1",
        sourceEventDigest: hashCanonicalJson(evidence).slice(7),
        actorType: "user",
        actorId: ctx.actorUserId,
        actionCode: input.action,
        targetType: checkoutAction
          ? "checkout_session"
          : "managed_service_offer",
        targetId: checkoutAction ? input.checkoutSessionId : input.offerId,
        resultCode: "SUCCEEDED",
        requestId: ctx.requestId,
        correlationId: ctx.correlationId,
        ...input,
        retention,
        createdAt: now,
      },
      { session: ctx.session }
    )
    return eventId
  }
}
export type { ManagedOfferSnapshot }
