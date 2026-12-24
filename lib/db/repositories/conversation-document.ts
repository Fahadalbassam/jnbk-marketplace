import type {
  ConversationRecord,
  ConversationState,
  FrozenServiceInquiryContext,
} from "@/lib/domain/conversations/types"
import { CONVERSATION_SCHEMA_VERSION } from "@/lib/domain/conversations/types"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"

export type ConversationDocument = Readonly<{
  _id: string
  schemaVersion: typeof CONVERSATION_SCHEMA_VERSION
  contextType: "service"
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

export function mapConversationDocumentToRecord(
  document: ConversationDocument
): ConversationRecord {
  return Object.freeze({
    conversationId: document._id,
    schemaVersion: document.schemaVersion,
    contextType: document.contextType,
    contextId: document.contextId,
    contextPublicationId: document.contextPublicationId,
    contextPublicationRevision: document.contextPublicationRevision,
    frozenContext: document.frozenContext,
    participantSetHash: document.participantSetHash,
    state: document.state,
    epoch: document.epoch,
    nextMessageSequence: document.nextMessageSequence,
    lastMessageSequence: document.lastMessageSequence,
    lastMessagePreview: document.lastMessagePreview,
    lastMessageAt: document.lastMessageAt,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    version: document.version,
  })
}

export function mapConversationRecordToDocument(
  record: ConversationRecord
): ConversationDocument {
  return Object.freeze({
    _id: record.conversationId,
    schemaVersion: record.schemaVersion,
    contextType: record.contextType,
    contextId: record.contextId,
    contextPublicationId: record.contextPublicationId,
    contextPublicationRevision: record.contextPublicationRevision,
    frozenContext: record.frozenContext,
    participantSetHash: record.participantSetHash,
    state: record.state,
    epoch: record.epoch,
    nextMessageSequence: record.nextMessageSequence,
    lastMessageSequence: record.lastMessageSequence,
    lastMessagePreview: record.lastMessagePreview,
    lastMessageAt: record.lastMessageAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    version: record.version,
  })
}

export function parseConversationId(value: string): string {
  return parseLowercaseUuid(value, "conversationId")
}
