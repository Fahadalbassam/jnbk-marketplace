import type {
  ConversationDetailV1,
  ConversationSummaryV1,
  MessageV1,
  PublicActorRefV1,
} from "@/lib/contracts/conversations/conversation-v1"
import { PRIVATE_INQUIRY_CONTACT_POLICY_VERSION } from "@/lib/domain/conversations/types"
import type {
  ConversationParticipantRecord,
  ConversationRecord,
  MessageRecord,
} from "@/lib/domain/conversations/types"
import { projectConversationLastMessagePreview } from "@/lib/domain/conversations/safe-preview"

export function mapPublicActorRef(
  participant: ConversationParticipantRecord
): PublicActorRefV1 {
  return Object.freeze({
    role: participant.role,
    displayName: participant.displayName,
    avatarUrl: participant.avatarUrl,
  })
}

function mapContextSummary(
  conversation: ConversationRecord
): ConversationSummaryV1["context"] {
  return Object.freeze({
    type: "service",
    serviceId: conversation.frozenContext.serviceId,
    publicationId: conversation.frozenContext.publicationId,
    publicationRevision: conversation.frozenContext.publicationRevision,
    title: conversation.frozenContext.title,
  })
}

export function mapCounterpartSummary(
  otherParticipant: ConversationParticipantRecord,
  conversation: ConversationRecord
): ConversationSummaryV1["counterpart"] {
  if (otherParticipant.role === "provider") {
    return Object.freeze({
      publicHandle: conversation.frozenContext.providerPublicHandle,
      displayName: conversation.frozenContext.providerDisplayLabel,
      avatarUrl: otherParticipant.avatarUrl,
      role: "provider",
    })
  }
  return Object.freeze({
    publicHandle: null,
    displayName: otherParticipant.displayName,
    avatarUrl: otherParticipant.avatarUrl,
    role: "requester",
  })
}

export function mapConversationSummary(
  conversation: ConversationRecord,
  actorParticipant: ConversationParticipantRecord,
  otherParticipant: ConversationParticipantRecord
): ConversationSummaryV1 {
  return Object.freeze({
    conversationId: conversation.conversationId,
    context: mapContextSummary(conversation),
    counterpart: mapCounterpartSummary(otherParticipant, conversation),
    lastMessagePreview:
      conversation.lastMessagePreview ??
      projectConversationLastMessagePreview(null, false),
    unreadCount: actorParticipant.unreadCount,
    state: conversation.state,
    updatedAt: conversation.updatedAt.toISOString(),
    version: conversation.version,
  })
}

export function mapConversationDetail(
  conversation: ConversationRecord,
  participants: readonly ConversationParticipantRecord[],
  actorUserId: string
): ConversationDetailV1 {
  const actorParticipant = participants.find(
    (participant) => participant.userId === actorUserId
  )
  const otherParticipant = participants.find(
    (participant) => participant.userId !== actorUserId
  )
  if (!actorParticipant || !otherParticipant) {
    throw new TypeError("Conversation participants are incomplete")
  }
  const summary = mapConversationSummary(
    conversation,
    actorParticipant,
    otherParticipant
  )
  return Object.freeze({
    ...summary,
    participants: Object.freeze(
      participants.map((participant) =>
        Object.freeze({
          role: participant.role,
          displayName: participant.displayName,
          avatarUrl: participant.avatarUrl,
          status: participant.status,
        })
      )
    ),
    policyVersion: PRIVATE_INQUIRY_CONTACT_POLICY_VERSION,
  })
}

export function mapMessageV1(
  message: MessageRecord,
  senderParticipant: ConversationParticipantRecord,
  authorizedReference?: import("@/lib/contracts/services/managed-offer-v1").ManagedOfferMessageReferenceV1
): MessageV1 {
  return Object.freeze({
    messageId: message.messageId,
    ...(authorizedReference
      ? { structuredReference: authorizedReference }
      : {}),
    conversationId: message.conversationId,
    sequence: message.sequence,
    sender: mapPublicActorRef(senderParticipant),
    body: message.body,
    attachments: Object.freeze(
      message.attachmentDisplay.map((attachment) =>
        Object.freeze({
          attachmentId: attachment.attachmentId,
          filename: attachment.filename,
          contentType: attachment.contentType,
          sizeBytes: attachment.sizeBytes,
          deliveryUrl: `/api/v1/conversations/${message.conversationId}/messages/${message.messageId}/attachments/${attachment.attachmentId}`,
        })
      )
    ),
    createdAt: message.createdAt.toISOString(),
    editedAt: message.editedAt?.toISOString() ?? null,
    deliveryState: "accepted",
    version: message.version,
  })
}
