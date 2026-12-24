// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ConversationThread } from "@/components/jnbk/inbox/conversation-thread"
import type { InboxCopy } from "@/features/inbox/inbox-copy"
import type {
  ConversationDetailV1,
  MessageV1,
} from "@/lib/contracts/conversations/conversation-v1"

const mocks = vi.hoisted(() => ({
  advanceReadReceipt: vi.fn(),
}))

vi.mock("@/components/jnbk/inbox/inbox-message-list", () => ({
  InboxMessageList: () => <div data-testid="message-list" />,
}))

vi.mock("@/components/jnbk/inbox/message-composer", () => ({
  MessageComposer: () => <div data-testid="message-composer" />,
}))

vi.mock("@/features/inbox/inbox-api-client", () => ({
  advanceReadReceipt: mocks.advanceReadReceipt,
  generateClientEventId: () => "read-client-event-0001",
  generateInboxIdempotencyKey: () => "read-idempotency-key-0001",
}))

const copy = new Proxy(
  { inboxBackToList: "Back to conversations" },
  { get: (target, key) => Reflect.get(target, key) ?? String(key) }
) as InboxCopy

const detail = {
  conversationId: "30000000-0000-4000-8000-000000000111",
  context: {
    type: "service",
    serviceId: "11111111-1111-4111-8111-111111111111",
    title: "Professional website development",
  },
  counterpart: {
    role: "provider",
    displayName: "Studio One",
    publicHandle: "studio-one",
    avatarUrl: null,
  },
  lastMessagePreview: "New message",
  unreadCount: 1,
  state: "active",
  updatedAt: "2026-09-11T00:00:00.000Z",
  version: 3,
  participants: [],
  policyVersion: "v1",
} as unknown as ConversationDetailV1

function message(
  messageId: string,
  sequence: number,
  role: "requester" | "provider"
): MessageV1 {
  return {
    messageId,
    conversationId: detail.conversationId,
    sequence,
    sender: { role, displayName: role, avatarUrl: null },
    body: "message",
    attachments: [],
    createdAt: `2026-09-11T00:0${sequence}:00.000Z`,
    editedAt: null,
    deliveryState: "accepted",
    version: 1,
  }
}

describe("ConversationThread", () => {
  beforeEach(() => {
    mocks.advanceReadReceipt.mockReset()
    mocks.advanceReadReceipt.mockResolvedValue({
      ok: true,
      receipt: { unreadCount: 0 },
    })
  })

  it("mirrors only the mobile back affordance in RTL", () => {
    render(
      <ConversationThread
        copy={copy}
        locale="ar"
        detail={detail}
        messages={[]}
        loading={false}
        unavailable={false}
        hasMoreMessages={false}
        loadingMoreMessages={false}
        loadMoreMessagesError={false}
        showBack
        onBack={() => undefined}
        onLoadMoreMessages={() => undefined}
        onReadReceiptAcknowledged={async () => undefined}
        onRefresh={async () => undefined}
      />
    )

    const icon = screen
      .getByRole("button", { name: "Back to conversations" })
      .querySelector("svg")
    expect(icon).toHaveClass("rtl:-scale-x-100")
  })

  it("does not mark loaded messages read without the scroller's visible-row evidence", () => {
    const incoming = message(
      "40000000-0000-4000-8000-000000000111",
      1,
      "provider"
    )
    const laterOutgoing = message(
      "40000000-0000-4000-8000-000000000112",
      2,
      "requester"
    )
    render(
      <ConversationThread
        copy={copy}
        locale="en"
        detail={detail}
        messages={[incoming, laterOutgoing]}
        loading={false}
        unavailable={false}
        hasMoreMessages={false}
        loadingMoreMessages={false}
        loadMoreMessagesError={false}
        showBack={false}
        onBack={() => undefined}
        onLoadMoreMessages={() => undefined}
        onReadReceiptAcknowledged={async () => undefined}
        onRefresh={async () => undefined}
      />
    )

    expect(mocks.advanceReadReceipt).not.toHaveBeenCalled()
  })
})
