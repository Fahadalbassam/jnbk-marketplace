import type { InternalUserId } from "@/lib/db/object-id"
import {
  managedOfferMessageReferenceSchema,
  type ManagedOfferMessageReferenceV1,
} from "@/lib/contracts/services/managed-offer-v1"
import type {
  MessageAttachmentDisplayRecord,
  MessageRecord,
  MessageState,
} from "@/lib/domain/conversations/types"
import { MESSAGE_SCHEMA_VERSION } from "@/lib/domain/conversations/types"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"
import { normalizeUploadFilename } from "@/lib/uploads/input"
import {
  isMessageAttachmentAllowedDeclaredMime,
  MESSAGE_ATTACHMENT_MAX_PER_MESSAGE,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
} from "@/lib/uploads/message-attachment-policy"

export type MessageDocument = Readonly<{
  structuredReference?: ManagedOfferMessageReferenceV1
  _id: string
  conversationId: string
  schemaVersion: typeof MESSAGE_SCHEMA_VERSION
  sequence: number
  senderUserId: InternalUserId
  body: string
  attachmentUploadIds: readonly string[]
  attachmentReferenceIds: readonly string[]
  attachmentDisplay: readonly MessageAttachmentDisplayRecord[]
  state: MessageState
  idempotencyKeyDigest: string
  createdAt: Date
  editedAt: Date | null
  version: number
}>

function readAttachmentFields(document: MessageDocument): Readonly<{
  uploadIds: readonly string[]
  referenceIds: readonly string[]
  display: readonly MessageAttachmentDisplayRecord[]
}> {
  const uploadIds = document.attachmentUploadIds ?? []
  const referenceIds = document.attachmentReferenceIds ?? []
  const display = document.attachmentDisplay ?? []
  if (
    !Array.isArray(uploadIds) ||
    !Array.isArray(referenceIds) ||
    !Array.isArray(display) ||
    uploadIds.length !== referenceIds.length ||
    uploadIds.length !== display.length ||
    uploadIds.length > MESSAGE_ATTACHMENT_MAX_PER_MESSAGE ||
    new Set(uploadIds).size !== uploadIds.length ||
    new Set(referenceIds).size !== referenceIds.length
  ) {
    throw new TypeError("Message attachment fields are invalid")
  }
  const parsedUploads = uploadIds.map((value) =>
    parseLowercaseUuid(value, "Message attachment upload")
  )
  const parsedReferences = referenceIds.map((value) =>
    parseLowercaseUuid(value, "Message attachment reference")
  )
  const parsedDisplay = display.map((value, index) => {
    if (
      !value ||
      Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).sort().join("|") !==
        "attachmentId|contentType|filename|sizeBytes" ||
      value.attachmentId !== parsedReferences[index] ||
      !isMessageAttachmentAllowedDeclaredMime(value.contentType) ||
      !Number.isSafeInteger(value.sizeBytes) ||
      value.sizeBytes < 1 ||
      value.sizeBytes > MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES
    ) {
      throw new TypeError("Message attachment display is invalid")
    }
    const filename = normalizeUploadFilename(value.filename)
    return Object.freeze({
      attachmentId: parsedReferences[index]!,
      filename,
      contentType: value.contentType,
      sizeBytes: value.sizeBytes,
    })
  })
  return Object.freeze({
    uploadIds: Object.freeze(parsedUploads),
    referenceIds: Object.freeze(parsedReferences),
    display: Object.freeze(parsedDisplay),
  })
}

export function mapMessageDocumentToRecord(
  document: MessageDocument
): MessageRecord {
  const attachments = readAttachmentFields(document)
  if (
    typeof document.body !== "string" ||
    (document.body.trim() === "" && attachments.uploadIds.length === 0)
  ) {
    throw new TypeError("Message body is invalid")
  }
  return Object.freeze({
    messageId: document._id,
    ...(document.structuredReference === undefined
      ? {}
      : {
          structuredReference: Object.freeze(
            managedOfferMessageReferenceSchema.parse(
              document.structuredReference
            )
          ),
        }),
    conversationId: document.conversationId,
    schemaVersion: document.schemaVersion,
    sequence: document.sequence,
    senderUserId: document.senderUserId,
    body: document.body,
    attachmentUploadIds: attachments.uploadIds,
    attachmentReferenceIds: attachments.referenceIds,
    attachmentDisplay: attachments.display,
    state: document.state,
    idempotencyKeyDigest: document.idempotencyKeyDigest,
    createdAt: document.createdAt,
    editedAt: document.editedAt,
    version: document.version,
  })
}

export function mapMessageRecordToDocument(
  record: MessageRecord
): MessageDocument {
  return Object.freeze({
    _id: record.messageId,
    ...(record.structuredReference === undefined
      ? {}
      : {
          structuredReference: Object.freeze(
            managedOfferMessageReferenceSchema.parse(record.structuredReference)
          ),
        }),
    conversationId: record.conversationId,
    schemaVersion: record.schemaVersion,
    sequence: record.sequence,
    senderUserId: record.senderUserId,
    body: record.body,
    attachmentUploadIds: record.attachmentUploadIds,
    attachmentReferenceIds: record.attachmentReferenceIds,
    attachmentDisplay: record.attachmentDisplay,
    state: record.state,
    idempotencyKeyDigest: record.idempotencyKeyDigest,
    createdAt: record.createdAt,
    editedAt: record.editedAt,
    version: record.version,
  })
}

export function parseMessageId(value: string): string {
  return parseLowercaseUuid(value, "messageId")
}
