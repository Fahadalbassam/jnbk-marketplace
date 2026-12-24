import "server-only"

import type { UploadRepositoryHandle } from "@/lib/db/repositories/upload.repository"
import type { MessageRepository } from "@/lib/db/repositories/message.repository"
import type { ConversationParticipantRepository } from "@/lib/db/repositories/conversation-participant.repository"
import type { ConversationRepository } from "@/lib/db/repositories/conversation.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { readMessageAttachmentObject } from "@/lib/uploads/message-attachment-object-read-seam"
import { governanceSealMatchesCurrent } from "@/lib/uploads/governance"
import {
  conversationMessageParentAuthorityMatches,
  deriveConversationMessageParentAuthority,
} from "@/lib/uploads/conversation-message-parent-authority"
import {
  isMessageAttachmentAllowedDeclaredMime,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
} from "@/lib/uploads/message-attachment-policy"

export type MessageAttachmentDeliveryResult =
  | Readonly<{
      ok: true
      body: Buffer
      contentType: string
      contentLength: number
      filename: string
      disposition: "inline" | "attachment"
    }>
  | Readonly<{ ok: false; code: "AUTHORIZATION_DENIED" | "RESOURCE_NOT_FOUND" }>

function dispositionForMime(contentType: string): "inline" | "attachment" {
  if (contentType === "application/pdf") return "attachment"
  if (contentType.startsWith("image/")) return "inline"
  return "attachment"
}

export async function deliverMessageAttachment(
  input: Readonly<{
    ctx: RepositoryContext
    conversationId: string
    messageId: string
    attachmentId: string
    conversations: ConversationRepository
    participants: ConversationParticipantRepository
    messages: MessageRepository
    uploads: UploadRepositoryHandle
  }>
): Promise<MessageAttachmentDeliveryResult> {
  const participant = await input.participants.findActiveByConversationAndUser(
    input.ctx,
    input.conversationId,
    input.ctx.actorUserId
  )
  if (!participant.ok || !participant.value) {
    return { ok: false, code: "AUTHORIZATION_DENIED" }
  }
  const conversation = await input.conversations.findById(
    input.ctx,
    input.conversationId
  )
  if (!conversation.ok || !conversation.value) {
    return { ok: false, code: "AUTHORIZATION_DENIED" }
  }
  const message = await input.messages.findByIdForConversation(
    input.ctx,
    input.conversationId,
    input.messageId
  )
  if (!message.ok || !message.value) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const display = message.value.attachmentDisplay.find(
    (item) => item.attachmentId === input.attachmentId
  )
  if (!display) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const uploadIndex = message.value.attachmentReferenceIds.indexOf(
    input.attachmentId
  )
  if (uploadIndex < 0) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const uploadId = message.value.attachmentUploadIds[uploadIndex]
  if (!uploadId) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const upload = await input.uploads.readMessageAttachmentRootForParticipant(
    input.ctx,
    uploadId,
    input.conversationId
  )
  if (!upload.ok || !upload.value) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const root = upload.value
  const parentAuthority = deriveConversationMessageParentAuthority({
    conversationId: conversation.value.conversationId,
    participantSetHash: conversation.value.participantSetHash,
    epoch: conversation.value.epoch,
  })
  if (
    !conversationMessageParentAuthorityMatches(parentAuthority, root) ||
    root.activeHoldCount !== 0
  ) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const binding =
    await input.uploads.readActiveMessageAttachmentBindingForParticipant(
      input.ctx,
      {
        uploadId,
        conversationId: input.conversationId,
        messageId: input.messageId,
        attachmentId: input.attachmentId,
      }
    )
  if (
    !binding.ok ||
    !binding.value ||
    binding.value.governanceEpoch !== root.governanceEpoch
  ) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const decisions =
    await input.uploads.readMessageAttachmentDecisionsForParticipant(
      input.ctx,
      uploadId,
      input.conversationId
    )
  if (!decisions.ok || !governanceSealMatchesCurrent(root, decisions.value)) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const target = root.targetSet?.targets.find(
    (item) => item.role === "PRIVATE_FINAL" && item.variant === "PRIMARY"
  )
  if (!target) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  if (
    target.relationshipType !== "IDENTITY_PRIVATE" ||
    !isMessageAttachmentAllowedDeclaredMime(target.detectedMimeType) ||
    target.detectedMimeType !== display.contentType ||
    target.actualSizeBytes !== display.sizeBytes ||
    target.actualSizeBytes < 1 ||
    target.actualSizeBytes > MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES
  ) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  const object = readMessageAttachmentObject({
    storageProvider: target.storageProvider,
    objectKey: target.objectKey,
    objectVersion: target.objectVersion,
    checksumDigest: target.checksumDigest,
  })
  if (!object) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  if (
    object.contentType !== target.detectedMimeType ||
    object.contentLength !== target.actualSizeBytes
  ) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }
  return {
    ok: true,
    body: object.body,
    contentType: object.contentType,
    contentLength: object.contentLength,
    filename: display.filename,
    disposition: dispositionForMime(object.contentType),
  }
}
