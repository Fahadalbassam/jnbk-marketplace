// @vitest-environment jsdom
import { act, render, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ViewedMessageReceipt } from "@/components/jnbk/inbox/viewed-message-receipt"
import type {
  ConversationDetailV1,
  MessageV1,
} from "@/lib/contracts/conversations/conversation-v1"

const mocks = vi.hoisted(() => ({ visible: [] as string[], read: vi.fn() }))
vi.mock("@/components/ui/message-scroller", () => ({
  useMessageScrollerVisibility: () => ({ visibleMessageIds: mocks.visible }),
}))
vi.mock("@/features/inbox/inbox-api-client", () => ({
  advanceReadReceipt: mocks.read,
  generateClientEventId: () => "read-event-identity",
  generateInboxIdempotencyKey: () => "read-key-identity",
}))
const detail = {
  conversationId: "conversation",
  counterpart: { role: "provider" },
} as ConversationDetailV1
const messages = [1, 2, 3].map((sequence) => ({
  messageId: `message-${sequence}`,
  sequence,
  conversationId: "conversation",
  sender: { role: sequence === 2 ? "requester" : "provider" },
})) as MessageV1[]
describe("actually viewed message receipt", () => {
  beforeEach(() => {
    mocks.visible = []
    mocks.read.mockReset()
    mocks.read.mockResolvedValue({
      ok: true,
      receipt: { throughSequence: 1, unreadCount: 1 },
    })
    vi.spyOn(document, "hasFocus").mockReturnValue(true)
  })
  it("uses the highest visible incoming row, excluding loaded offscreen and outgoing rows", async () => {
    mocks.visible = ["message-1", "message-2"]
    render(
      <ViewedMessageReceipt
        active
        detail={detail}
        messages={messages}
        onAcknowledged={vi.fn()}
      />
    )
    await waitFor(() => expect(mocks.read).toHaveBeenCalledOnce())
    expect(mocks.read).toHaveBeenCalledWith(
      expect.objectContaining({ throughMessageId: "message-1" })
    )
  })
  it("cannot mark a CSS-hidden mobile thread or unfocused document read", () => {
    mocks.visible = ["message-1"]
    const view = render(
      <ViewedMessageReceipt
        active={false}
        detail={detail}
        messages={messages}
        onAcknowledged={vi.fn()}
      />
    )
    expect(mocks.read).not.toHaveBeenCalled()
    vi.spyOn(document, "hasFocus").mockReturnValue(false)
    view.rerender(
      <ViewedMessageReceipt
        active
        detail={detail}
        messages={messages}
        onAcknowledged={vi.fn()}
      />
    )
    expect(mocks.read).not.toHaveBeenCalled()
  })
  it("ignores old UI callbacks after unmount and keeps the exact identity on uncertain recovery", async () => {
    mocks.visible = ["message-1"]
    mocks.read.mockResolvedValueOnce({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
    })
    const acknowledged = vi.fn()
    const view = render(
      <ViewedMessageReceipt
        active
        detail={detail}
        messages={messages}
        onAcknowledged={acknowledged}
        recoveryEpoch={0}
      />
    )
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(1))
    let resolve!: (value: unknown) => void
    mocks.read.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done
        })
    )
    view.rerender(
      <ViewedMessageReceipt
        active
        detail={detail}
        messages={messages}
        onAcknowledged={acknowledged}
        recoveryEpoch={1}
      />
    )
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2))
    expect(mocks.read.mock.calls[0][0]).toBe(mocks.read.mock.calls[1][0])
    view.unmount()
    await act(async () =>
      resolve({ ok: true, receipt: { throughSequence: 1, unreadCount: 0 } })
    )
    expect(acknowledged).not.toHaveBeenCalled()
  })
})
