import "server-only"

import { randomUUID } from "node:crypto"
import {
  managedOfferMessageReferenceSchema,
  type ManagedOfferMessageReferenceV1,
} from "@/lib/contracts/services/managed-offer-v1"
import type { ManagedServiceOfferRepository } from "@/lib/db/repositories/managed-service-offer.repository"

import type { MongoClient } from "mongodb"

import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import type {
  ConversationCreateRequestV1,
  ConversationDetailV1,
  ConversationPageV1,
  ConversationSummaryV1,
  MessageAckV1,
  MessageCreateRequestV1,
  MessagePageV1,
  ReadReceiptCommandV1,
  ReadReceiptResultV1,
} from "@/lib/contracts/conversations/conversation-v1"
import {
  CONVERSATION_LIST_DEFAULT_LIMIT,
  CONVERSATION_LIST_MAX_LIMIT,
  MESSAGE_LIST_DEFAULT_LIMIT,
  MESSAGE_LIST_MAX_LIMIT,
} from "@/lib/contracts/conversations/conversation-v1"
import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"
import { ConversationAuditRepository } from "@/lib/db/repositories/conversation-audit.repository"
import { ConversationRealtimeOutboxRepository } from "@/lib/db/repositories/conversation-realtime-outbox.repository"
import type { ConversationRealtimeOutboxDocument } from "@/lib/db/repositories/conversation-realtime-outbox-document"
import {
  realtimeEventSchema,
  type RealtimeEventV1,
} from "@/lib/contracts/realtime/socket-v1"
import { CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION } from "@/lib/domain/conversations/realtime-delivery-policy"
import {
  ConversationCommandIdempotencyRepository,
  type ConversationCommandIdempotencyRecord,
} from "@/lib/db/repositories/conversation-command-idempotency.repository"
import { ConversationParticipantRepository } from "@/lib/db/repositories/conversation-participant.repository"
import { ConversationRepository } from "@/lib/db/repositories/conversation.repository"
import { runConversationTransaction } from "@/lib/db/repositories/conversation-transaction"
import { MessageRepository } from "@/lib/db/repositories/message.repository"
import type { UploadRepositoryHandle } from "@/lib/db/repositories/upload.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { createPublicReadRepositoryContext } from "@/lib/db/repositories/public-read-context"
import { PublicServiceRepository } from "@/lib/db/repositories/public-service.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { validateAndNormalizeMessageBody } from "@/lib/domain/conversations/message-body"
import { computeParticipantSetHash } from "@/lib/domain/conversations/participant-set-hash"
import { projectConversationLastMessagePreview } from "@/lib/domain/conversations/safe-preview"
import {
  CONVERSATION_PARTICIPANT_SCHEMA_VERSION,
  CONVERSATION_SCHEMA_VERSION,
  MESSAGE_SCHEMA_VERSION,
  SERVICE_INQUIRY_CONTEXT_TYPE,
  type ConversationParticipantRecord,
  type ConversationRecord,
  type FrozenServiceInquiryContext,
  type MessageRecord,
} from "@/lib/domain/conversations/types"
import {
  decodeConversationCursor,
  decodeMessageCursor,
  encodeConversationCursor,
  encodeMessageCursor,
} from "@/lib/services/conversations/conversation-cursor"
import {
  mapConversationDetail,
  mapConversationSummary,
  mapMessageV1,
} from "@/lib/services/conversations/conversation-projection"
import { bindMessageAttachmentsInTransaction } from "@/lib/services/conversations/message-attachment-binding"
import { MESSAGE_ATTACHMENT_MAX_COUNT } from "@/lib/domain/conversations/types"

export const START_SERVICE_INQUIRY_OPERATION =
  "conversation.service_inquiry.start" as const
export const SEND_MESSAGE_OPERATION = "conversation.message.send" as const
export const READ_RECEIPT_OPERATION = "conversation.message.read" as const

export type ConversationFailureCode =
  | "AUTHORIZATION_DENIED"
  | "CONTACT_POLICY_BLOCKED"
  | "CONVERSATION_UNAVAILABLE"
  | "CURSOR_INVALID"
  | "DEPENDENCY_UNAVAILABLE"
  | "FEATURE_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "IDEMPOTENCY_OPERATION_IN_PROGRESS"
  | "INTERNAL_ERROR"
  | "LINK_SCHEME_BLOCKED"
  | "MESSAGE_REJECTED"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_STATE_INVALID"
  | "VALIDATION_FAILED"
  | "VERSION_CONFLICT"
  | "WRITE_OUTCOME_UNCERTAIN"

export type ConversationResult<T> =
  | Readonly<{ ok: true; value: T; idempotent?: boolean; statusCode?: number }>
  | Readonly<{ ok: false; code: ConversationFailureCode }>

export type ConversationApplicationDeps = Readonly<{
  client: MongoClient
  conversations: ConversationRepository
  participants: ConversationParticipantRepository
  messages: MessageRepository
  audit: ConversationAuditRepository
  outbox: ConversationRealtimeOutboxRepository
  idempotency: ConversationCommandIdempotencyRepository
  publicServices: PublicServiceRepository
  profiles: ProfileRepository
  uploads?: UploadRepositoryHandle
  managedOffers?: ManagedServiceOfferRepository
  now?: () => Date
  environment?: "production" | "development" | "test"
}>

function appEnvironment(
  deps: ConversationApplicationDeps
): "production" | "development" | "test" {
  return deps.environment ?? "production"
}

function nowFor(deps: ConversationApplicationDeps): Date {
  return deps.now?.() ?? new Date()
}

async function resolveDisplayName(
  ctx: RepositoryContext,
  deps: ConversationApplicationDeps,
  userId: InternalUserId,
  fallback: string
): Promise<string> {
  const profile = await deps.profiles.findByOwner(ctx, { ownerUserId: userId })
  return profile.ok && profile.value?.displayName
    ? profile.value.displayName
    : fallback
}

function buildFrozenContext(
  eligible: NonNullable<
    Extract<
      Awaited<
        ReturnType<PublicServiceRepository["findEligibleDetailByServiceId"]>
      >,
      { ok: true }
    >["value"]
  >,
  frozenAt: Date
): FrozenServiceInquiryContext {
  const snapshot = eligible.binding.snapshot.snapshot
  return Object.freeze({
    serviceId: eligible.binding.serviceId,
    publicationId: eligible.binding.publicationId,
    publicationRevision: snapshot.revision,
    title: snapshot.content.title,
    providerPublicHandle: snapshot.providerPublicSnapshot.publicHandle,
    providerDisplayLabel: snapshot.providerPublicSnapshot.displayLabel,
    frozenAt: frozenAt.toISOString(),
  })
}

export async function loadAuthorizedConversation(
  ctx: RepositoryContext,
  deps: ConversationApplicationDeps,
  conversationId: string
): Promise<
  ConversationResult<{
    conversation: ConversationRecord
    actorParticipant: ConversationParticipantRecord
    participants: readonly ConversationParticipantRecord[]
  }>
> {
  const actorParticipant =
    await deps.participants.findActiveByConversationAndUser(
      ctx,
      conversationId,
      ctx.actorUserId
    )
  if (!actorParticipant.ok) {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }
  if (!actorParticipant.value) {
    return { ok: false, code: "AUTHORIZATION_DENIED" }
  }
  const conversation = await deps.conversations.findById(ctx, conversationId)
  if (!conversation.ok) {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }
  if (!conversation.value) {
    return { ok: false, code: "AUTHORIZATION_DENIED" }
  }
  const participants = await deps.participants.findByConversation(
    ctx,
    conversationId
  )
  if (!participants.ok) {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }
  if (
    participants.value.length !== 2 ||
    participants.value.filter((participant) => participant.status === "active")
      .length !== 2
  ) {
    return { ok: false, code: "CONVERSATION_UNAVAILABLE" }
  }
  return {
    ok: true,
    value: {
      conversation: conversation.value,
      actorParticipant: actorParticipant.value,
      participants: participants.value,
    },
  }
}

/** Strict server-authored activity. The caller owns the surrounding commerce transaction. */
export async function appendManagedOfferActivity(
  ctx: TransactionalRepositoryContext,
  deps: ConversationApplicationDeps,
  input: Readonly<{
    conversation: ConversationRecord
    senderParticipant: ConversationParticipantRecord
    reference: ManagedOfferMessageReferenceV1
    idempotencyKeyDigest: string
  }>
) {
  const reference = managedOfferMessageReferenceSchema.parse(input.reference)
  const offer = await deps.managedOffers?.findOffer(
    ctx,
    reference.offerId,
    nowFor(deps)
  )
  if (
    !offer ||
    offer.state === "draft" ||
    offer.binding.conversationId !== input.conversation.conversationId ||
    offer.snapshotHash !== reference.snapshotHash ||
    offer.revision !== reference.revision ||
    input.senderParticipant.userId !== ctx.actorUserId
  )
    return repositoryFailure("FORBIDDEN", "Offer activity unavailable")
  return persistMessage(ctx, deps, {
    ...input,
    body: reference.action === "sent" ? "New offer" : "Offer updated",
    structuredReference: reference,
  })
}

async function projectAuthorizedMessage(
  ctx: RepositoryContext,
  deps: ConversationApplicationDeps,
  message: MessageRecord,
  sender: ConversationParticipantRecord
) {
  const ref = message.structuredReference
  if (!ref) return mapMessageV1(message, sender)
  const offer = await deps.managedOffers?.findOffer(
    ctx,
    ref.offerId,
    nowFor(deps)
  )
  const authorized =
    offer &&
    offer.state !== "draft" &&
    offer.binding.conversationId === message.conversationId &&
    offer.revision === ref.revision &&
    offer.snapshotHash === ref.snapshotHash
  return mapMessageV1(message, sender, authorized ? ref : undefined)
}

async function readCommandRecord(
  ctx: RepositoryContext,
  deps: ConversationApplicationDeps,
  operation: string,
  keyFingerprint: string,
  requestDigest: string
): Promise<ConversationResult<ConversationCommandIdempotencyRecord | null>> {
  const found = await deps.idempotency.findByScope(ctx, {
    actorUserId: ctx.actorUserId,
    operation,
    keyFingerprint,
  })
  if (!found.ok) return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  if (!found.value) return { ok: true, value: null }
  if (found.value.requestDigest !== requestDigest) {
    return { ok: false, code: "IDEMPOTENCY_CONFLICT" }
  }
  if (found.value.state !== "COMPLETED" || !found.value.safeResponseRef) {
    return { ok: false, code: "IDEMPOTENCY_OPERATION_IN_PROGRESS" }
  }
  return { ok: true, value: found.value }
}

async function replayStartedConversation(
  ctx: RepositoryContext,
  deps: ConversationApplicationDeps,
  record: ConversationCommandIdempotencyRecord
): Promise<ConversationResult<ConversationDetailV1>> {
  const safe = record.safeResponseRef
  if (!safe || safe.resultKind !== "conversation_started") {
    return { ok: false, code: "INTERNAL_ERROR" }
  }
  const loaded = await loadAuthorizedConversation(
    ctx,
    deps,
    safe.conversationId
  )
  if (!loaded.ok) return loaded
  return {
    ok: true,
    value: mapConversationDetail(
      loaded.value.conversation,
      loaded.value.participants,
      ctx.actorUserId
    ),
    idempotent: true,
    statusCode: safe.statusCode,
  }
}

async function persistMessage(
  ctx: TransactionalRepositoryContext,
  deps: ConversationApplicationDeps,
  input: Readonly<{
    conversation: ConversationRecord
    senderParticipant: ConversationParticipantRecord
    body: string
    attachmentUploadIds?: readonly string[]
    idempotencyKeyDigest: string
    structuredReference?: ManagedOfferMessageReferenceV1
  }>
): Promise<
  RepositoryResult<{
    message: MessageRecord
    conversation: ConversationRecord
    eventId: string
  }>
> {
  if (input.conversation.state !== "active") {
    return repositoryFailure("STATE_CONFLICT", "Conversation is not active")
  }
  const requestedAttachments = input.attachmentUploadIds ?? []
  if (requestedAttachments.length > MESSAGE_ATTACHMENT_MAX_COUNT) {
    return repositoryFailure("VALIDATION_FAILED", "Attachment count invalid")
  }
  if (requestedAttachments.length > 0 && !deps.uploads) {
    return repositoryFailure("FEATURE_INACTIVE", "Attachments unavailable")
  }
  const at = nowFor(deps)
  const sequence = input.conversation.nextMessageSequence
  const messageId = randomUUID()
  let attachmentUploadIds: readonly string[] = Object.freeze([])
  let attachmentReferenceIds: readonly string[] = Object.freeze([])
  let attachmentDisplay: MessageRecord["attachmentDisplay"] = Object.freeze([])
  if (requestedAttachments.length > 0) {
    const bound = await bindMessageAttachmentsInTransaction(
      ctx,
      deps.uploads!,
      {
        conversation: input.conversation,
        senderUserId: input.senderParticipant.userId,
        messageId,
        attachmentUploadIds: requestedAttachments,
        idempotencyKeyPrefix: input.idempotencyKeyDigest,
      }
    )
    if (!bound.ok) return bound
    attachmentUploadIds = bound.value.attachmentUploadIds
    attachmentReferenceIds = bound.value.attachmentReferenceIds
    attachmentDisplay = bound.value.attachmentDisplay
  }
  const message: MessageRecord = Object.freeze({
    ...(input.structuredReference
      ? {
          structuredReference: managedOfferMessageReferenceSchema.parse(
            input.structuredReference
          ),
        }
      : {}),
    messageId,
    conversationId: input.conversation.conversationId,
    schemaVersion: MESSAGE_SCHEMA_VERSION,
    sequence,
    senderUserId: input.senderParticipant.userId,
    body: input.body,
    attachmentUploadIds,
    attachmentReferenceIds,
    attachmentDisplay,
    state: "accepted",
    idempotencyKeyDigest: input.idempotencyKeyDigest,
    createdAt: at,
    editedAt: null,
    version: 1,
  })
  const hasAttachments = attachmentUploadIds.length > 0
  const updatedConversation = await deps.conversations.updateWithVersion(
    ctx,
    input.conversation.conversationId,
    input.conversation.version,
    {
      nextMessageSequence: sequence + 1,
      lastMessageSequence: sequence,
      lastMessagePreview: projectConversationLastMessagePreview(
        input.body,
        hasAttachments
      ),
      lastMessageAt: at,
      updatedAt: at,
      version: input.conversation.version + 1,
    }
  )
  if (!updatedConversation.ok) return updatedConversation
  const inserted = await deps.messages.insert(ctx, message)
  if (!inserted.ok) return inserted
  const senderActivity = await deps.participants.updateActivityAndUnread(
    ctx,
    input.senderParticipant.participantId,
    input.senderParticipant.version,
    {
      lastActivityAt: at,
      unreadCount: input.senderParticipant.unreadCount,
      version: input.senderParticipant.version + 1,
    }
  )
  if (!senderActivity.ok) return senderActivity
  const recipients = await deps.participants.incrementUnreadForOthers(
    ctx,
    input.conversation.conversationId,
    input.senderParticipant.userId,
    at
  )
  if (!recipients.ok) return recipients
  if (recipients.value !== 1) {
    return repositoryFailure(
      "STATE_CONFLICT",
      "Conversation recipient set invalid"
    )
  }
  const audit = await deps.audit.append(ctx, {
    actionCode: "message.created",
    conversationId: input.conversation.conversationId,
    targetMessageId: message.messageId,
    targetSequence: sequence,
    version: updatedConversation.value.version,
  })
  if (!audit.ok) return audit
  const outbox = await deps.outbox.insertIntent(ctx, {
    sourceEventId: audit.value.eventId,
    eventName: "message.created",
    conversationId: input.conversation.conversationId,
    messageId: message.messageId,
    sequence,
    aggregate: {
      type: "conversation",
      id: input.conversation.conversationId,
      version: updatedConversation.value.version,
    },
    actorUserId: ctx.actorUserId,
    requestId: ctx.requestId,
    correlationId: ctx.correlationId,
    createdAt: audit.value.createdAt,
    retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
  })
  if (!outbox.ok) return outbox
  return repositorySuccess({
    message,
    conversation: updatedConversation.value,
    eventId: audit.value.eventId,
  })
}

export async function startServiceInquiry(
  ctx: RepositoryContext,
  input: ConversationCreateRequestV1,
  keyFingerprint: string,
  deps: ConversationApplicationDeps
): Promise<ConversationResult<ConversationDetailV1>> {
  if (input.context.type !== SERVICE_INQUIRY_CONTEXT_TYPE) {
    return { ok: false, code: "VALIDATION_FAILED" }
  }
  const requestDigest = digestCanonicalRequest(input)
  const prior = await readCommandRecord(
    ctx,
    deps,
    START_SERVICE_INQUIRY_OPERATION,
    keyFingerprint,
    requestDigest
  )
  if (!prior.ok) return prior
  if (prior.value) return replayStartedConversation(ctx, deps, prior.value)

  let initialBody: string | null = null
  if (input.initialMessage !== undefined) {
    const validation = validateAndNormalizeMessageBody(
      input.initialMessage,
      appEnvironment(deps)
    )
    if (!validation.ok) {
      if (validation.code === "CONTACT_POLICY_BLOCKED") {
        return { ok: false, code: "CONTACT_POLICY_BLOCKED" }
      }
      if (validation.code === "LINK_SCHEME_BLOCKED") {
        return { ok: false, code: "LINK_SCHEME_BLOCKED" }
      }
      return { ok: false, code: "MESSAGE_REJECTED" }
    }
    initialBody = validation.normalizedBody
  }

  const epoch = 1
  const requesterDisplayName = await resolveDisplayName(
    ctx,
    deps,
    ctx.actorUserId,
    "Client"
  )

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const beforeAttempt = await readCommandRecord(
      ctx,
      deps,
      START_SERVICE_INQUIRY_OPERATION,
      keyFingerprint,
      requestDigest
    )
    if (!beforeAttempt.ok) {
      if (beforeAttempt.code === "IDEMPOTENCY_OPERATION_IN_PROGRESS") continue
      return beforeAttempt
    }
    if (beforeAttempt.value) {
      return replayStartedConversation(ctx, deps, beforeAttempt.value)
    }

    const candidateConversationId = randomUUID()
    const recordId = randomUUID()
    const at = nowFor(deps)
    const transaction = await runConversationTransaction(
      deps.client,
      ctx,
      async (txCtx) => {
        const eligible =
          await deps.publicServices.findEligibleDetailByServiceId(
            createPublicReadRepositoryContext({
              requestId: txCtx.requestId,
              correlationId: txCtx.correlationId,
              session: txCtx.session,
            }),
            input.context.id,
            at
          )
        if (!eligible.ok) return eligible
        if (!eligible.value) {
          return repositoryFailure("NOT_FOUND", "Service unavailable")
        }
        const providerUserId = parseInternalUserId(
          eligible.value.binding.ownerUserId
        )
        if (providerUserId === ctx.actorUserId) {
          return repositoryFailure("FORBIDDEN", "Service unavailable")
        }
        const participantSetHash = computeParticipantSetHash([
          ctx.actorUserId,
          providerUserId,
        ])
        const frozenContext = buildFrozenContext(eligible.value, at)
        const canonical =
          await deps.conversations.findActiveByContextAndParticipants(txCtx, {
            contextType: SERVICE_INQUIRY_CONTEXT_TYPE,
            contextId: input.context.id,
            participantSetHash,
            epoch,
          })
        if (!canonical.ok) return canonical
        const conversationId =
          canonical.value?.conversationId ?? candidateConversationId
        const claim = await deps.idempotency.claim(txCtx, {
          recordId,
          actorUserId: ctx.actorUserId,
          operation: START_SERVICE_INQUIRY_OPERATION,
          keyFingerprint,
          requestDigest,
          resourceId: conversationId,
        })
        if (!claim.ok) return claim

        if (canonical.value) {
          const actor = await deps.participants.findActiveByConversationAndUser(
            txCtx,
            conversationId,
            ctx.actorUserId
          )
          if (!actor.ok) return actor
          if (!actor.value) {
            return repositoryFailure("FORBIDDEN", "Conversation unavailable")
          }
          const completed = await deps.idempotency.complete(
            txCtx,
            claim.value,
            {
              resultKind: "conversation_started",
              conversationId,
              version: canonical.value.version,
              statusCode: 201,
            }
          )
          if (!completed.ok) return completed
          return repositorySuccess(conversationId)
        }

        const conversation: ConversationRecord = Object.freeze({
          conversationId,
          schemaVersion: CONVERSATION_SCHEMA_VERSION,
          contextType: SERVICE_INQUIRY_CONTEXT_TYPE,
          contextId: input.context.id,
          contextPublicationId: frozenContext.publicationId,
          contextPublicationRevision: frozenContext.publicationRevision,
          frozenContext,
          participantSetHash,
          state: "active",
          epoch,
          nextMessageSequence: 1,
          lastMessageSequence: 0,
          lastMessagePreview: null,
          lastMessageAt: null,
          createdAt: at,
          updatedAt: at,
          version: 1,
        })
        const requester: ConversationParticipantRecord = Object.freeze({
          participantId: randomUUID(),
          conversationId,
          schemaVersion: CONVERSATION_PARTICIPANT_SCHEMA_VERSION,
          userId: ctx.actorUserId,
          role: "requester",
          status: "active",
          displayName: requesterDisplayName,
          avatarUrl: null,
          joinedAt: at,
          lastActivityAt: at,
          lastReadSequence: 0,
          unreadCount: 0,
          version: 1,
        })
        const provider: ConversationParticipantRecord = Object.freeze({
          participantId: randomUUID(),
          conversationId,
          schemaVersion: CONVERSATION_PARTICIPANT_SCHEMA_VERSION,
          userId: providerUserId,
          role: "provider",
          status: "active",
          displayName: frozenContext.providerDisplayLabel,
          avatarUrl: null,
          joinedAt: at,
          lastActivityAt: at,
          lastReadSequence: 0,
          unreadCount: 0,
          version: 1,
        })
        const insertedConversation = await deps.conversations.insert(
          txCtx,
          conversation
        )
        if (!insertedConversation.ok) return insertedConversation
        const insertedParticipants = await deps.participants.insertMany(txCtx, [
          requester,
          provider,
        ])
        if (!insertedParticipants.ok) return insertedParticipants
        const createdAudit = await deps.audit.append(txCtx, {
          actionCode: "conversation.created",
          conversationId,
          version: 1,
        })
        if (!createdAudit.ok) return createdAudit

        let finalConversation = conversation
        if (initialBody) {
          const firstMessage = await persistMessage(txCtx, deps, {
            conversation,
            senderParticipant: requester,
            body: initialBody,
            idempotencyKeyDigest: digestCanonicalRequest({
              operation: "conversation.initial_message",
              conversationId,
              clientEventId: input.clientEventId,
            }),
          })
          if (!firstMessage.ok) return firstMessage
          finalConversation = firstMessage.value.conversation
        }
        const completed = await deps.idempotency.complete(txCtx, claim.value, {
          resultKind: "conversation_started",
          conversationId,
          version: finalConversation.version,
          statusCode: 201,
        })
        if (!completed.ok) return completed
        return repositorySuccess(conversationId)
      }
    )

    if (!transaction.ok) {
      if (
        transaction.failure?.code === "STATE_CONFLICT" ||
        transaction.failure?.code === "VERSION_CONFLICT"
      ) {
        continue
      }
      if (transaction.failure?.code === "FORBIDDEN") {
        return { ok: false, code: "AUTHORIZATION_DENIED" }
      }
      if (transaction.failure?.code === "NOT_FOUND") {
        return { ok: false, code: "RESOURCE_NOT_FOUND" }
      }
      if (transaction.failure?.code === "UNAVAILABLE") {
        return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
      }
      if (transaction.code === "UNKNOWN_COMMIT_RESULT") {
        return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
      }
      return { ok: false, code: "INTERNAL_ERROR" }
    }
    const loaded = await loadAuthorizedConversation(
      ctx,
      deps,
      transaction.value
    )
    if (!loaded.ok) return loaded
    return {
      ok: true,
      value: mapConversationDetail(
        loaded.value.conversation,
        loaded.value.participants,
        ctx.actorUserId
      ),
      statusCode: 201,
    }
  }
  const finalRecord = await readCommandRecord(
    ctx,
    deps,
    START_SERVICE_INQUIRY_OPERATION,
    keyFingerprint,
    requestDigest
  )
  if (finalRecord.ok && finalRecord.value) {
    return replayStartedConversation(ctx, deps, finalRecord.value)
  }
  return finalRecord.ok
    ? { ok: false, code: "IDEMPOTENCY_OPERATION_IN_PROGRESS" }
    : finalRecord
}

function messageAckFromRecord(
  record: ConversationCommandIdempotencyRecord
): ConversationResult<MessageAckV1> {
  const safe = record.safeResponseRef
  if (!safe || safe.resultKind !== "message_created") {
    return { ok: false, code: "INTERNAL_ERROR" }
  }
  return {
    ok: true,
    value: Object.freeze({
      clientEventId: safe.clientEventId,
      messageId: safe.messageId,
      conversationId: safe.conversationId,
      eventId: safe.eventId,
      committedAt: safe.committedAt,
      version: safe.version,
      replayed: true,
    }),
    idempotent: true,
    statusCode: safe.statusCode,
  }
}

export async function sendMessage(
  ctx: RepositoryContext,
  input: MessageCreateRequestV1,
  keyFingerprint: string,
  deps: ConversationApplicationDeps
): Promise<ConversationResult<MessageAckV1>> {
  const attachmentUploadIds = Object.freeze(
    [...(input.attachmentUploadIds ?? [])].map((value) => value.toLowerCase())
  )
  const validation = validateAndNormalizeMessageBody(
    input.body,
    appEnvironment(deps),
    { allowEmpty: attachmentUploadIds.length > 0 }
  )
  if (!validation.ok) {
    if (validation.code === "CONTACT_POLICY_BLOCKED") {
      return { ok: false, code: "CONTACT_POLICY_BLOCKED" }
    }
    if (validation.code === "LINK_SCHEME_BLOCKED") {
      return { ok: false, code: "LINK_SCHEME_BLOCKED" }
    }
    return { ok: false, code: "MESSAGE_REJECTED" }
  }
  const authorized = await loadAuthorizedConversation(
    ctx,
    deps,
    input.conversationId
  )
  if (!authorized.ok) return authorized
  const requestDigest = digestCanonicalRequest({
    conversationId: input.conversationId,
    clientEventId: input.clientEventId,
    expectedConversationVersion: input.expectedConversationVersion,
    body: validation.normalizedBody,
    ...(attachmentUploadIds.length > 0 ? { attachmentUploadIds } : {}),
  })
  const prior = await readCommandRecord(
    ctx,
    deps,
    SEND_MESSAGE_OPERATION,
    keyFingerprint,
    requestDigest
  )
  if (!prior.ok) return prior
  if (prior.value) return messageAckFromRecord(prior.value)

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const recordId = randomUUID()
    const transaction = await runConversationTransaction(
      deps.client,
      ctx,
      async (txCtx) => {
        const participant =
          await deps.participants.findActiveByConversationAndUser(
            txCtx,
            input.conversationId,
            ctx.actorUserId
          )
        if (!participant.ok) return participant
        if (!participant.value) {
          return repositoryFailure("FORBIDDEN", "Conversation unavailable")
        }
        const claim = await deps.idempotency.claim(txCtx, {
          recordId,
          actorUserId: ctx.actorUserId,
          operation: SEND_MESSAGE_OPERATION,
          keyFingerprint,
          requestDigest,
          resourceId: input.conversationId,
        })
        if (!claim.ok) return claim
        const conversation = await deps.conversations.findById(
          txCtx,
          input.conversationId
        )
        if (!conversation.ok) return conversation
        if (!conversation.value) {
          return repositoryFailure("FORBIDDEN", "Conversation unavailable")
        }
        if (conversation.value.state !== "active") {
          return repositoryFailure(
            "FEATURE_INACTIVE",
            "Conversation unavailable"
          )
        }
        if (conversation.value.version !== input.expectedConversationVersion) {
          return repositoryFailure(
            "VERSION_CONFLICT",
            "Conversation version conflict"
          )
        }
        const persisted = await persistMessage(txCtx, deps, {
          conversation: conversation.value,
          senderParticipant: participant.value,
          body: validation.normalizedBody,
          attachmentUploadIds,
          idempotencyKeyDigest: keyFingerprint,
        })
        if (!persisted.ok) return persisted
        const safe = Object.freeze({
          resultKind: "message_created" as const,
          clientEventId: input.clientEventId,
          messageId: persisted.value.message.messageId,
          conversationId: input.conversationId,
          eventId: persisted.value.eventId,
          committedAt: persisted.value.message.createdAt.toISOString(),
          version: persisted.value.conversation.version,
          statusCode: 201 as const,
        })
        const completed = await deps.idempotency.complete(
          txCtx,
          claim.value,
          safe
        )
        if (!completed.ok) return completed
        return repositorySuccess(safe)
      }
    )
    if (!transaction.ok) {
      if (transaction.failure?.code === "STATE_CONFLICT") {
        const replay = await readCommandRecord(
          ctx,
          deps,
          SEND_MESSAGE_OPERATION,
          keyFingerprint,
          requestDigest
        )
        if (replay.ok && replay.value) return messageAckFromRecord(replay.value)
        if (!replay.ok && replay.code !== "IDEMPOTENCY_OPERATION_IN_PROGRESS") {
          return replay
        }
        continue
      }
      if (transaction.failure?.code === "VERSION_CONFLICT") {
        return { ok: false, code: "VERSION_CONFLICT" }
      }
      if (transaction.failure?.code === "FORBIDDEN") {
        return { ok: false, code: "AUTHORIZATION_DENIED" }
      }
      if (transaction.failure?.code === "FEATURE_INACTIVE") {
        return { ok: false, code: "CONVERSATION_UNAVAILABLE" }
      }
      if (transaction.failure?.code === "UNAVAILABLE") {
        return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
      }
      if (transaction.code === "UNKNOWN_COMMIT_RESULT") {
        return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
      }
      return { ok: false, code: "INTERNAL_ERROR" }
    }
    return {
      ok: true,
      value: Object.freeze({
        clientEventId: transaction.value.clientEventId,
        messageId: transaction.value.messageId,
        conversationId: transaction.value.conversationId,
        eventId: transaction.value.eventId,
        committedAt: transaction.value.committedAt,
        version: transaction.value.version,
        replayed: false,
      }),
      statusCode: 201,
    }
  }
  return { ok: false, code: "IDEMPOTENCY_OPERATION_IN_PROGRESS" }
}

/** Reconstruct only current participant-visible DTOs from committed source truth. */
export async function projectConversationRealtimeEvent(
  ctx: RepositoryContext,
  claim: ConversationRealtimeOutboxDocument,
  deps: ConversationApplicationDeps
): Promise<ConversationResult<RealtimeEventV1>> {
  const pointer = claim.event.payload
  const loaded = await loadAuthorizedConversation(
    ctx,
    deps,
    pointer.conversationId
  )
  if (!loaded.ok) return loaded
  const source = await deps.audit.matchesRealtimeSource(ctx, {
    eventId: claim.sourceEventId,
    actionCode: claim.event.name,
    conversationId: pointer.conversationId,
    actorUserId: claim.event.actor.id,
    messageId: pointer.messageId,
    sequence: pointer.sequence,
    version: claim.event.aggregate.version,
    createdAt: claim.createdAt,
  })
  const message = await deps.messages.findByIdForConversation(
    ctx,
    pointer.conversationId,
    pointer.messageId
  )
  if (!message.ok) return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  if (!source || !message.value || message.value.sequence !== pointer.sequence)
    return { ok: false, code: "CONVERSATION_UNAVAILABLE" }
  const actor = loaded.value.participants.find(
    (row) => row.userId === claim.event.actor.id
  )
  if (!actor) return { ok: false, code: "CONVERSATION_UNAVAILABLE" }
  const base = {
    eventId: claim.sourceEventId,
    conversationId: pointer.conversationId,
    resourceVersion: claim.event.aggregate.version,
    serverTime: claim.event.occurredAt,
  }
  if (claim.event.name === "message.created") {
    if (
      message.value.senderUserId !== actor.userId ||
      loaded.value.conversation.version < claim.event.aggregate.version
    )
      return { ok: false, code: "CONVERSATION_UNAVAILABLE" }
    const projection = {
      ...base,
      name: "message.created.v1",
      versionScope: "conversation",
      message: await projectAuthorizedMessage(ctx, deps, message.value, actor),
    }
    if (
      Buffer.byteLength(projection.message.body) > 8192 ||
      Buffer.byteLength(JSON.stringify(projection)) > 16_384
    )
      throw new RangeError("SOCKET_PROJECTION_BOUNDED")
    return { ok: true, value: realtimeEventSchema.parse(projection) }
  }
  if (
    actor.participantId !== claim.event.aggregate.id ||
    actor.version < claim.event.aggregate.version ||
    actor.lastReadSequence < pointer.sequence
  )
    return { ok: false, code: "CONVERSATION_UNAVAILABLE" }
  return {
    ok: true,
    value: realtimeEventSchema.parse({
      ...base,
      name: "message.read.v1",
      versionScope: "reader",
      reader: {
        role: actor.role,
        displayName: actor.displayName,
        avatarUrl: actor.avatarUrl,
      },
      throughMessageId: pointer.messageId,
      throughSequence: pointer.sequence,
    }),
  }
}

export async function listConversations(
  ctx: RepositoryContext,
  query: Readonly<{ cursor: string | null; limit: number | null }>,
  deps: ConversationApplicationDeps
): Promise<ConversationResult<ConversationPageV1>> {
  const limit = Math.min(
    query.limit ?? CONVERSATION_LIST_DEFAULT_LIMIT,
    CONVERSATION_LIST_MAX_LIMIT
  )
  let cursor = null
  if (query.cursor) {
    try {
      cursor = decodeConversationCursor(query.cursor)
    } catch {
      return { ok: false, code: "CURSOR_INVALID" }
    }
  }
  const inbox = await deps.participants.listInbox(ctx, ctx.actorUserId, {
    limit,
    cursor,
  })
  if (!inbox.ok) return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  const summaries: ConversationSummaryV1[] = []
  for (const row of inbox.value.items) {
    const conversation = await deps.conversations.findById(
      ctx,
      row.conversationId
    )
    if (!conversation.ok || !conversation.value) continue
    const participants = await deps.participants.findByConversation(
      ctx,
      row.conversationId
    )
    if (!participants.ok || participants.value.length !== 2) continue
    const other = participants.value.find(
      (participant) => participant.userId !== ctx.actorUserId
    )
    if (!other) continue
    summaries.push(mapConversationSummary(conversation.value, row, other))
  }
  return {
    ok: true,
    value: Object.freeze({
      items: Object.freeze(summaries),
      nextCursor: inbox.value.nextCursor
        ? encodeConversationCursor(inbox.value.nextCursor)
        : null,
      hasMore: inbox.value.hasMore,
    } as ConversationPageV1 & { nextCursor: string | null; hasMore: boolean }),
  }
}

export async function getConversationDetail(
  ctx: RepositoryContext,
  conversationId: string,
  deps: ConversationApplicationDeps
): Promise<ConversationResult<ConversationDetailV1>> {
  const loaded = await loadAuthorizedConversation(ctx, deps, conversationId)
  if (!loaded.ok) return loaded
  return {
    ok: true,
    value: mapConversationDetail(
      loaded.value.conversation,
      loaded.value.participants,
      ctx.actorUserId
    ),
  }
}

export async function listMessages(
  ctx: RepositoryContext,
  query: Readonly<{
    conversationId: string
    cursor: string | null
    limit: number | null
  }>,
  deps: ConversationApplicationDeps
): Promise<
  ConversationResult<
    MessagePageV1 & { nextCursor: string | null; hasMore: boolean }
  >
> {
  const loaded = await loadAuthorizedConversation(
    ctx,
    deps,
    query.conversationId
  )
  if (!loaded.ok) return loaded
  const limit = Math.min(
    query.limit ?? MESSAGE_LIST_DEFAULT_LIMIT,
    MESSAGE_LIST_MAX_LIMIT
  )
  let cursor = null
  if (query.cursor) {
    try {
      cursor = decodeMessageCursor(query.cursor)
    } catch {
      return { ok: false, code: "CURSOR_INVALID" }
    }
  }
  const page = await deps.messages.listByConversation(
    ctx,
    query.conversationId,
    {
      limit,
      cursor,
    }
  )
  if (!page.ok) return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  const participantByUserId = new Map(
    loaded.value.participants.map((participant) => [
      participant.userId,
      participant,
    ])
  )
  const items = []
  for (const message of page.value.items) {
    const sender = participantByUserId.get(message.senderUserId)
    if (!sender) throw new TypeError("Sender participant missing")
    items.push(await projectAuthorizedMessage(ctx, deps, message, sender))
  }
  return {
    ok: true,
    value: Object.freeze({
      items: Object.freeze(items),
      nextCursor: page.value.nextCursor
        ? encodeMessageCursor(page.value.nextCursor)
        : null,
      hasMore: page.value.hasMore,
    }),
  }
}

function readReceiptFromRecord(
  record: ConversationCommandIdempotencyRecord
): ConversationResult<ReadReceiptResultV1> {
  const safe = record.safeResponseRef
  if (!safe || safe.resultKind !== "read_receipt_advanced") {
    return { ok: false, code: "INTERNAL_ERROR" }
  }
  return {
    ok: true,
    value: Object.freeze({
      clientEventId: safe.clientEventId,
      conversationId: safe.conversationId,
      throughMessageId: safe.throughMessageId,
      throughSequence: safe.throughSequence,
      unreadCount: safe.unreadCount,
      version: safe.version,
      replayed: true,
    }),
    idempotent: true,
    statusCode: safe.statusCode,
  }
}

export async function advanceReadReceipt(
  ctx: RepositoryContext,
  input: ReadReceiptCommandV1,
  keyFingerprint: string,
  deps: ConversationApplicationDeps
): Promise<ConversationResult<ReadReceiptResultV1>> {
  const authorized = await loadAuthorizedConversation(
    ctx,
    deps,
    input.conversationId
  )
  if (!authorized.ok) return authorized
  const requestDigest = digestCanonicalRequest(input)
  const prior = await readCommandRecord(
    ctx,
    deps,
    READ_RECEIPT_OPERATION,
    keyFingerprint,
    requestDigest
  )
  if (!prior.ok) return prior
  if (prior.value) return readReceiptFromRecord(prior.value)

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const recordId = randomUUID()
    const transaction = await runConversationTransaction(
      deps.client,
      ctx,
      async (txCtx) => {
        const participant =
          await deps.participants.findActiveByConversationAndUser(
            txCtx,
            input.conversationId,
            ctx.actorUserId
          )
        if (!participant.ok) return participant
        if (!participant.value) {
          return repositoryFailure("FORBIDDEN", "Conversation unavailable")
        }
        const claim = await deps.idempotency.claim(txCtx, {
          recordId,
          actorUserId: ctx.actorUserId,
          operation: READ_RECEIPT_OPERATION,
          keyFingerprint,
          requestDigest,
          resourceId: input.throughMessageId,
        })
        if (!claim.ok) return claim
        const conversation = await deps.conversations.findById(
          txCtx,
          input.conversationId
        )
        if (!conversation.ok) return conversation
        if (!conversation.value) {
          return repositoryFailure("FORBIDDEN", "Conversation unavailable")
        }
        const message = await deps.messages.findByIdForConversation(
          txCtx,
          input.conversationId,
          input.throughMessageId
        )
        if (!message.ok) return message
        if (!message.value) {
          return repositoryFailure("NOT_FOUND", "Message unavailable")
        }

        let updatedParticipant = participant.value
        if (message.value.sequence > participant.value.lastReadSequence) {
          const incoming = await deps.messages.countIncomingBetween(txCtx, {
            conversationId: input.conversationId,
            recipientUserId: ctx.actorUserId,
            afterSequence: participant.value.lastReadSequence,
            throughSequence: message.value.sequence,
          })
          if (!incoming.ok) return incoming
          const advanced = await deps.participants.advanceReadSequence(
            txCtx,
            participant.value.participantId,
            participant.value.version,
            {
              lastReadSequence: message.value.sequence,
              unreadCount: Math.max(
                0,
                participant.value.unreadCount - incoming.value
              ),
              version: participant.value.version + 1,
            }
          )
          if (!advanced.ok) return advanced
          updatedParticipant = advanced.value
          const audit = await deps.audit.append(txCtx, {
            actionCode: "message.read",
            conversationId: input.conversationId,
            targetMessageId: input.throughMessageId,
            targetSequence: message.value.sequence,
            version: advanced.value.version,
          })
          if (!audit.ok) return audit
          const outbox = await deps.outbox.insertIntent(txCtx, {
            sourceEventId: audit.value.eventId,
            eventName: "message.read",
            conversationId: input.conversationId,
            messageId: input.throughMessageId,
            sequence: message.value.sequence,
            aggregate: {
              type: "conversation_participant",
              id: advanced.value.participantId,
              version: advanced.value.version,
            },
            actorUserId: ctx.actorUserId,
            requestId: ctx.requestId,
            correlationId: ctx.correlationId,
            createdAt: audit.value.createdAt,
            retentionPolicyVersion:
              CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
          })
          if (!outbox.ok) return outbox
        }
        const safe = Object.freeze({
          resultKind: "read_receipt_advanced" as const,
          clientEventId: input.clientEventId,
          conversationId: input.conversationId,
          throughMessageId: input.throughMessageId,
          throughSequence: message.value.sequence,
          unreadCount: updatedParticipant.unreadCount,
          version: updatedParticipant.version,
          statusCode: 200 as const,
        })
        const completed = await deps.idempotency.complete(
          txCtx,
          claim.value,
          safe
        )
        if (!completed.ok) return completed
        return repositorySuccess(safe)
      }
    )
    if (!transaction.ok) {
      if (
        transaction.failure?.code === "STATE_CONFLICT" ||
        transaction.failure?.code === "VERSION_CONFLICT"
      ) {
        const replay = await readCommandRecord(
          ctx,
          deps,
          READ_RECEIPT_OPERATION,
          keyFingerprint,
          requestDigest
        )
        if (replay.ok && replay.value)
          return readReceiptFromRecord(replay.value)
        if (!replay.ok && replay.code !== "IDEMPOTENCY_OPERATION_IN_PROGRESS") {
          return replay
        }
        continue
      }
      if (transaction.failure?.code === "FORBIDDEN") {
        return { ok: false, code: "AUTHORIZATION_DENIED" }
      }
      if (transaction.failure?.code === "NOT_FOUND") {
        return { ok: false, code: "RESOURCE_NOT_FOUND" }
      }
      if (transaction.failure?.code === "UNAVAILABLE") {
        return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
      }
      if (transaction.code === "UNKNOWN_COMMIT_RESULT") {
        return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
      }
      return { ok: false, code: "INTERNAL_ERROR" }
    }
    return {
      ok: true,
      value: Object.freeze({
        clientEventId: transaction.value.clientEventId,
        conversationId: transaction.value.conversationId,
        throughMessageId: transaction.value.throughMessageId,
        throughSequence: transaction.value.throughSequence,
        unreadCount: transaction.value.unreadCount,
        version: transaction.value.version,
        replayed: false,
      }),
    }
  }
  return { ok: false, code: "IDEMPOTENCY_OPERATION_IN_PROGRESS" }
}
