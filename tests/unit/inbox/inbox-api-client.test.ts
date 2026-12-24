import { afterEach, describe, expect, it, vi } from "vitest"

import {
  createSendCommand,
  listConversations,
  listMessages,
  sendMessage,
  startServiceInquiry,
} from "@/features/inbox/inbox-api-client"

vi.mock("@/lib/security/browser-csrf", () => ({
  getBrowserMutationCsrfHeader: vi.fn(async () =>
    Object.freeze({ "X-JNBK-CSRF": "csrf-token" })
  ),
}))

describe("inbox api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("preserves inquiry command identity after an uncertain transport outcome", async () => {
    const command = {
      serviceId: "11111111-1111-4111-8111-111111111111",
      clientEventId: "inquiry-client-event-0001",
      idempotencyKey: "inquiry-idempotency-key-0001",
    }
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({
          data: { conversationId: "30000000-0000-4000-8000-000000000111" },
        }),
      })
    vi.stubGlobal("fetch", fetchMock)

    const first = await startServiceInquiry(command)
    expect(first).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })

    const second = await startServiceInquiry(command)
    expect(second.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    for (const [, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(JSON.parse(String(init.body))).toEqual({
        context: { type: "service", id: command.serviceId },
        clientEventId: command.clientEventId,
      })
      expect(init.headers).toMatchObject({
        "Idempotency-Key": command.idempotencyKey,
      })
    }
  })

  it("passes opaque pagination cursors through without parsing them", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: [],
        meta: { page: { nextCursor: null, hasMore: false } },
      }),
    })
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("window", { location: { origin: "https://jnbk.example" } })

    const opaqueConversationCursor = "opaque.conversation+cursor/=="
    const opaqueMessageCursor = "opaque.message+cursor/=="
    await listConversations({ cursor: opaqueConversationCursor })
    await listMessages({
      conversationId: "30000000-0000-4000-8000-000000000111",
      cursor: opaqueMessageCursor,
      limit: 50,
    })

    const conversationUrl = new URL(String(fetchMock.mock.calls[0]?.[0]))
    const messageUrl = new URL(String(fetchMock.mock.calls[1]?.[0]))
    expect(conversationUrl.searchParams.get("cursor")).toBe(
      opaqueConversationCursor
    )
    expect(messageUrl.searchParams.get("cursor")).toBe(opaqueMessageCursor)
  })

  it("retains the same clientEventId and idempotency key on uncertain retry", async () => {
    const command = createSendCommand({
      conversationId: "30000000-0000-4000-8000-000000000111",
      expectedConversationVersion: 2,
      body: "Hello provider",
      attachmentUploadIds: ["60000000-0000-4000-8000-000000000111"],
      clientEventId: "msg-client-event-00000001",
      idempotencyKey: "inboxidempotencykey00001",
    })

    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({
          data: {
            clientEventId: command.clientEventId,
            messageId: "40000000-0000-4000-8000-000000000111",
            conversationId: command.conversationId,
            eventId: "50000000-0000-4000-8000-000000000111",
            committedAt: "2026-09-10T20:00:00.000Z",
            version: 3,
            replayed: false,
          },
        }),
      })
    vi.stubGlobal("fetch", fetchMock)

    const first = await sendMessage(command)
    expect(first.ok).toBe(false)
    if (first.ok) throw new Error("expected failure")
    expect(first.code).toBe("WRITE_OUTCOME_UNCERTAIN")

    const second = await sendMessage(command)
    expect(second.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [, retryInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(JSON.parse(String(retryInit.body))).toMatchObject({
      clientEventId: command.clientEventId,
      body: command.body,
      attachmentUploadIds: command.attachmentUploadIds,
    })
    expect(retryInit.headers).toMatchObject({
      "Idempotency-Key": command.idempotencyKey,
    })
  })
})
