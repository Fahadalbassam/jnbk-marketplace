import type { InternalUserId } from "@/lib/db/object-id"
import type { ManagedOfferMessageReferenceV1 } from "@/lib/contracts/services/managed-offer-v1"

export const CONVERSATION_SCHEMA_VERSION = 1 as const
export const CONVERSATION_PARTICIPANT_SCHEMA_VERSION = 1 as const
export const MESSAGE_SCHEMA_VERSION = 1 as const

export const SERVICE_INQUIRY_CONTEXT_TYPE = "service" as const

export type ConversationContextType = typeof SERVICE_INQUIRY_CONTEXT_TYPE

export type ConversationState = "active" | "restricted" | "archived"

export type ConversationParticipantRole = "requester" | "provider"

export type ConversationParticipantStatus =
  "invited" | "active" | "left" | "removed" | "blocked"

export type MessageState = "accepted" | "edited" | "withdrawn" | "moderated"

export const MESSAGE_BODY_MAX_CODE_POINTS = 8_000 as const
export const MESSAGE_ATTACHMENT_MAX_COUNT = 5 as const

export const PRIVATE_INQUIRY_CONTACT_POLICY_VERSION =
  "private-inquiry-b1-v1" as const

export type FrozenServiceInquiryContext = Readonly<{
  serviceId: string
  publicationId: string
  publicationRevision: number
  title: string
  providerPublicHandle: string
  providerDisplayLabel: string
  frozenAt: string
}>

export type ConversationRecord = Readonly<{
  conversationId: string
  schemaVersion: typeof CONVERSATION_SCHEMA_VERSION
  contextType: ConversationContextType
  contextId: string
  contextPublicationId: string
  contextPublicationRevision: number
  frozenContext: FrozenServiceInquiryContext
  participantSetHash: string
  state: ConversationState
  epoch: number
  nextMessageSequence: number
  lastMessageSequence: number
  lastMessagePreview: string | null
  lastMessageAt: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ConversationParticipantRecord = Readonly<{
  participantId: string
  conversationId: string
  schemaVersion: typeof CONVERSATION_PARTICIPANT_SCHEMA_VERSION
  userId: InternalUserId
  role: ConversationParticipantRole
  status: ConversationParticipantStatus
  displayName: string
  avatarUrl: string | null
  joinedAt: Date
  lastActivityAt: Date
  lastReadSequence: number
  unreadCount: number
  version: number
}>

export type MessageAttachmentDisplayRecord = Readonly<{
  attachmentId: string
  filename: string
  contentType: string
  sizeBytes: number
}>

export type MessageRecord = Readonly<{
  structuredReference?: ManagedOfferMessageReferenceV1
  messageId: string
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
