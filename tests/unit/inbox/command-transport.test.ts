import { describe, expect, it, vi } from "vitest"
import {
  createInboxCommandTransport,
  socketCommandFits,
  type CommandEmitter,
} from "@/features/inbox/realtime/command-transport"
import { createSendCommand } from "@/features/inbox/inbox-api-client"
import { randomUUID } from "node:crypto"

const command = () =>
  createSendCommand({
    conversationId: randomUUID(),
    expectedConversationVersion: 2,
    body: "Exact private message",
  })
const success = (input: ReturnType<typeof command>) => ({
  ok: true as const,
  ack: {
    clientEventId: input.clientEventId,
    conversationId: input.conversationId,
    messageId: randomUUID(),
    eventId: randomUUID(),
    committedAt: new Date().toISOString(),
    version: 3,
    replayed: false,
  },
})
describe("cross-transport command coordinator", () => {
  it("waits for lost ACK then retries HTTP sequentially with the identical immutable command", async () => {
    const input = command()
    let settle!: (value: null) => void
    const emit = vi.fn<CommandEmitter>(
      () =>
        new Promise((resolve) => {
          settle = resolve
        })
    )
    const http = {
      sendMessage: vi.fn().mockResolvedValue(success(input)),
      advanceReadReceipt: vi.fn(),
    }
    const transport = createInboxCommandTransport(emit, http)
    const first = transport.send(input)
    expect(transport.send(input)).toBe(first)
    expect(http.sendMessage).not.toHaveBeenCalled()
    settle(null)
    expect((await first).ok).toBe(true)
    expect(http.sendMessage).toHaveBeenCalledExactlyOnceWith(input)
    expect(emit).toHaveBeenCalledWith("message.send.v1", {
      idempotencyKey: input.idempotencyKey,
      command: {
        conversationId: input.conversationId,
        clientEventId: input.clientEventId,
        body: input.body,
        expectedConversationVersion: input.expectedConversationVersion,
      },
    })
  })
  it.each([
    "AUTHORIZATION_DENIED",
    "CONTACT_POLICY_BLOCKED",
    "RATE_LIMITED",
    "VALIDATION_FAILED",
    "VERSION_CONFLICT",
  ] as const)("never falls back after definitive %s", async (code) => {
    const emit = vi
      .fn<CommandEmitter>()
      .mockResolvedValue({
        status: "rejected",
        code,
        requestId: randomUUID(),
        serverTime: new Date().toISOString(),
        clientEventId: null,
      })
    const http = { sendMessage: vi.fn(), advanceReadReceipt: vi.fn() }
    expect(
      await createInboxCommandTransport(emit, http).send(command())
    ).toEqual({ ok: false, code })
    expect(http.sendMessage).not.toHaveBeenCalled()
  })
  it("selects HTTP before emit for valid multibyte HTTP content", async () => {
    const input = { ...command(), body: "أ".repeat(5000) }
    const emit = vi.fn<CommandEmitter>()
    const http = {
      sendMessage: vi.fn().mockResolvedValue(success(input)),
      advanceReadReceipt: vi.fn(),
    }
    expect(socketCommandFits("message.send.v1", { command: input })).toBe(false)
    await createInboxCommandTransport(emit, http).send(input)
    expect(emit).not.toHaveBeenCalled()
    expect(http.sendMessage).toHaveBeenCalledWith(input)
  })
  it("retains an unresolved original across selection remounts and refuses replacement identities", async () => {
    const original = command()
    const http = {
      sendMessage: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
        .mockResolvedValue(success(original)),
      advanceReadReceipt: vi.fn(),
    }
    const transport = createInboxCommandTransport(async () => null, http)
    await transport.send(original)
    expect(transport.pending(original.conversationId)).toEqual(original)
    await transport.send({
      ...original,
      idempotencyKey: randomUUID(),
      body: "Edited uncertainty",
    })
    expect(http.sendMessage).toHaveBeenNthCalledWith(2, original)
    expect(transport.pending(original.conversationId)).toBeUndefined()
  })
})
