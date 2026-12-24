// @vitest-environment node
import { randomUUID } from "node:crypto"
import { EventEmitter } from "node:events"
import type { Server as HttpServer, IncomingMessage } from "node:http"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { RealtimeRuntime } from "@/lib/realtime/runtime-port"
import type { ConversationRealtimeOutboxDocument } from "@/lib/db/repositories/conversation-realtime-outbox-document"
import { parseStrictJsonObjectFromText } from "@/lib/api/v1/strict-json-object"

const serverMocks = vi.hoisted(() => ({
  namespace: null as unknown,
  options: null as unknown,
}))
vi.mock("socket.io", () => ({
  Server: class {
    engine = { clientsCount: 0 }
    constructor(_http: unknown, options: unknown) {
      serverMocks.options = options
    }
    use() {}
    of() {
      return serverMocks.namespace
    }
    close(done: () => void) {
      done()
    }
  },
}))
import {
  attachSocketServer,
  socketRequestHeaders,
  socketTextDecoder,
  validSocketRequestUrl,
} from "@/lib/realtime/socket-server"

const identity = {
  userId: randomUUID(),
  sessionId: randomUUID(),
  securityVersion: 1,
  networkDigest: "opaque",
}
const conversationId = randomUUID()
const claim = {
  recipientKey: conversationId,
} as ConversationRealtimeOutboxDocument
const event = {
  name: "message.read.v1",
  eventId: randomUUID(),
  conversationId,
  resourceVersion: 2,
  versionScope: "reader",
  reader: { role: "provider", displayName: "Studio", avatarUrl: null },
  throughMessageId: randomUUID(),
  throughSequence: 1,
  serverTime: new Date().toISOString(),
}
class FakeSocket {
  on = vi.fn()
  get volatile() {
    return this
  }
  id = randomUUID()
  connected = true
  conn = { transport: { writable: true } }
  data = { identity }
  rooms = new Set<string>([
    this.id,
    `user:${identity.userId}`,
    `conversation:${conversationId}`,
  ])
  inbound: ((name: string, ...args: unknown[]) => void) | undefined
  emit = vi.fn()
  join = vi.fn(async (room: string) => {
    this.rooms.add(room)
  })
  leave = vi.fn(async (room: string) => {
    this.rooms.delete(room)
  })
  disconnect = vi.fn(() => {
    this.connected = false
  })
  onAny(callback: (name: string, ...args: unknown[]) => void) {
    this.inbound = callback
  }
}
let close: (() => Promise<void>) | undefined
afterEach(async () => {
  await close?.()
  close = undefined
  vi.useRealTimers()
})
function harness(automaticDispatch = false) {
  const namespace = Object.assign(new EventEmitter(), {
    sockets: new Map<string, FakeSocket>(),
    use: vi.fn(),
  })
  serverMocks.namespace = namespace
  const runtime = {
    command: vi.fn(),
    ephemeralActor: vi.fn().mockResolvedValue(null),
    typingLimit: vi.fn().mockResolvedValue({ outcome: "allowed" }),
    presenceLimit: vi.fn().mockResolvedValue({ outcome: "allowed" }),
    drain: vi.fn(),
    current: vi.fn().mockResolvedValue(true),
    roomLimit: vi.fn().mockResolvedValue({ outcome: "allowed" }),
    roomVersion: vi.fn().mockResolvedValue(9),
    claim: vi.fn().mockResolvedValueOnce(claim).mockResolvedValue(null),
    currentClaim: vi.fn().mockResolvedValue(true),
    recipients: vi.fn().mockResolvedValue([identity.userId]),
    project: vi.fn().mockResolvedValue(event),
    sent: vi.fn().mockResolvedValue(true),
    failed: vi.fn().mockResolvedValue(true),
    validPacketJson: (text: string) =>
      parseStrictJsonObjectFromText(`{"packet":${text}}`).ok,
  }
  const transport = attachSocketServer(
    { closeAllConnections: vi.fn() } as unknown as HttpServer,
    runtime as unknown as RealtimeRuntime,
    { automaticDispatch }
  )
  close = transport.close
  const socket = new FakeSocket()
  namespace.sockets.set(socket.id, socket)
  namespace.emit("connection", socket)
  return { runtime, transport, namespace, socket }
}
const room = () => ({
  resourceType: "conversation",
  resourceId: conversationId,
  clientEventId: randomUUID(),
})
const flush = async () => {
  for (let i = 0; i < 15; i += 1) await Promise.resolve()
}

describe("bounded Socket.IO private transport", () => {
  it("dispatches valid durable commands through the shared runtime and preserves committed results and definitive rejections", async () => {
    const { socket, runtime } = harness()
    const send = {
      idempotencyKey: randomUUID(),
      command: {
        conversationId,
        clientEventId: randomUUID(),
        expectedConversationVersion: 9,
        body: "Hello",
      },
    }
    const committed = {
      clientEventId: send.command.clientEventId,
      status: "accepted",
      requestId: randomUUID(),
      serverTime: new Date().toISOString(),
      result: { messageId: randomUUID() },
    }
    runtime.command.mockResolvedValueOnce(committed)
    const ack = vi.fn()
    socket.inbound!("message.send.v1", send, ack)
    await flush()
    expect(runtime.command).toHaveBeenCalledWith(
      identity,
      "message.send.v1",
      send
    )
    expect(ack).toHaveBeenCalledWith(committed)
    const read = {
      idempotencyKey: randomUUID(),
      command: {
        conversationId,
        clientEventId: randomUUID(),
        throughMessageId: randomUUID(),
      },
    }
    const rejected = { status: "rejected", code: "AUTHORIZATION_DENIED" }
    runtime.command.mockResolvedValueOnce(rejected)
    socket.inbound!("message.read.v1", read, ack)
    await flush()
    expect(runtime.command).toHaveBeenLastCalledWith(
      identity,
      "message.read.v1",
      read
    )
    expect(ack).toHaveBeenLastCalledWith(rejected)
  })
  it("recomputes a presence stop next pass when the preceding volatile typing stop makes the transport nonwritable", async () => {
    vi.useFakeTimers()
    const { socket, runtime, namespace } = harness()
    const recipient = new FakeSocket()
    recipient.data = { identity: { ...identity, userId: randomUUID() } }
    namespace.sockets.set(recipient.id, recipient)
    runtime.ephemeralActor.mockImplementation(
      async (actor: typeof identity) => ({
        role: actor.userId === identity.userId ? "requester" : "provider",
        displayName: "Participant",
        avatarUrl: null,
      })
    )
    const ack = vi.fn()
    socket.inbound!("presence.set.v1", { conversationId, active: true }, ack)
    await flush()
    socket.inbound!("typing.set.v1", { conversationId, active: true }, ack)
    await flush()
    await vi.advanceTimersByTimeAsync(1000)
    recipient.emit.mockClear()
    recipient.emit.mockImplementation(() => {
      recipient.conn.transport.writable = false
    })
    socket.inbound!("presence.set.v1", { conversationId, active: false }, ack)
    await flush()
    await vi.advanceTimersByTimeAsync(1000)
    expect(recipient.emit).toHaveBeenCalledWith(
      "typing.changed.v1",
      expect.objectContaining({ active: false })
    )
    recipient.conn.transport.writable = true
    await vi.advanceTimersByTimeAsync(1000)
    expect(recipient.emit).toHaveBeenCalledWith(
      "presence.changed.v1",
      expect.objectContaining({ active: false })
    )
  })
  it("lets a presence stop clear the lease while a typing command awaits its limiter", async () => {
    vi.useFakeTimers()
    const { socket, runtime, namespace } = harness()
    const recipient = new FakeSocket()
    recipient.data = { identity: { ...identity, userId: randomUUID() } }
    namespace.sockets.set(recipient.id, recipient)
    runtime.ephemeralActor.mockImplementation(
      async (actor: typeof identity) => ({
        role: actor.userId === identity.userId ? "requester" : "provider",
        displayName: "Participant",
        avatarUrl: null,
      })
    )
    socket.inbound!(
      "presence.set.v1",
      { conversationId, active: true },
      vi.fn()
    )
    await flush()
    let finish!: (result: { outcome: string }) => void
    runtime.typingLimit.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    socket.inbound!("typing.set.v1", { conversationId, active: true }, vi.fn())
    await flush()
    const stop = vi.fn()
    socket.inbound!("presence.set.v1", { conversationId, active: false }, stop)
    await flush()
    expect(stop).toHaveBeenCalledWith(
      expect.objectContaining({ status: "accepted" })
    )
    finish({ outcome: "allowed" })
    await flush()
    await vi.advanceTimersByTimeAsync(1000)
    expect(recipient.emit).toHaveBeenCalledWith(
      "presence.changed.v1",
      expect.objectContaining({ active: false })
    )
    expect(recipient.emit).not.toHaveBeenCalledWith(
      "typing.changed.v1",
      expect.objectContaining({ active: true })
    )
  })
  it("pins the single websocket transport, compression, frame cap and heartbeat", () => {
    harness()
    expect(serverMocks.options).toMatchObject({
      path: "/socket.io",
      transports: ["websocket"],
      allowUpgrades: false,
      serveClient: false,
      perMessageDeflate: false,
      httpCompression: false,
      maxHttpBufferSize: 16384,
      pingInterval: 25000,
      pingTimeout: 20000,
    })
  })
  it("rejects query credentials, polling, arbitrary paths and duplicate security headers", () => {
    expect(validSocketRequestUrl("/socket.io/?EIO=4&transport=websocket")).toBe(
      true
    )
    for (const url of [
      "/socket.io/?EIO=4&transport=polling",
      "/socket.io/?EIO=4&transport=websocket&ticket=private",
      "/socket.io/other?EIO=4&transport=websocket",
      "/socket.io/?EIO=4&EIO=4&transport=websocket",
    ])
      expect(validSocketRequestUrl(url)).toBe(false)
    expect(
      socketRequestHeaders({
        rawHeaders: [
          "Origin",
          "https://jnbk.sa",
          "origin",
          "https://attacker.invalid",
        ],
      } as IncomingMessage)
    ).toBeNull()
  })
  it("rejects binary assembly, duplicate/prototype keys, excess nesting and over-limit packets before dispatch", () => {
    const Decoder = socketTextDecoder(
      (text) => parseStrictJsonObjectFromText(`{"packet":${text}}`).ok
    )
    const parser = new Decoder()
    for (const raw of [
      Buffer.from("binary"),
      '51-/v1,["room.join.v1"]',
      '2/v1,["room.join.v1",{"resourceId":"a","resourceId":"b"}]',
      '2/v1,["room.join.v1",{"__proto__":{}}]',
      `2/v1,["${"x".repeat(16384)}"]`,
    ])
      expect(() => parser.add(raw)).toThrow()
    parser.destroy()
  })
  it("generic room denial reveals no existence and unknown commands cannot mutate", async () => {
    const { socket, runtime } = harness()
    runtime.roomVersion.mockResolvedValue(null)
    const ack = vi.fn()
    socket.inbound!("room.join.v1", room(), ack)
    await flush()
    expect(ack).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: "rejected",
        code: "SOCKET_ROOM_DENIED",
      })
    )
    expect(socket.join).toHaveBeenCalledTimes(1) // Only server-derived user room.
    socket.inbound!("message.send.v1", room(), ack)
    await flush()
    expect(ack).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: "VALIDATION_FAILED" })
    )
    expect(runtime.roomVersion).toHaveBeenCalledTimes(1)
    expect(runtime.command).not.toHaveBeenCalled()
  })
  it("strict room schema rejects extra fields and shared limit failure closes probing", async () => {
    const { socket, runtime } = harness()
    const ack = vi.fn()
    socket.inbound!("room.join.v1", { ...room(), userId: identity.userId }, ack)
    await flush()
    expect(ack).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: "VALIDATION_FAILED" })
    )
    runtime.roomLimit.mockResolvedValue({ outcome: "limited" })
    socket.inbound!("room.join.v1", room(), ack)
    await flush()
    expect(ack).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: "RATE_LIMITED" })
    )
    expect(runtime.roomVersion).not.toHaveBeenCalled()
  })
  it("current recipient projection and current CAS claim precede every emit", async () => {
    const { socket, runtime, transport } = harness()
    await transport.dispatchOnce()
    expect(socket.emit).toHaveBeenCalledWith("message.read.v1", event)
    expect(runtime.project.mock.invocationCallOrder[0]).toBeLessThan(
      runtime.currentClaim.mock.invocationCallOrder[0]
    )
    expect(runtime.currentClaim.mock.invocationCallOrder[0]).toBeLessThan(
      socket.emit.mock.invocationCallOrder[0]
    )
    expect(runtime.sent).toHaveBeenCalledOnce()
  })
  it.each(["unjoined", "revoked", "stale lease"])(
    "does not emit to %s recipients",
    async (condition) => {
      const { socket, runtime, transport } = harness()
      if (condition === "unjoined")
        socket.rooms.delete(`conversation:${conversationId}`)
      if (condition === "revoked") {
        runtime.project.mockResolvedValue(null)
        runtime.current.mockResolvedValue(false)
      }
      if (condition === "stale lease")
        runtime.currentClaim.mockResolvedValue(false)
      await transport.dispatchOnce()
      expect(socket.emit).not.toHaveBeenCalled()
      if (condition === "revoked") expect(socket.disconnect).toHaveBeenCalled()
      if (condition === "stale lease")
        expect(runtime.sent).not.toHaveBeenCalled()
    }
  )
  it("failed emit records retry without changing the committed domain result", async () => {
    const { socket, runtime, transport } = harness()
    socket.emit.mockImplementation(() => {
      throw new Error("transport unavailable")
    })
    await transport.dispatchOnce()
    expect(runtime.failed).toHaveBeenCalledWith(expect.any(String), claim)
    expect(runtime.sent).not.toHaveBeenCalled()
    expect(runtime.claim).toHaveBeenCalledTimes(2)
  })
  it("disconnects a slow consumer before its bounded transport queue can grow", async () => {
    const { socket, transport } = harness()
    socket.conn.transport.writable = false
    await transport.dispatchOnce()
    expect(socket.disconnect).toHaveBeenCalledOnce()
    expect(socket.emit).not.toHaveBeenCalled()
  })
  it("stops timers and refuses new claims after drain", async () => {
    vi.useFakeTimers()
    const { runtime, transport } = harness()
    await transport.close()
    await transport.dispatchOnce()
    expect(runtime.drain).toHaveBeenCalledOnce()
    expect(runtime.claim).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
  it("automatically dispatches bounded batches without overlapping a slow batch and cancels scheduling on drain", async () => {
    vi.useFakeTimers()
    const { runtime, transport } = harness(true)
    let finishProjection: (() => void) | undefined
    runtime.claim.mockResolvedValue(claim)
    runtime.project.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishProjection = () => resolve(event)
        })
    )
    await vi.advanceTimersByTimeAsync(1000)
    expect(runtime.claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(runtime.claim).toHaveBeenCalledTimes(1)
    finishProjection!()
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.claim).toHaveBeenCalledTimes(8)
    expect(runtime.sent).toHaveBeenCalledTimes(8)
    await vi.advanceTimersByTimeAsync(999)
    expect(runtime.claim).toHaveBeenCalledTimes(8)
    await vi.advanceTimersByTimeAsync(1)
    expect(runtime.claim).toHaveBeenCalledTimes(16)
    await transport.close()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(runtime.claim).toHaveBeenCalledTimes(16)
    expect(vi.getTimerCount()).toBe(0)
  })
})
