import "server-only"

import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import type { MongoClient } from "mongodb"
import { z } from "zod"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  createOfferRequestSchema,
  editOfferRequestSchema,
  offerActionRequestSchema,
  offerIdSchema,
  type ManagedOfferAction,
  type ManagedOfferCommandResultV1,
  type ManagedOfferV1,
  type ManagedOfferPageV1,
  type ManagedCheckoutV1,
  type ManagedOfferMessageReferenceV1,
} from "@/lib/contracts/services/managed-offer-v1"
import {
  effectiveCheckoutState,
  effectiveOfferState,
  freezeManagedOffer,
  prepareOfferTerms,
  type ManagedOfferRecord,
  type ManagedCheckoutRecord,
} from "@/lib/domain/services/offers/managed-offer"
import {
  isManagedOfferPolicyUsable,
  managedCommercialRetention,
  type ManagedOfferPolicy,
} from "@/lib/domain/services/offers/policy"
import {
  ManagedCommercialAuthorityDenied,
  type ManagedServiceAuthorityRepository,
} from "@/lib/db/repositories/managed-service-authority.repository"
import {
  ManagedOfferPersistenceError,
  type ManagedServiceOfferRepository,
  type ManagedOfferCommandIdentity,
} from "@/lib/db/repositories/managed-service-offer.repository"
import { runConversationTransaction } from "@/lib/db/repositories/conversation-transaction"
import {
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  appendManagedOfferActivity,
  loadAuthorizedConversation,
  type ConversationApplicationDeps,
} from "@/lib/services/conversations/conversation-application"

export type ManagedOfferFailureCode =
  | "AUTHORIZATION_DENIED"
  | "RESOURCE_NOT_FOUND"
  | "VALIDATION_FAILED"
  | "POLICY_UNAVAILABLE"
  | "COMMERCE_UNAVAILABLE"
  | "FULFILLMENT_UNAVAILABLE"
  | "CONTACT_POLICY_BLOCKED"
  | "VERSION_CONFLICT"
  | "RESOURCE_STATE_INVALID"
  | "IDEMPOTENCY_CONFLICT"
  | "WRITE_OUTCOME_UNCERTAIN"
  | "DEPENDENCY_UNAVAILABLE"
export type ManagedOfferResult<T> =
  { ok: true; value: T } | { ok: false; code: ManagedOfferFailureCode }
export type ManagedOfferDependencies = Readonly<{
  client: MongoClient
  offers: ManagedServiceOfferRepository
  authority: ManagedServiceAuthorityRepository
  conversations: ConversationApplicationDeps
  environment: "test" | "development" | "production"
  policy: () => ManagedOfferPolicy | null
  ownedTestPolicy: boolean
  now: () => Date
}>
export class ManagedServiceCommandDenied extends Error {
  constructor(readonly code: ManagedOfferFailureCode) {
    super(code)
  }
}
function deny(code: ManagedOfferFailureCode): never {
  throw new ManagedServiceCommandDenied(code)
}
function currentPolicy(
  deps: ManagedOfferDependencies,
  now: Date
): ManagedOfferPolicy | null {
  const policy = deps.policy()
  return isManagedOfferPolicyUsable(
    policy,
    deps.environment,
    now,
    deps.ownedTestPolicy
  )
    ? policy
    : null
}
export async function runManagedServiceTransaction<T>(
  ctx: RepositoryContext,
  deps: Pick<ManagedOfferDependencies, "client" | "authority" | "now">,
  run: (tx: TransactionalRepositoryContext) => Promise<T>
): Promise<ManagedOfferResult<T>> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let denied: ManagedOfferFailureCode | null = null
    let collision = false
    const outcome = await runConversationTransaction(
      deps.client,
      ctx,
      async (tx) => {
        denied = null
        collision = false
        try {
          if (!(await deps.authority.authorizeActor(tx, deps.now())))
            deny("AUTHORIZATION_DENIED")
          return repositorySuccess(await run(tx))
        } catch (error) {
          rethrowMongoTransactionControlError(error)
          if (error instanceof ManagedServiceCommandDenied) denied = error.code
          else if (error instanceof ManagedCommercialAuthorityDenied)
            denied = "COMMERCE_UNAVAILABLE"
          else if (error instanceof ManagedOfferPersistenceError)
            denied =
              error.code === "VERSION_CONFLICT"
                ? "VERSION_CONFLICT"
                : "DEPENDENCY_UNAVAILABLE"
          else if (isMongoDuplicateKeyError(error)) collision = true
          else throw error
          return repositoryFailure("STATE_CONFLICT", "Managed command rejected")
        }
      }
    )
    if (outcome.ok) return { ok: true, value: outcome.value }
    if (outcome.mayHaveCommitted)
      return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
    if (denied) return { ok: false, code: denied }
    if (!collision) return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }
  return { ok: false, code: "VERSION_CONFLICT" }
}
const transaction = runManagedServiceTransaction
async function conversationFor(
  tx: TransactionalRepositoryContext,
  deps: ManagedOfferDependencies,
  id: string
) {
  const loaded = await loadAuthorizedConversation(tx, deps.conversations, id)
  if (!loaded.ok)
    deny(
      loaded.code === "DEPENDENCY_UNAVAILABLE"
        ? "DEPENDENCY_UNAVAILABLE"
        : "RESOURCE_NOT_FOUND"
    )
  if (loaded.value.conversation.state !== "active")
    deny("RESOURCE_STATE_INVALID")
  return loaded.value
}
async function offerFor(
  tx: TransactionalRepositoryContext,
  deps: ManagedOfferDependencies,
  id: string
) {
  const offer = await deps.offers.findOffer(tx, id, deps.now())
  if (!offer) deny("RESOURCE_NOT_FOUND")
  const loaded = await conversationFor(tx, deps, offer.binding.conversationId)
  if (
    !loaded.participants.some(
      (p) => p.role === "provider" && p.userId === offer.binding.providerUserId
    ) ||
    !loaded.participants.some(
      (p) => p.role === "requester" && p.userId === offer.binding.clientUserId
    )
  )
    deny("RESOURCE_NOT_FOUND")
  return { offer, loaded }
}
function resultFor(
  offer: ManagedOfferRecord,
  replayed = false
): ManagedOfferCommandResultV1 {
  return {
    offerId: offer.offerId,
    revision: offer.revision,
    version: offer.version,
    snapshotHash: offer.snapshotHash,
    checkoutSessionId: offer.checkoutSessionId,
    replayed,
  }
}
async function replay(
  tx: TransactionalRepositoryContext,
  deps: ManagedOfferDependencies,
  identity: ManagedOfferCommandIdentity
) {
  const prior = await deps.offers.readCommand(tx, identity, deps.now())
  if (!prior) return null
  if (prior.requestDigest !== identity.requestDigest)
    deny("IDEMPOTENCY_CONFLICT")
  // Recheck current account, session, exact participants and resource visibility.
  const { offer } = await offerFor(tx, deps, prior.result.offerId)
  if (
    prior.result.checkoutSessionId &&
    offer.binding.clientUserId === tx.actorUserId &&
    !(await deps.offers.findCheckout(
      tx,
      prior.result.checkoutSessionId,
      deps.now()
    ))
  )
    deny("RESOURCE_NOT_FOUND")
  return { ...prior.result, replayed: true }
}
async function complete(
  tx: TransactionalRepositoryContext,
  deps: ManagedOfferDependencies,
  identity: ManagedOfferCommandIdentity,
  offer: ManagedOfferRecord,
  policy: ManagedOfferPolicy,
  now: Date,
  replayed = false
) {
  const result = resultFor(offer, replayed)
  const commandRetention = managedCommercialRetention(
    policy,
    "managed_service_idempotency",
    now
  )
  const horizons = [
    commandRetention.purgeAfter.getTime(),
    offer.retention.purgeAfter.getTime(),
  ]
  if (result.checkoutSessionId) {
    const checkout = await deps.offers.findCheckout(
      tx,
      result.checkoutSessionId,
      now
    )
    if (
      !checkout ||
      checkout.offerId !== offer.offerId ||
      checkout.snapshotHash !== offer.snapshotHash
    )
      deny("DEPENDENCY_UNAVAILABLE")
    horizons.push(checkout.retention.purgeAfter.getTime())
  }
  // Later commands must not retain a recoverable result beyond its actual
  // evidence records, even when all configured durations are coherent.
  const purgeAfter = new Date(Math.min(...horizons))
  if (purgeAfter <= now) deny("POLICY_UNAVAILABLE")
  await deps.offers.audit(
    tx,
    {
      action: identity.operation,
      ...result,
      conversationId: offer.binding.conversationId,
    },
    managedCommercialRetention(policy, "managed_service_audit", now),
    now
  )
  await deps.offers.completeCommand(
    tx,
    identity,
    result,
    { ...commandRetention, purgeAfter },
    now
  )
  return result
}
async function activity(
  tx: TransactionalRepositoryContext,
  deps: ManagedOfferDependencies,
  offer: ManagedOfferRecord,
  loaded: Awaited<ReturnType<typeof conversationFor>>,
  identity: ManagedOfferCommandIdentity,
  action: ManagedOfferMessageReferenceV1["action"]
) {
  if (!offer.snapshotHash) deny("DEPENDENCY_UNAVAILABLE")
  const appended = await appendManagedOfferActivity(tx, deps.conversations, {
    conversation: loaded.conversation,
    senderParticipant: loaded.actorParticipant,
    reference: {
      type: "managed_service_offer",
      offerId: offer.offerId,
      revision: offer.revision,
      snapshotHash: offer.snapshotHash,
      action,
    },
    // Independent action scope cannot collide with ordinary chat keys.
    idempotencyKeyDigest: digestCanonicalRequest({
      operation: identity.operation,
      key: identity.keyFingerprint,
    }),
  })
  if (!appended.ok)
    deny(
      appended.code === "VERSION_CONFLICT"
        ? "VERSION_CONFLICT"
        : "DEPENDENCY_UNAVAILABLE"
    )
}
function identityFor(
  operation: string,
  resourceId: string,
  body: unknown,
  keyFingerprint: string
): ManagedOfferCommandIdentity {
  if (!/^[a-f0-9]{64}$/u.test(keyFingerprint)) deny("VALIDATION_FAILED")
  return {
    operation,
    keyFingerprint,
    requestDigest: digestCanonicalRequest({ resourceId, body }),
  }
}

export async function createManagedOffer(
  ctx: RepositoryContext,
  conversationId: string,
  raw: unknown,
  key: string,
  deps: ManagedOfferDependencies
): Promise<ManagedOfferResult<ManagedOfferCommandResultV1>> {
  const parsed = createOfferRequestSchema.safeParse(raw)
  if (!parsed.success || !offerIdSchema.safeParse(conversationId).success)
    return { ok: false, code: "VALIDATION_FAILED" }
  const identity = identityFor(
    "managed.service.offer.create",
    conversationId,
    parsed.data,
    key
  )
  return transaction(ctx, deps, async (tx) => {
    const loaded = await conversationFor(tx, deps, conversationId)
    if (loaded.actorParticipant.role !== "provider") deny("RESOURCE_NOT_FOUND")
    const prior = await replay(tx, deps, identity)
    if (prior) return prior
    const now = deps.now(),
      policy = currentPolicy(deps, now)
    if (!policy) deny("POLICY_UNAVAILABLE")
    const authority = await deps.authority.resolve(
      tx,
      loaded.conversation,
      loaded.participants,
      now
    )
    if (!authority) deny("COMMERCE_UNAVAILABLE")
    if (
      !authority.categoryKey ||
      !policy.allowedCategoryKeys.includes(authority.categoryKey)
    )
      deny("FULFILLMENT_UNAVAILABLE")
    const prepared = prepareOfferTerms(
      parsed.data.terms,
      policy,
      deps.environment,
      now
    )
    if (!prepared.ok) deny(prepared.code)
    if (
      authority.fulfillmentMode &&
      authority.fulfillmentMode !== prepared.terms.fulfillmentMode
    )
      deny("FULFILLMENT_UNAVAILABLE")
    const offerId = randomUUID()
    const offer: ManagedOfferRecord = {
      offerId,
      seriesId: offerId,
      revision: 1,
      predecessorId: null,
      binding: authority.binding,
      state: "draft",
      terms: prepared.terms,
      snapshot: null,
      snapshotHash: null,
      checkoutSessionId: null,
      createdAt: now,
      updatedAt: now,
      sentAt: null,
      acceptedAt: null,
      version: 1,
      retention: managedCommercialRetention(
        policy,
        "managed_service_offer",
        now
      ),
    }
    await authority.fence()
    await deps.authority.fenceParticipantAction(
      tx,
      loaded.conversation,
      loaded.participants,
      deps.now()
    )
    await deps.offers.insertOffer(tx, offer)
    return complete(tx, deps, identity, offer, policy, now)
  })
}

export async function commandManagedOffer(
  ctx: RepositoryContext,
  offerId: string,
  action: ManagedOfferAction,
  raw: unknown,
  key: string,
  deps: ManagedOfferDependencies
): Promise<ManagedOfferResult<ManagedOfferCommandResultV1>> {
  const parsed = (
    action === "edit" ? editOfferRequestSchema : offerActionRequestSchema
  ).safeParse(raw)
  if (!parsed.success || !offerIdSchema.safeParse(offerId).success)
    return { ok: false, code: "VALIDATION_FAILED" }
  const identity = identityFor(
    `managed.service.offer.${action}`,
    offerId,
    parsed.data,
    key
  )
  return transaction(ctx, deps, async (tx) => {
    const { offer, loaded } = await offerFor(tx, deps, offerId)
    const clientAction = action === "accept" || action === "decline"
    if (
      tx.actorUserId !==
      (clientAction ? offer.binding.clientUserId : offer.binding.providerUserId)
    )
      deny("RESOURCE_NOT_FOUND")
    const prior = await replay(tx, deps, identity)
    if (prior) return prior
    const body = parsed.data
    const expectedHash = "snapshotHash" in body ? body.snapshotHash : null
    // Different-key duplicate acceptance converges on the first checkout even
    // after offer/checkout expiry; cancellation never reactivates the offer.
    if (action === "accept" && offer.state === "accepted") {
      if (
        expectedHash !== offer.snapshotHash ||
        body.expectedVersion !== offer.version - 1 ||
        !offer.checkoutSessionId
      )
        deny("VERSION_CONFLICT")
      if (
        !(await deps.offers.findCheckout(
          tx,
          offer.checkoutSessionId,
          deps.now()
        ))
      )
        deny("RESOURCE_NOT_FOUND")
      const at = deps.now(),
        replayPolicy = currentPolicy(deps, at)
      if (
        !replayPolicy ||
        replayPolicy.retention.version !==
          offer.retention.retentionPolicyVersion
      )
        deny("POLICY_UNAVAILABLE")
      await deps.authority.fenceParticipantAction(
        tx,
        loaded.conversation,
        loaded.participants,
        at
      )
      return complete(tx, deps, identity, offer, replayPolicy, at, true)
    }
    if (
      offer.version !== body.expectedVersion ||
      (action !== "edit" && expectedHash !== offer.snapshotHash)
    )
      deny("VERSION_CONFLICT")
    const now = deps.now(),
      policy = currentPolicy(deps, now)
    if (!policy) deny("POLICY_UNAVAILABLE")
    if (
      offer.retention.retentionPolicyVersion !== policy.retention.version ||
      (offer.snapshot && offer.snapshot.policyVersion !== policy.version)
    )
      deny("POLICY_UNAVAILABLE")
    const state = effectiveOfferState(offer, now)
    if (
      action === "edit" || action === "send"
        ? state !== "draft"
        : action === "revise"
          ? ["draft", "accepted", "superseded"].includes(state)
          : state !== "sent"
    )
      deny("RESOURCE_STATE_INVALID")
    const commercial = !["withdraw", "decline"].includes(action)
    const authority = commercial
      ? await deps.authority.resolve(
          tx,
          loaded.conversation,
          loaded.participants,
          now
        )
      : null
    if (
      commercial &&
      (!authority || !isDeepStrictEqual(authority.binding, offer.binding))
    )
      deny("COMMERCE_UNAVAILABLE")
    if (
      authority &&
      (!authority.categoryKey ||
        !policy.allowedCategoryKeys.includes(authority.categoryKey))
    )
      deny("FULFILLMENT_UNAVAILABLE")
    let updated: ManagedOfferRecord
    if (
      authority?.fulfillmentMode &&
      authority.fulfillmentMode !==
        (action === "edit" && "terms" in body
          ? body.terms.fulfillmentMode
          : offer.terms.fulfillmentMode)
    )
      deny("FULFILLMENT_UNAVAILABLE")
    if (action === "edit") {
      if (!("terms" in body)) deny("VALIDATION_FAILED")
      const prepared = prepareOfferTerms(
        body.terms,
        policy,
        deps.environment,
        now
      )
      if (!prepared.ok) deny(prepared.code)
      updated = {
        ...offer,
        terms: prepared.terms,
        updatedAt: now,
        version: offer.version + 1,
        retention: managedCommercialRetention(
          policy,
          "managed_service_offer",
          now
        ),
      }
    } else if (action === "revise") {
      updated = {
        ...offer,
        offerId: randomUUID(),
        revision: offer.revision + 1,
        predecessorId: offer.offerId,
        state: "draft",
        snapshot: null,
        snapshotHash: null,
        checkoutSessionId: null,
        createdAt: now,
        updatedAt: now,
        sentAt: null,
        acceptedAt: null,
        version: 1,
        retention: managedCommercialRetention(
          policy,
          "managed_service_offer",
          now
        ),
      }
    } else if (action === "send") {
      const remaining = Date.parse(offer.terms.expiresAt) - deps.now().getTime()
      if (
        remaining < policy.minimumOfferLifetimeMs ||
        remaining > policy.maximumOfferLifetimeMs
      )
        deny("RESOURCE_STATE_INVALID")
      if (offer.terms.subtotal.pricingPolicyVersion !== policy.pricing.version)
        deny("POLICY_UNAVAILABLE")
      updated = {
        ...offer,
        ...freezeManagedOffer(
          offer,
          policy,
          authority!.sourceSchemaVersion,
          now
        ),
        state: "sent",
        sentAt: now,
        updatedAt: now,
        version: offer.version + 1,
        retention: managedCommercialRetention(
          policy,
          "managed_service_offer",
          now
        ),
      }
    } else if (action === "accept") {
      if (!offer.snapshot || !offer.snapshotHash) deny("DEPENDENCY_UNAVAILABLE")
      const sessionId = randomUUID()
      const checkout: ManagedCheckoutRecord = {
        sessionId,
        offerId: offer.offerId,
        seriesId: offer.seriesId,
        revision: offer.revision,
        conversationId: offer.binding.conversationId,
        clientUserId: offer.binding.clientUserId,
        providerUserId: offer.binding.providerUserId,
        snapshot: offer.snapshot,
        snapshotHash: offer.snapshotHash,
        state: "draft",
        createdAt: now,
        expiresAt: new Date(now.getTime() + policy.checkoutLifetimeMs),
        cancelledAt: null,
        version: 1,
        retention: managedCommercialRetention(
          policy,
          "managed_service_checkout",
          now
        ),
      }
      await deps.offers.insertCheckout(tx, checkout)
      updated = {
        ...offer,
        state: "accepted",
        checkoutSessionId: sessionId,
        acceptedAt: now,
        updatedAt: now,
        version: offer.version + 1,
        retention: managedCommercialRetention(
          policy,
          "managed_service_offer",
          now
        ),
      }
    } else {
      updated = {
        ...offer,
        state: action === "withdraw" ? "withdrawn" : "declined",
        updatedAt: now,
        version: offer.version + 1,
      }
    }
    if (authority) await authority.fence()
    await deps.authority.fenceParticipantAction(
      tx,
      loaded.conversation,
      loaded.participants,
      deps.now()
    )
    if (action === "revise") await deps.offers.insertOffer(tx, updated)
    else {
      if (action === "send" && offer.predecessorId) {
        const predecessor = await deps.offers.findOffer(
          tx,
          offer.predecessorId,
          deps.now()
        )
        if (
          !predecessor ||
          predecessor.seriesId !== offer.seriesId ||
          predecessor.revision !== offer.revision - 1 ||
          predecessor.state === "accepted" ||
          predecessor.state === "superseded"
        )
          deny("RESOURCE_STATE_INVALID")
        if (effectiveOfferState(predecessor, deps.now()) === "sent")
          await deps.offers.replaceOffer(tx, predecessor, {
            ...predecessor,
            state: "superseded",
            updatedAt: now,
            version: predecessor.version + 1,
          })
      }
      if (
        action !== "edit" &&
        action !== "send" &&
        effectiveOfferState(offer, deps.now()) !== "sent"
      )
        deny("RESOURCE_STATE_INVALID")
      await deps.offers.replaceOffer(tx, offer, updated)
    }
    if (action !== "edit" && action !== "revise")
      await activity(
        tx,
        deps,
        updated,
        loaded,
        identity,
        action === "send"
          ? offer.predecessorId
            ? "revised"
            : "sent"
          : action === "withdraw"
            ? "withdrawn"
            : action === "decline"
              ? "declined"
              : "accepted"
      )
    return complete(tx, deps, identity, updated, policy, now)
  })
}

function offerDto(
  offer: ManagedOfferRecord,
  actor: string,
  now: Date,
  policy: ManagedOfferPolicy | null,
  commercial: boolean
): ManagedOfferV1 {
  const state = effectiveOfferState(offer, now),
    provider = actor === offer.binding.providerUserId
  const capabilities: ManagedOfferAction[] = []
  const policyReady =
    policy &&
    offer.retention.retentionPolicyVersion === policy.retention.version &&
    (!offer.snapshot || offer.snapshot.policyVersion === policy.version)
  if (policyReady) {
    if (provider && state === "draft" && commercial)
      capabilities.push("edit", "send")
    if (provider && state === "sent") capabilities.push("withdraw")
    if (
      provider &&
      commercial &&
      !["draft", "accepted", "superseded"].includes(state)
    )
      capabilities.push("revise")
    if (!provider && state === "sent") {
      capabilities.push("decline")
      if (commercial) capabilities.push("accept")
    }
  }
  return {
    offerId: offer.offerId,
    seriesId: offer.seriesId,
    conversationId: offer.binding.conversationId,
    revision: offer.revision,
    version: offer.version,
    state,
    terms: offer.terms,
    snapshotHash: offer.snapshotHash,
    source: {
      serviceId: offer.binding.serviceId,
      publicationId: offer.binding.publicationId,
      publicationRevision: offer.binding.publicationRevision,
      title: offer.binding.sourceTitle,
    },
    author: {
      role: "provider",
      displayName: offer.binding.providerDisplayName,
    },
    createdAt: offer.createdAt.toISOString(),
    sentAt: offer.sentAt?.toISOString() ?? null,
    checkoutSessionId: !provider ? offer.checkoutSessionId : null,
    capabilities,
    unavailableReason: !policyReady
      ? "POLICY_UNAVAILABLE"
      : !commercial
        ? "COMMERCE_UNAVAILABLE"
        : null,
  }
}
export async function readManagedOffer(
  ctx: RepositoryContext,
  id: string,
  deps: ManagedOfferDependencies
): Promise<ManagedOfferResult<ManagedOfferV1>> {
  if (!offerIdSchema.safeParse(id).success)
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  return transaction(ctx, deps, async (tx) => {
    const { offer, loaded } = await offerFor(tx, deps, id)
    const now = deps.now(),
      policy = currentPolicy(deps, now)
    const authority = policy
      ? await deps.authority.resolve(
          tx,
          loaded.conversation,
          loaded.participants,
          now
        )
      : null
    return offerDto(
      offer,
      tx.actorUserId,
      now,
      policy,
      !!authority &&
        isDeepStrictEqual(authority.binding, offer.binding) &&
        !!authority.categoryKey &&
        policy!.allowedCategoryKeys.includes(authority.categoryKey)
    )
  })
}
const cursorSchema = z
  .object({ createdAt: z.iso.datetime(), offerId: offerIdSchema })
  .strict()
export async function listManagedOffers(
  ctx: RepositoryContext,
  conversationId: string,
  cursor: string | null,
  deps: ManagedOfferDependencies
): Promise<ManagedOfferResult<ManagedOfferPageV1>> {
  if (
    !offerIdSchema.safeParse(conversationId).success ||
    (cursor && cursor.length > 512)
  )
    return { ok: false, code: "VALIDATION_FAILED" }
  let seek: { createdAt: Date; offerId: string } | null = null
  if (cursor) {
    try {
      const parsed = cursorSchema.parse(
        JSON.parse(Buffer.from(cursor, "base64url").toString())
      )
      seek = { createdAt: new Date(parsed.createdAt), offerId: parsed.offerId }
    } catch {
      return { ok: false, code: "VALIDATION_FAILED" }
    }
  }
  return transaction(ctx, deps, async (tx) => {
    const loaded = await conversationFor(tx, deps, conversationId)
    const now = deps.now(),
      policy = currentPolicy(deps, now)
    const authority = policy
      ? await deps.authority.resolve(
          tx,
          loaded.conversation,
          loaded.participants,
          now
        )
      : null
    const commercial =
      !!authority &&
      !!authority.categoryKey &&
      policy!.allowedCategoryKeys.includes(authority.categoryKey)
    const page = await deps.offers.listOffers(tx, conversationId, now, seek)
    return {
      items: page.items.map((offer) =>
        offerDto(
          offer,
          tx.actorUserId,
          now,
          policy,
          commercial && isDeepStrictEqual(authority!.binding, offer.binding)
        )
      ),
      canCreate:
        loaded.actorParticipant.role === "provider" && !!policy && commercial,
      unavailableReason: !policy
        ? "POLICY_UNAVAILABLE"
        : !commercial
          ? "COMMERCE_UNAVAILABLE"
          : null,
      nextCursor: page.next
        ? Buffer.from(
            JSON.stringify({
              createdAt: page.next.createdAt.toISOString(),
              offerId: page.next.offerId,
            })
          ).toString("base64url")
        : null,
    }
  })
}
export async function readManagedCheckout(
  ctx: RepositoryContext,
  id: string,
  deps: ManagedOfferDependencies
): Promise<ManagedOfferResult<ManagedCheckoutV1>> {
  if (!offerIdSchema.safeParse(id).success)
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  return transaction(ctx, deps, async (tx) => {
    const checkout = await deps.offers.findCheckout(tx, id, deps.now())
    if (!checkout) deny("RESOURCE_NOT_FOUND")
    const { offer } = await offerFor(tx, deps, checkout.offerId)
    if (
      offer.checkoutSessionId !== id ||
      offer.state !== "accepted" ||
      offer.snapshotHash !== checkout.snapshotHash
    )
      deny("RESOURCE_NOT_FOUND")
    const projection = offerDto(
      offer,
      tx.actorUserId,
      deps.now(),
      currentPolicy(deps, deps.now()),
      false
    )
    const state = effectiveCheckoutState(checkout, deps.now())
    return {
      sessionId: id,
      conversationId: checkout.conversationId,
      offerId: checkout.offerId,
      revision: checkout.revision,
      snapshotHash: checkout.snapshotHash,
      state,
      terms: checkout.snapshot.terms,
      source: projection.source,
      provider: projection.author,
      createdAt: checkout.createdAt.toISOString(),
      expiresAt: checkout.expiresAt.toISOString(),
      paymentReadiness: "unavailable",
      fees: null,
      tax: null,
      payableTotal: null,
      canCancel: state === "draft" && !!currentPolicy(deps, deps.now()),
      version: checkout.version,
    }
  })
}
export async function cancelManagedCheckout(
  ctx: RepositoryContext,
  id: string,
  raw: unknown,
  key: string,
  deps: ManagedOfferDependencies
): Promise<ManagedOfferResult<ManagedOfferCommandResultV1>> {
  const parsed = offerActionRequestSchema.safeParse(raw)
  if (!parsed.success || !offerIdSchema.safeParse(id).success)
    return { ok: false, code: "VALIDATION_FAILED" }
  const identity = identityFor(
    "managed.service.checkout.cancel",
    id,
    parsed.data,
    key
  )
  return transaction(ctx, deps, async (tx) => {
    const prior = await replay(tx, deps, identity)
    if (prior) return prior
    const checkout = await deps.offers.findCheckout(tx, id, deps.now())
    if (!checkout) deny("RESOURCE_NOT_FOUND")
    const { offer, loaded } = await offerFor(tx, deps, checkout.offerId)
    if (
      offer.checkoutSessionId !== id ||
      offer.state !== "accepted" ||
      checkout.snapshotHash !== parsed.data.snapshotHash ||
      checkout.version !== parsed.data.expectedVersion
    )
      deny("VERSION_CONFLICT")
    const now = deps.now(),
      policy = currentPolicy(deps, now)
    if (
      !policy ||
      policy.retention.version !== checkout.retention.retentionPolicyVersion
    )
      deny("POLICY_UNAVAILABLE")
    if (effectiveCheckoutState(checkout, now) !== "draft")
      deny("RESOURCE_STATE_INVALID")
    await deps.authority.fenceParticipantAction(
      tx,
      loaded.conversation,
      loaded.participants,
      now
    )
    await deps.offers.cancelCheckout(tx, checkout, now)
    return complete(tx, deps, identity, offer, policy, now)
  })
}
