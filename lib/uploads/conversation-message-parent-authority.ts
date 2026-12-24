import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import { digestUploadParentAuthority } from "@/lib/uploads/canonical"
import type { UploadResolvedParent } from "@/lib/uploads/contracts"
import { uploadServerNow } from "@/lib/uploads/runtime-boundary"

export const CONVERSATION_MESSAGE_PARENT_AUTHORITY_VERSION =
  "conversation-message-parent-authority-v1" as const

/** Stable generation 1 derived from immutable conversation identity. */
export const CONVERSATION_MESSAGE_PARENT_GENERATION = 1 as const

export type ConversationMessageParentAuthorityInput = Readonly<{
  conversationId: string
  participantSetHash: string
  epoch: number
  ownerUserId: InternalUserId
  actorUserId: InternalUserId
  relationship: "OWNER" | "PARTICIPANT"
}>

export type ConversationMessageParentAuthority = Readonly<{
  parentVersion: typeof CONVERSATION_MESSAGE_PARENT_GENERATION
  authorityDigest: string
}>

const LOWERCASE_UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

function assertStableConversationIdentity(
  input: ConversationMessageParentAuthorityInput
): void {
  if (
    !LOWERCASE_UUID_V4_PATTERN.test(input.conversationId) ||
    !/^[0-9a-f]{64}$/u.test(input.participantSetHash) ||
    !Number.isSafeInteger(input.epoch) ||
    input.epoch < 1
  ) {
    throw new TypeError(
      "Conversation message parent authority input is invalid"
    )
  }
}

export function deriveConversationMessageParentAuthorityDigest(
  input: Readonly<{
    conversationId: string
    participantSetHash: string
    epoch: number
  }>
): string {
  assertStableConversationIdentity({
    ...input,
    ownerUserId: input.conversationId as unknown as InternalUserId,
    actorUserId: input.conversationId as unknown as InternalUserId,
    relationship: "OWNER",
  })
  return digestUploadParentAuthority(
    Object.freeze({
      authorityVersion: CONVERSATION_MESSAGE_PARENT_AUTHORITY_VERSION,
      parentType: "conversation_message",
      parentId: input.conversationId,
      participantSetHash: input.participantSetHash,
      epoch: input.epoch,
      parentGeneration: CONVERSATION_MESSAGE_PARENT_GENERATION,
    })
  )
}

export function deriveConversationMessageParentAuthority(
  input: Readonly<{
    conversationId: string
    participantSetHash: string
    epoch: number
  }>
): ConversationMessageParentAuthority {
  return Object.freeze({
    parentVersion: CONVERSATION_MESSAGE_PARENT_GENERATION,
    authorityDigest: deriveConversationMessageParentAuthorityDigest(input),
  })
}

export function resolveConversationMessageParent(
  input: ConversationMessageParentAuthorityInput
): UploadResolvedParent {
  const authority = deriveConversationMessageParentAuthority({
    conversationId: input.conversationId,
    participantSetHash: input.participantSetHash,
    epoch: input.epoch,
  })
  return Object.freeze({
    purpose: "message_attachment",
    actorUserId: input.actorUserId,
    ownerUserId: input.ownerUserId,
    parentType: "conversation_message",
    parentId: input.conversationId,
    parentVersion: authority.parentVersion,
    relationship: input.relationship,
    authorityDigest: authority.authorityDigest,
    resolvedAtIso: uploadServerNow().toISOString(),
  })
}

export function conversationMessageParentAuthorityMatches(
  expected: ConversationMessageParentAuthority,
  actual: Readonly<{
    parentVersion: number
    parentAuthorityDigest: string
  }>
): boolean {
  return (
    actual.parentVersion === expected.parentVersion &&
    actual.parentAuthorityDigest === expected.authorityDigest
  )
}
