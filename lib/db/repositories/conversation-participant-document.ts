import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
import type {
  ConversationParticipantRecord,
  ConversationParticipantRole,
  ConversationParticipantStatus,
} from "@/lib/domain/conversations/types"
import { CONVERSATION_PARTICIPANT_SCHEMA_VERSION } from "@/lib/domain/conversations/types"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"

export type ConversationParticipantDocument = Readonly<{
  _id: string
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

const PARTICIPANT_STATUSES = new Set<ConversationParticipantStatus>([
  "invited",
  "active",
  "left",
  "removed",
  "blocked",
])

const PARTICIPANT_ROLES = new Set<ConversationParticipantRole>([
  "requester",
  "provider",
])

export function mapParticipantDocumentToRecord(
  document: ConversationParticipantDocument
): ConversationParticipantRecord {
  return Object.freeze({
    participantId: document._id,
    conversationId: document.conversationId,
    schemaVersion: document.schemaVersion,
    userId: document.userId,
    role: document.role,
    status: document.status,
    displayName: document.displayName,
    avatarUrl: document.avatarUrl,
    joinedAt: document.joinedAt,
    lastActivityAt: document.lastActivityAt,
    lastReadSequence: document.lastReadSequence,
    unreadCount: document.unreadCount,
    version: document.version,
  })
}

export function mapParticipantRecordToDocument(
  record: ConversationParticipantRecord
): ConversationParticipantDocument {
  return Object.freeze({
    _id: record.participantId,
    conversationId: record.conversationId,
    schemaVersion: record.schemaVersion,
    userId: record.userId,
    role: record.role,
    status: record.status,
    displayName: record.displayName,
    avatarUrl: record.avatarUrl,
    joinedAt: record.joinedAt,
    lastActivityAt: record.lastActivityAt,
    lastReadSequence: record.lastReadSequence,
    unreadCount: record.unreadCount,
    version: record.version,
  })
}

export function parseParticipantRole(
  value: unknown
): ConversationParticipantRole | null {
  return typeof value === "string" &&
    PARTICIPANT_ROLES.has(value as ConversationParticipantRole)
    ? (value as ConversationParticipantRole)
    : null
}

export function parseParticipantStatus(
  value: unknown
): ConversationParticipantStatus | null {
  return typeof value === "string" &&
    PARTICIPANT_STATUSES.has(value as ConversationParticipantStatus)
    ? (value as ConversationParticipantStatus)
    : null
}

export function parseParticipantUserId(value: unknown): InternalUserId | null {
  try {
    return parseInternalUserId(value)
  } catch {
    return null
  }
}

export function parseParticipantConversationId(value: string): string {
  return parseLowercaseUuid(value, "conversationId")
}
