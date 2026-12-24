import { describe, expect, it } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import {
  CONVERSATION_MESSAGE_PARENT_GENERATION,
  deriveConversationMessageParentAuthorityDigest,
  resolveConversationMessageParent,
} from "@/lib/uploads/conversation-message-parent-authority"

const CONVERSATION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const ACTOR = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const HASH = "a".repeat(64)

describe("conversation_message parent authority", () => {
  it("derives stable generation-1 authority from conversation identity", () => {
    const digest = deriveConversationMessageParentAuthorityDigest({
      conversationId: CONVERSATION_ID,
      participantSetHash: HASH,
      epoch: 1,
    })
    const parent = resolveConversationMessageParent({
      conversationId: CONVERSATION_ID,
      participantSetHash: HASH,
      epoch: 1,
      ownerUserId: ACTOR,
      actorUserId: ACTOR,
      relationship: "OWNER",
    })
    expect(parent.parentVersion).toBe(CONVERSATION_MESSAGE_PARENT_GENERATION)
    expect(parent.parentType).toBe("conversation_message")
    expect(parent.parentId).toBe(CONVERSATION_ID)
    expect(parent.authorityDigest).toBe(digest)
    expect(parent.purpose).toBe("message_attachment")
  })
})
