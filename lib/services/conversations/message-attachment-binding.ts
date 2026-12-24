import "server-only"

import { randomUUID } from "node:crypto"

import type { UploadRepositoryHandle } from "@/lib/db/repositories/upload.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  conversationMessageParentAuthorityMatches,
  deriveConversationMessageParentAuthority,
} from "@/lib/uploads/conversation-message-parent-authority"
import {
  isMessageAttachmentAllowedDeclaredMime,
  MESSAGE_ATTACHMENT_MAX_PER_MESSAGE,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
} from "@/lib/uploads/message-attachment-policy"
import type { ConversationRecord } from "@/lib/domain/conversations/types"
import type { InternalUserId } from "@/lib/db/object-id"
import { governanceSealMatchesCurrent } from "@/lib/uploads/governance"

export type MessageAttachmentBindingResult = Readonly<{
  attachmentUploadIds: readonly string[]
  attachmentReferenceIds: readonly string[]
  attachmentDisplay: readonly Readonly<{
    attachmentId: string
    filename: string
    contentType: string
    sizeBytes: number
  }>[]
}>

export async function bindMessageAttachmentsInTransaction(
  ctx: TransactionalRepositoryContext,
  uploads: UploadRepositoryHandle,
  input: Readonly<{
    conversation: ConversationRecord
    senderUserId: InternalUserId
    messageId: string
    attachmentUploadIds: readonly string[]
    idempotencyKeyPrefix: string
  }>
): Promise<RepositoryResult<MessageAttachmentBindingResult>> {
  const uniqueIds = [...new Set(input.attachmentUploadIds)]
  if (
    uniqueIds.length !== input.attachmentUploadIds.length ||
    uniqueIds.length > MESSAGE_ATTACHMENT_MAX_PER_MESSAGE
  ) {
    return repositoryFailure("VALIDATION_FAILED", "Attachment count invalid")
  }
  if (uniqueIds.length === 0) {
    return repositorySuccess({
      attachmentUploadIds: Object.freeze([]),
      attachmentReferenceIds: Object.freeze([]),
      attachmentDisplay: Object.freeze([]),
    })
  }

  const parentAuthority = deriveConversationMessageParentAuthority({
    conversationId: input.conversation.conversationId,
    participantSetHash: input.conversation.participantSetHash,
    epoch: input.conversation.epoch,
  })

  const referenceIds: string[] = []
  const attachmentDisplay: Array<
    Readonly<{
      attachmentId: string
      filename: string
      contentType: string
      sizeBytes: number
    }>
  > = []
  for (const [index, uploadId] of uniqueIds.entries()) {
    const root = await uploads.readOwnerUploadRoot(ctx, uploadId)
    if (!root.ok) return root
    if (!root.value) {
      return repositoryFailure("STATE_CONFLICT", "Attachment unavailable")
    }
    const upload = root.value
    if (
      upload.ownerUserId !== input.senderUserId ||
      upload.purpose !== "message_attachment" ||
      upload.parentType !== "conversation_message" ||
      upload.parentId !== input.conversation.conversationId ||
      !conversationMessageParentAuthorityMatches(parentAuthority, upload) ||
      upload.state !== "FINALIZED" ||
      upload.governanceSealStatus !== "CURRENT" ||
      upload.retention.deletionState !== "active" ||
      upload.retention.deletedAt !== null ||
      upload.activeHoldCount !== 0
    ) {
      return repositoryFailure("STATE_CONFLICT", "Attachment ineligible")
    }
    const declaredMime = upload.clientMetadata.declaredMimeType.toLowerCase()
    if (
      !isMessageAttachmentAllowedDeclaredMime(declaredMime) ||
      upload.clientMetadata.declaredSizeBytes >
        MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES ||
      upload.clientMetadata.declaredSizeBytes < 1
    ) {
      return repositoryFailure("VALIDATION_FAILED", "Attachment type invalid")
    }
    const decisions = await uploads.readOwnerUploadDecisions(ctx, uploadId)
    if (!decisions.ok) return decisions
    if (!governanceSealMatchesCurrent(upload, decisions.value)) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Attachment governance invalid"
      )
    }
    const target = upload.targetSet?.targets.find(
      (item) => item.role === "PRIVATE_FINAL" && item.variant === "PRIMARY"
    )
    if (
      !target ||
      target.relationshipType !== "IDENTITY_PRIVATE" ||
      !isMessageAttachmentAllowedDeclaredMime(target.detectedMimeType) ||
      target.detectedMimeType !== declaredMime ||
      target.actualSizeBytes < 1 ||
      target.actualSizeBytes > MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES
    ) {
      return repositoryFailure("STATE_CONFLICT", "Attachment object invalid")
    }
    if (upload.activeReferenceCount > 0) {
      return repositoryFailure("STATE_CONFLICT", "Attachment already consumed")
    }

    const referenceId = randomUUID()
    const attached = await uploads.attachUploadReference(ctx, {
      uploadId,
      expectedUploadVersion: upload.version,
      referenceId,
      referenceType: "MESSAGE_BINDING",
      resourceVersion: parentAuthority.parentVersion,
      subjectType: "conversation_message",
      subjectId: input.messageId,
      subjectVersion: 1,
      displayOrder: index,
      governanceEpoch: upload.governanceEpoch,
      altText: null,
      idempotencyKey: `${input.idempotencyKeyPrefix}:${index}:${uploadId}`,
    })
    if (!attached.ok) return attached
    referenceIds.push(referenceId)
    attachmentDisplay.push(
      Object.freeze({
        attachmentId: referenceId,
        filename: upload.clientMetadata.filename,
        contentType: target.detectedMimeType,
        sizeBytes: target.actualSizeBytes,
      })
    )
  }

  return repositorySuccess({
    attachmentUploadIds: Object.freeze(uniqueIds),
    attachmentReferenceIds: Object.freeze(referenceIds),
    attachmentDisplay: Object.freeze(attachmentDisplay),
  })
}
