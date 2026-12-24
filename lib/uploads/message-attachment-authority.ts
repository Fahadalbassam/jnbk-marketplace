import "server-only"

import { randomUUID } from "node:crypto"

import type { Db, MongoClient } from "mongodb"
import { z } from "zod"

import type { InternalUserId } from "@/lib/db/object-id"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  createUploadRepository,
  type UploadRepositoryHandle,
  type UploadRepositoryRuntimeBoundary,
} from "@/lib/db/repositories/upload.repository"
import { ConversationParticipantRepository } from "@/lib/db/repositories/conversation-participant.repository"
import { ConversationRepository } from "@/lib/db/repositories/conversation.repository"
import { connectMongo } from "@/lib/db/client"
import {
  digestObjectManifest,
  digestUploadIdempotencyKey,
  digestUploadSourceBindCommand,
} from "@/lib/uploads/canonical"
import type { UploadObjectManifest } from "@/lib/uploads/contracts"
import {
  createUploadCoordinator,
  type UploadCoordinator,
} from "@/lib/uploads/coordinator"
import { resolveConversationMessageParent } from "@/lib/uploads/conversation-message-parent-authority"
import {
  filenameMatchesMessageAttachmentMime,
  isMessageAttachmentAllowedDeclaredMime,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
} from "@/lib/uploads/message-attachment-policy"
import { createMessageAttachmentTestAuthority } from "@/lib/uploads/message-attachment-test-authority"
import type { UploadRuntimeAuthority } from "@/lib/uploads/runtime-boundary"
import {
  findFakeUploadCompletion,
  findFakeUploadTransfer,
  issueFakeUploadTransferCapability,
  markFakeUploadCompleted,
  toUploadTransferOwnerDto,
  type FakeUploadTransferStore,
} from "@/lib/uploads/transfer"
import {
  normalizeUploadFilename,
  parseUploadIntentClientInput,
} from "@/lib/uploads/input"
import type { UploadTransferOwnerDto } from "@/lib/uploads/transfer"

export type MessageAttachmentUploadFailureCode =
  | "FEATURE_UNAVAILABLE"
  | "VALIDATION_FAILED"
  | "AUTHORIZATION_DENIED"
  | "RESOURCE_NOT_FOUND"
  | "VERSION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "DEPENDENCY_UNAVAILABLE"
  | "INTERNAL_ERROR"

export type MessageAttachmentUploadResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: MessageAttachmentUploadFailureCode }>

export type CreateMessageAttachmentIntentRequest = Readonly<{
  parent: Readonly<{ type: "conversation_message"; id: string }>
  purpose: "message_attachment"
  filename: string
  declaredMimeType: string
  declaredSizeBytes: number
  declaredSha256?: string
}>

export type CreateMessageAttachmentIntentResponse = Readonly<{
  uploadId: string
  state: "INTENT_CREATED"
  expiresAt: string
  transfer: UploadTransferOwnerDto
}>

export type CompleteMessageAttachmentUploadRequest = Readonly<{
  expectedUploadVersion: number
}>

export type MessageAttachmentUploadAuthContext = Readonly<{
  principal: Readonly<{ userId: InternalUserId }>
  repositoryContext: RepositoryContext
  config: Readonly<{ mongodb: Readonly<{ dbName: string }> }>
}>

export type MessageAttachmentUploadRuntime = Readonly<{
  enabled: boolean
  coordinator: UploadCoordinator
  uploads: UploadRepositoryHandle
  transferStore: FakeUploadTransferStore
}>

export type MessageAttachmentUploadRuntimeDependencies = Readonly<{
  client?: MongoClient
  db?: Db
  testOnlyEnabled?: true
  transferStore?: FakeUploadTransferStore
}>

const createIntentSchema = z
  .object({
    parent: z
      .object({
        type: z.literal("conversation_message"),
        id: z.string().uuid(),
      })
      .strict(),
    purpose: z.literal("message_attachment"),
    filename: z.string().min(1).max(255),
    declaredMimeType: z.string().min(1).max(128),
    declaredSizeBytes: z
      .number()
      .int()
      .positive()
      .max(MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES),
    declaredSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/u)
      .optional(),
  })
  .strict()

export function loadMessageAttachmentUploadRuntime(
  auth: MessageAttachmentUploadAuthContext,
  dependencies?: MessageAttachmentUploadRuntimeDependencies
): Promise<MessageAttachmentUploadRuntime>
export function loadMessageAttachmentUploadRuntime(
  auth: Pick<MessageAttachmentUploadAuthContext, "config">,
  dependencies?: MessageAttachmentUploadRuntimeDependencies
): Promise<MessageAttachmentUploadRuntime>
export async function loadMessageAttachmentUploadRuntime(
  auth: Pick<MessageAttachmentUploadAuthContext, "config">,
  dependencies: MessageAttachmentUploadRuntimeDependencies = {}
): Promise<MessageAttachmentUploadRuntime> {
  const client = dependencies.client ?? (await connectMongo())
  const db = dependencies.db ?? client.db(auth.config.mongodb.dbName)
  const conversationRepository = new ConversationRepository({ db })
  const participantRepository = new ConversationParticipantRepository({ db })
  const enabled =
    process.env.NODE_ENV !== "production" &&
    process.env.APP_ENV === "test" &&
    dependencies.testOnlyEnabled === true &&
    dependencies.client !== undefined &&
    dependencies.db !== undefined &&
    dependencies.transferStore !== undefined
  const transferStore = dependencies.transferStore ?? new Map()

  const resolveRuntime = async (
    actorUserId: InternalUserId,
    conversationId: string,
    context: RepositoryContext
  ): Promise<UploadRuntimeAuthority | null> => {
    if (!enabled) return null
    const { purposePolicy, retentionPolicy, evidenceRetentionPolicy } =
      createMessageAttachmentTestAuthority()
    const participant =
      await participantRepository.findActiveByConversationAndUser(
        context,
        conversationId,
        actorUserId
      )
    if (!participant.ok || !participant.value) return null
    const conversation = await conversationRepository.findById(
      context,
      conversationId
    )
    if (!conversation.ok || !conversation.value) return null
    if (conversation.value.state !== "active") return null
    const parent = resolveConversationMessageParent({
      conversationId: conversation.value.conversationId,
      participantSetHash: conversation.value.participantSetHash,
      epoch: conversation.value.epoch,
      ownerUserId: actorUserId,
      actorUserId,
      relationship: "OWNER",
    })
    return Object.freeze({
      purposePolicy,
      retentionPolicy,
      evidenceRetentionPolicy,
      parent,
    })
  }

  const runtimeBoundary: UploadRepositoryRuntimeBoundary = Object.freeze({
    resolveRuntime: async (request) => {
      if (
        request.purpose !== "message_attachment" ||
        request.parent.parentType !== "conversation_message"
      ) {
        return null
      }
      return resolveRuntime(
        request.context.actorUserId,
        request.parent.parentId,
        request.context
      )
    },
    fenceRuntime: async (runtime, _boundary, context) => {
      const current = await resolveRuntime(
        runtime.parent.actorUserId,
        runtime.parent.parentId,
        context
      )
      return Boolean(
        current &&
        current.parent.actorUserId === context.actorUserId &&
        current.parent.parentId === runtime.parent.parentId &&
        current.parent.parentVersion === runtime.parent.parentVersion &&
        current.parent.authorityDigest === runtime.parent.authorityDigest &&
        current.purposePolicy.policyDigest ===
          runtime.purposePolicy.policyDigest &&
        current.retentionPolicy.policyDigest ===
          runtime.retentionPolicy.policyDigest &&
        current.evidenceRetentionPolicy.policyDigest ===
          runtime.evidenceRetentionPolicy.policyDigest
      )
    },
    resolveVerifiedSource: async (upload, bindingOperationId, context) => {
      if (!enabled || upload.ownerUserId !== context.actorUserId) return null
      const completion = findFakeUploadCompletion({
        store: transferStore,
        uploadId: upload.uploadId,
        ownerUserId: upload.ownerUserId,
      })
      if (!completion || completion.capabilityId !== bindingOperationId) {
        return null
      }
      const facts: Omit<UploadObjectManifest, "manifestDigest"> = Object.freeze(
        {
          schemaVersion: 1,
          manifestId: randomUUID(),
          storageProvider: "TEST_FAKE",
          bucketCode: "quarantine",
          objectKey: completion.proof.objectKey,
          objectVersion: completion.proof.objectVersion,
          checksumAlgorithm: "sha256",
          checksumDigest: completion.proof.checksumDigest,
          actualSizeBytes: completion.proof.actualSizeBytes,
          detectedMimeType: completion.proof.detectedMimeType,
          bindingPolicyId: "message-attachment-source-bind-v1",
          bindingPolicyVersion: "v1",
          boundAtIso: new Date().toISOString(),
        }
      )
      return Object.freeze({
        bindingOperationId,
        manifest: Object.freeze({
          ...facts,
          manifestDigest: digestObjectManifest(facts),
        }),
      })
    },
  })
  const coordinator = createUploadCoordinator({
    client,
    db,
    runtimeBoundary,
  })
  const uploads = createUploadRepository({ db, runtimeBoundary })

  return Object.freeze({
    enabled,
    coordinator,
    uploads,
    transferStore,
  })
}

export function parseCreateMessageAttachmentIntentBody(
  value: unknown
): MessageAttachmentUploadResult<CreateMessageAttachmentIntentRequest> {
  const parsed = createIntentSchema.safeParse(value)
  if (!parsed.success) {
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  if (
    !isMessageAttachmentAllowedDeclaredMime(
      parsed.data.declaredMimeType.toLowerCase()
    ) ||
    !filenameMatchesMessageAttachmentMime(
      parsed.data.filename,
      parsed.data.declaredMimeType.toLowerCase()
    )
  ) {
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  try {
    normalizeUploadFilename(parsed.data.filename)
  } catch {
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  return Object.freeze({ ok: true, value: parsed.data })
}

export async function createMessageAttachmentUploadIntent(
  input: Readonly<{
    auth: MessageAttachmentUploadAuthContext
    runtime: MessageAttachmentUploadRuntime
    body: CreateMessageAttachmentIntentRequest
    idempotencyKey: string
  }>
): Promise<
  MessageAttachmentUploadResult<CreateMessageAttachmentIntentResponse>
> {
  if (!input.runtime.enabled) {
    return Object.freeze({ ok: false, code: "FEATURE_UNAVAILABLE" })
  }
  if (
    input.auth.principal.userId !== input.auth.repositoryContext.actorUserId
  ) {
    return Object.freeze({ ok: false, code: "AUTHORIZATION_DENIED" })
  }
  const validatedBody = parseCreateMessageAttachmentIntentBody(input.body)
  if (!validatedBody.ok) {
    return validatedBody
  }
  const context = input.auth.repositoryContext
  const parsed = parseUploadIntentClientInput({
    purpose: "message_attachment",
    parentType: "conversation_message",
    parentId: validatedBody.value.parent.id,
    filename: validatedBody.value.filename,
    declaredMimeType: validatedBody.value.declaredMimeType,
    declaredSizeBytes: validatedBody.value.declaredSizeBytes,
    declaredSha256: validatedBody.value.declaredSha256 ?? null,
  })
  if (!parsed.ok) {
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  const created = await input.runtime.coordinator.createUploadIntent(context, {
    idempotencyKey: input.idempotencyKey,
    purpose: "message_attachment",
    parentType: "conversation_message",
    parentId: validatedBody.value.parent.id,
    filename: parsed.value.metadata.filename,
    declaredMimeType: parsed.value.metadata.declaredMimeType,
    declaredSizeBytes: parsed.value.metadata.declaredSizeBytes,
    declaredSha256: parsed.value.metadata.declaredSha256,
  })
  if (!created.ok) {
    const failureCode = created.failure?.code
    if (failureCode === "FEATURE_INACTIVE" || failureCode === "FORBIDDEN") {
      return Object.freeze({
        ok: false,
        code:
          failureCode === "FORBIDDEN"
            ? "AUTHORIZATION_DENIED"
            : "FEATURE_UNAVAILABLE",
      })
    }
    if (failureCode === "IDEMPOTENCY_CONFLICT") {
      return Object.freeze({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
    }
    if (failureCode === "VALIDATION_FAILED") {
      return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
    }
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  const replayTransfer = findFakeUploadTransfer({
    store: input.runtime.transferStore,
    uploadId: created.value.uploadId,
    ownerUserId: input.auth.principal.userId,
  })
  if (replayTransfer) {
    return Object.freeze({
      ok: true,
      value: Object.freeze({
        uploadId: created.value.uploadId,
        state: "INTENT_CREATED",
        expiresAt: replayTransfer.entry.capability.expiresAt.toISOString(),
        transfer: toUploadTransferOwnerDto(replayTransfer.entry.capability),
      }),
    })
  }
  const now = new Date()
  const capability = issueFakeUploadTransferCapability({
    uploadId: created.value.uploadId,
    ownerUserId: input.auth.principal.userId,
    purpose: "message_attachment",
    metadata: parsed.value.metadata,
    now,
  })
  input.runtime.transferStore.set(
    capability.capabilityId,
    Object.freeze({
      uploadId: created.value.uploadId,
      ownerUserId: input.auth.principal.userId,
      capability,
      declaredMetadata: parsed.value.metadata,
      bytes: null,
      detectedMimeType: null,
      completionResult: null,
    })
  )
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      uploadId: created.value.uploadId,
      state: "INTENT_CREATED",
      expiresAt: capability.expiresAt.toISOString(),
      transfer: toUploadTransferOwnerDto(capability),
    }),
  })
}

export async function completeMessageAttachmentUpload(
  input: Readonly<{
    auth: MessageAttachmentUploadAuthContext
    runtime: MessageAttachmentUploadRuntime
    uploadId: string
    body: CompleteMessageAttachmentUploadRequest
    idempotencyKey: string
  }>
): Promise<
  MessageAttachmentUploadResult<{ uploadId: string; version: number }>
> {
  if (!input.runtime.enabled) {
    return Object.freeze({ ok: false, code: "FEATURE_UNAVAILABLE" })
  }
  if (
    input.auth.principal.userId !== input.auth.repositoryContext.actorUserId
  ) {
    return Object.freeze({ ok: false, code: "AUTHORIZATION_DENIED" })
  }
  const completion = findFakeUploadCompletion({
    store: input.runtime.transferStore,
    uploadId: input.uploadId,
    ownerUserId: input.auth.principal.userId,
  })
  if (!completion) {
    return Object.freeze({ ok: false, code: "RESOURCE_NOT_FOUND" })
  }
  const idempotencyKeyDigest = digestUploadIdempotencyKey(
    `message-attachment-complete:${input.auth.principal.userId}:${input.uploadId}`,
    input.idempotencyKey
  )
  const commandDigest = digestUploadSourceBindCommand({
    uploadId: input.uploadId,
    expectedUploadVersion: input.body.expectedUploadVersion,
    bindingOperationId: completion.proof.bindingOperationId,
    sourceManifestDigest: completion.proof.checksumDigest,
  })
  if (completion.completionResult) {
    return completion.completionResult.idempotencyKeyDigest ===
      idempotencyKeyDigest &&
      completion.completionResult.commandDigest === commandDigest
      ? Object.freeze({
          ok: true,
          value: Object.freeze({
            uploadId: completion.completionResult.uploadId,
            version: completion.completionResult.version,
          }),
        })
      : Object.freeze({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
  }
  const completed = await input.runtime.coordinator.bindUploadSourceObject(
    input.auth.repositoryContext,
    {
      uploadId: input.uploadId,
      expectedUploadVersion: input.body.expectedUploadVersion,
      bindingOperationId: completion.proof.bindingOperationId,
    }
  )
  if (!completed.ok) {
    const failureCode = completed.failure?.code
    if (failureCode === "VERSION_CONFLICT") {
      return Object.freeze({ ok: false, code: "VERSION_CONFLICT" })
    }
    if (failureCode === "FEATURE_INACTIVE" || failureCode === "FORBIDDEN") {
      return Object.freeze({
        ok: false,
        code:
          failureCode === "FORBIDDEN"
            ? "AUTHORIZATION_DENIED"
            : "FEATURE_UNAVAILABLE",
      })
    }
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  markFakeUploadCompleted({
    store: input.runtime.transferStore,
    capabilityId: completion.capabilityId,
    result: Object.freeze({
      ...completed.value,
      idempotencyKeyDigest,
      commandDigest,
    }),
  })
  return Object.freeze({ ok: true, value: completed.value })
}
