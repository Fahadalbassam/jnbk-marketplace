import { randomUUID } from "node:crypto"
import { describe, expect, it, vi, afterEach } from "vitest"
import { EventEmitter } from "node:events"
import type { Socket } from "socket.io-client"
import type { MessageV1 } from "@/lib/contracts/conversations/conversation-v1"
import { InboxEventState } from "@/features/inbox/realtime/event-state"
import { recoverInboxMessages } from "@/features/inbox/realtime/recover-messages"
import { createInboxTransport } from "@/features/inbox/realtime/inbox-transport"

const conversationId = randomUUID()
const message = (sequence: number): MessageV1 => ({
  messageId: randomUUID(),
  conversationId,
  sequence,
  body: "Safe text",
  sender: { role: "provider", displayName: "Studio", avatarUrl: null },
  attachments: [],
  createdAt: new Date().toISOString(),
  editedAt: null,
  deliveryState: "accepted",
  version: 1,
})
const event = (version: number) => ({
  name: "message.created.v1",
  eventId: randomUUID(),
  conversationId,
  resourceVersion: version,
  versionScope: "conversation",
  serverTime: new Date().toISOString(),
  message: message(version),
})
afterEach(() => vi.useRealTimers())

describe("realtime recovery state", () => {
  it("deduplicates stable IDs, detects gaps, and never advances a version backwards", () => {
    const state = new InboxEventState()
    const first = event(2)
    expect(state.accept(first)?.order).toBe("next")
    expect(state.accept(first)).toBeNull()
    expect(state.accept(event(5))?.order).toBe("gap")
    expect(state.accept(event(3))?.order).toBe("stale")
    expect(state.accept(event(6))?.order).toBe("next")
    expect(state.accept({ ...event(7), userId: randomUUID() })).toBeNull()
    expect(
      state.accept({
        ...event(7),
        message: { ...message(7), body: "x".repeat(16385) },
      })
    ).toBeNull()
  })
  it("read versions are scoped to each public reader and never compared with conversation versions", () => {
    const state = new InboxEventState()
    state.accept(event(90))
    const read = {
      name: "message.read.v1",
      eventId: randomUUID(),
      conversationId,
      resourceVersion: 2,
      versionScope: "reader",
      serverTime: new Date().toISOString(),
      reader: message(1).sender,
      throughMessageId: randomUUID(),
      throughSequence: 1,
    }
    expect(state.accept(read)?.order).toBe("next")
    expect(
      state.accept({
        ...read,
        eventId: randomUUID(),
        reader: { ...read.reader, role: "requester" },
      })?.order
    ).toBe("next")
  })
  it("follows ascending cursor pages through existing history to recover missed messages", async () => {
    const older = [message(2), message(1)]
    const newer = [message(4), message(3)]
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        page: { items: older, nextCursor: "newer", hasMore: true },
      })
      .mockResolvedValueOnce({
        ok: true,
        page: { items: newer, nextCursor: null, hasMore: false },
      })
    const result = await recoverInboxMessages(conversationId, older, fetchPage)
    expect(result.ok && result.messages.map((m) => m.sequence)).toEqual([
      1, 2, 3, 4,
    ])
    expect(result.ok && result.hasMore).toBe(false)
    expect(fetchPage.mock.calls[1][0].cursor).toBe("newer")
  })
  it("caps recovery at six pages and returns a truthful cursor when no overlap exists", async () => {
    const fetchPage = vi.fn().mockImplementation(async () => ({
      ok: true,
      page: {
        items: [message(100)],
        nextCursor: randomUUID(),
        hasMore: true,
      },
    }))
    const result = await recoverInboxMessages(
      conversationId,
      [message(1)],
      fetchPage
    )
    expect(fetchPage).toHaveBeenCalledTimes(6)
    expect(result.ok && result.hasMore).toBe(true)
  })
  it("fresh mints on reconnect, coalesces events, and clears listeners and timers on unmount", async () => {
    vi.useFakeTimers()
    class FakeSocket extends EventEmitter {
      connected = false
      auth: unknown = {}
      connect() {
        this.connected = true
        super.emit("connect")
        return this
      }
      disconnect() {
        this.connected = false
        return this
      }
      timeout() {
        return this
      }
    }
    const sockets: FakeSocket[] = []
    const mint = vi
      .fn()
      .mockResolvedValueOnce("first-ticket")
      .mockResolvedValue("new-ticket")
    const connect = vi.fn((_ticket: string) => {
      void _ticket
      const s = new FakeSocket()
      sockets.push(s)
      return s as unknown as Socket
    })
    const recover = vi.fn().mockResolvedValue(undefined)
    const transport = createInboxTransport({
      mint,
      connect,
      recover,
      random: () => 0.5,
    })
    await transport.start()
    await vi.advanceTimersByTimeAsync(200)
    expect(recover).toHaveBeenCalledTimes(1)
    const value = event(2)
    sockets[0].emit("message.created.v1", value)
    sockets[0].emit("message.created.v1", value)
    sockets[0].emit("message.created.v1", event(4))
    await vi.advanceTimersByTimeAsync(200)
    expect(recover).toHaveBeenCalledTimes(2)
    sockets[0].connected = false
    sockets[0].emit("disconnect")
    await vi.advanceTimersByTimeAsync(1000)
    expect(mint).toHaveBeenCalledTimes(2)
    expect(connect.mock.calls.map((call) => call[0])).toEqual([
      "first-ticket",
      "new-ticket",
    ])
    expect(sockets[0].eventNames()).toEqual([])
    transport.close()
    expect(sockets[1].eventNames()).toEqual([])
    await vi.advanceTimersByTimeAsync(120_000)
    expect(mint).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })
  it("stops failed reconnect attempts at eight while HTTP recovery remains callable", async () => {
    vi.useFakeTimers()
    const mint = vi.fn().mockRejectedValue(new Error("offline"))
    const recover = vi.fn().mockResolvedValue(undefined)
    const transport = createInboxTransport({ mint, recover, random: () => 0.5 })
    await transport.start()
    await vi.advanceTimersByTimeAsync(300_000)
    expect(mint).toHaveBeenCalledTimes(8)
    transport.resume()
    await vi.advanceTimersByTimeAsync(200)
    expect(recover).toHaveBeenCalledTimes(1)
    transport.close()
    expect(vi.getTimerCount()).toBe(0)
  })
  it("leaves an acknowledged stale join before the latest selection and keeps presence renewing during a pending command", async () => {
    vi.useFakeTimers()
    const issued: Array<{
      name: string
      resourceId?: string
      active?: boolean
    }> = []
    let firstJoinAck: (() => void) | undefined
    class DelayedSocket extends EventEmitter {
      connected = false
      auth: unknown = {}
      connect() {
        this.connected = true
        super.emit("connect")
        return this
      }
      disconnect() {
        this.connected = false
        return this
      }
      get volatile() {
        return this
      }
      timeout() {
        return this
      }
      emit(
        name: string,
        body: { resourceId?: string; active?: boolean },
        ack?: (error: null, value: { status: string }) => void
      ) {
        issued.push({ name, ...body })
        if (name === "message.send.v1") return true
        if (name === "room.join.v1" && !firstJoinAck)
          firstJoinAck = () => ack?.(null, { status: "accepted" })
        else ack?.(null, { status: "accepted" })
        return true
      }
    }
    const socket = new DelayedSocket()
    const transport = createInboxTransport({
      mint: async () => "ticket",
      connect: () => socket as unknown as Socket,
      recover: async () => undefined,
    })
    const latest = randomUUID()
    transport.select(conversationId)
    await transport.start()
    transport.select(latest)
    firstJoinAck!()
    await vi.advanceTimersByTimeAsync(500)
    expect(
      issued
        .filter((row) => row.resourceId)
        .map((row) => [row.name, row.resourceId])
    ).toEqual([
      ["room.join.v1", conversationId],
      ["room.leave.v1", conversationId],
      ["room.join.v1", latest],
    ])
    void transport.emitCommand("message.send.v1", {
      idempotencyKey: randomUUID(),
      command: {
        conversationId: latest,
        clientEventId: randomUUID(),
        expectedConversationVersion: 1,
        body: "Pending",
      },
    })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(
      issued.filter((row) => row.name === "presence.set.v1" && row.active)
        .length
    ).toBeGreaterThanOrEqual(2)
    transport.close()
  })
  it("abandons an uncertain old room and rejoins only the latest selection with a fresh ticket", async () => {
    vi.useFakeTimers()
    const commands: Array<{
      socket: number
      name: string
      resourceId: string
    }> = []
    class RoomSocket extends EventEmitter {
      get volatile() {
        return { emit: vi.fn() }
      }
      connected = false
      auth: unknown = {}
      constructor(readonly number: number) {
        super()
      }
      connect() {
        this.connected = true
        super.emit("connect")
        return this
      }
      disconnect() {
        if (this.connected) {
          this.connected = false
          super.emit("disconnect")
        }
        return this
      }
      timeout() {
        return {
          emit: (
            name: string,
            body: { resourceId: string },
            ack: (error: Error | null, value?: { status: string }) => void
          ) => {
            commands.push({
              socket: this.number,
              name,
              resourceId: body.resourceId,
            })
            ack(name === "room.leave.v1" ? new Error("timeout") : null, {
              status: "accepted",
            })
          },
        }
      }
    }
    const sockets: RoomSocket[] = []
    const mint = vi
      .fn()
      .mockResolvedValueOnce("first")
      .mockResolvedValue("fresh")
    const transport = createInboxTransport({
      mint,
      random: () => 0.5,
      recover: async () => undefined,
      connect: () => {
        const socket = new RoomSocket(sockets.length)
        sockets.push(socket)
        return socket as unknown as Socket
      },
    })
    const latest = randomUUID()
    transport.select(conversationId)
    await transport.start()
    await vi.advanceTimersByTimeAsync(0)
    transport.select(latest)
    await vi.advanceTimersByTimeAsync(1000)
    expect(mint).toHaveBeenCalledTimes(2)
    expect(commands).toEqual([
      { socket: 0, name: "room.join.v1", resourceId: conversationId },
      { socket: 0, name: "room.leave.v1", resourceId: conversationId },
      { socket: 1, name: "room.join.v1", resourceId: latest },
    ])
    expect(sockets[0].connected).toBe(false)
    expect(sockets[0].eventNames()).toEqual([])
    transport.close()
    expect(vi.getTimerCount()).toBe(0)
  })
  it("aborts a stalled HTTP recovery at its deadline and on unmount without creating a poll loop", async () => {
    vi.useFakeTimers()
    const signals: AbortSignal[] = []
    const recover = vi.fn(
      (signal: AbortSignal) =>
        new Promise<void>((resolve) => {
          signals.push(signal)
          signal.addEventListener("abort", () => resolve(), { once: true })
        })
    )
    const transport = createInboxTransport({
      mint: async () => {
        throw new Error("offline")
      },
      recover,
    })
    transport.resume()
    await vi.advanceTimersByTimeAsync(200)
    expect(signals[0].aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(signals[0].aborted).toBe(true)
    transport.resume()
    await vi.advanceTimersByTimeAsync(200)
    transport.close()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(signals[1].aborted).toBe(true)
    expect(recover).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })
})
