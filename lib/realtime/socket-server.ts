import { randomUUID } from "node:crypto"
import type { IncomingMessage, Server as HttpServer } from "node:http"
import { Server, type Socket } from "socket.io"
import { Decoder, Encoder, protocol } from "socket.io-parser"
import {
  SOCKET_MAX_BYTES,
  SOCKET_NAMESPACE,
  SOCKET_PATH,
  roomCommandSchema,
  socketSendCommandSchema,
  socketReadCommandSchema,
  ephemeralSetSchema,
  realtimeEventSchema,
  type RoomAckV1,
  type SocketErrorCode,
} from "@/lib/contracts/realtime/socket-v1"
import type {
  RealtimeRuntime,
  SocketConnection,
} from "@/lib/realtime/runtime-port"
import { ConversationEphemera } from "@/lib/realtime/conversation-ephemera"
import {
  clearSocketConnectionMetrics,
  registerSocketConnectionMetrics,
} from "@/lib/realtime/socket-connection-metrics"

export const SOCKET_BOUNDS = Object.freeze({
  connections: 1000,
  perUser: 8,
  pending: 64,
  rooms: 16,
  batch: 8,
  dispatchMs: 1000,
  sweepMs: 15_000,
  drainMs: 20_000,
})
type ConnectionSocket = Socket & {
  data: {
    identity?: SocketConnection
    commandBusy?: boolean
    typingBusy?: boolean
    presenceBusy?: boolean
  }
}

export function socketRequestHeaders(req: IncomingMessage): Headers | null {
  const headers = new Headers()
  const seen = new Set<string>()
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const key = req.rawHeaders[i].toLowerCase()
    // Reject duplicate security headers instead of accepting Node's merged value.
    if (
      [
        "host",
        "origin",
        "x-forwarded-host",
        "x-forwarded-proto",
        "x-forwarded-for",
        "cf-connecting-ip",
        "x-jnbk-ingress",
      ].includes(key) &&
      seen.has(key)
    )
      return null
    seen.add(key)
    headers.append(key, req.rawHeaders[i + 1])
  }
  return headers
}

export function validSocketRequestUrl(value: string | undefined): boolean {
  if (!value || !value.startsWith("/socket.io")) return false
  try {
    const url = new URL(value, "http://socket.invalid")
    if (url.pathname !== SOCKET_PATH && url.pathname !== `${SOCKET_PATH}/`)
      return false
    const keys = [...url.searchParams.keys()]
    return (
      keys.length <= 3 &&
      new Set(keys).size === keys.length &&
      keys.every((key) => ["EIO", "transport", "t"].includes(key)) &&
      url.searchParams.get("EIO") === "4" &&
      url.searchParams.get("transport") === "websocket" &&
      !url.hash
    )
  } catch {
    return false
  }
}

export function socketTextDecoder(validJson: (text: string) => boolean) {
  return class TextOnlyDecoder extends Decoder {
    constructor() {
      super({ maxAttachments: 0 })
    }
    override add(packet: unknown): void {
      if (
        typeof packet !== "string" ||
        Buffer.byteLength(packet) > SOCKET_MAX_BYTES
      )
        throw new Error("Invalid packet")
      // No binary assembly, arbitrary namespace, or duplicate/prototype JSON keys.
      const parsed = /^[0-4](?:\/v1,)?[0-9]*([\s\S]*)$/u.exec(packet)
      if (!parsed || (parsed[1] !== "" && !validJson(parsed[1])))
        throw new Error("Invalid packet")
      super.add(packet)
    }
  }
}

export function attachSocketServer(
  http: HttpServer,
  runtime: RealtimeRuntime,
  options: { automaticDispatch?: boolean } = {}
) {
  let pending = 0
  let stopped = false
  const handlers = new Set<Promise<void>>()
  const ephemera = new ConversationEphemera()
  const io = new Server(http, {
    path: SOCKET_PATH,
    transports: ["websocket"],
    allowUpgrades: false,
    serveClient: false,
    perMessageDeflate: false,
    httpCompression: false,
    maxHttpBufferSize: SOCKET_MAX_BYTES,
    pingInterval: 25_000,
    pingTimeout: 20_000,
    connectTimeout: 5000,
    parser: {
      protocol,
      Encoder,
      Decoder: socketTextDecoder(runtime.validPacketJson),
    },
    allowRequest: (req, done) => {
      const headers = socketRequestHeaders(req)
      if (
        stopped ||
        pending >= SOCKET_BOUNDS.pending ||
        io.engine.clientsCount >= SOCKET_BOUNDS.connections ||
        !validSocketRequestUrl(req.url) ||
        !headers
      )
        return done("Forbidden", false)
      pending += 1
      void runtime
        .allowRequest(headers)
        .then(
          (allowed) => done(allowed ? null : "Forbidden", allowed && !stopped),
          () => done("Forbidden", false)
        )
        .finally(() => {
          pending -= 1
        })
    },
  })
  io.use((_socket, next) => next(new Error("SOCKET_TICKET_INVALID")))
  const namespace = io.of(SOCKET_NAMESPACE)
  registerSocketConnectionMetrics({
    connectedUsers: () => {
      const userIds = new Set<string>()
      for (const socket of namespace.sockets.values()) {
        const userId = socket.data.identity?.userId
        if (userId) {
          userIds.add(userId)
        }
      }
      return userIds.size
    },
    socketConnections: () => namespace.sockets.size,
  })
  namespace.use((socket: ConnectionSocket, next) => {
    const auth: unknown = socket.handshake.auth
    socket.handshake.auth = {}
    const headers = socketRequestHeaders(socket.request)
    if (
      !headers ||
      !auth ||
      typeof auth !== "object" ||
      Array.isArray(auth) ||
      Object.keys(auth).join() !== "ticket"
    )
      return next(new Error("SOCKET_TICKET_INVALID"))
    const ticket = (auth as { ticket: unknown }).ticket
    void runtime
      .authenticate(ticket, headers)
      .then((identity) => {
        if (
          stopped ||
          namespace.sockets.size >= SOCKET_BOUNDS.connections ||
          [...namespace.sockets.values()].filter(
            (row) => row.data.identity?.userId === identity.userId
          ).length >= SOCKET_BOUNDS.perUser
        )
          throw new Error()
        socket.data.identity = identity
        // Cookie credentials and the short-lived ticket are not connection state.
        delete socket.handshake.headers.cookie
        delete socket.request.headers.cookie
        socket.request.rawHeaders = []
        next()
      })
      .catch(() => next(new Error("SOCKET_TICKET_INVALID")))
  })

  const reject = (
    code: SocketErrorCode,
    clientEventId: string | null = null
  ): RoomAckV1 => ({
    clientEventId,
    status: "rejected",
    code,
    requestId: randomUUID(),
    serverTime: new Date().toISOString(),
  })
  namespace.on("connection", (socket: ConnectionSocket) => {
    const identity = socket.data.identity!
    void socket.join(`user:${identity.userId}`)
    socket.on("disconnect", () => ephemera.remove(socket.id))
    socket.onAny((name: string, ...args: unknown[]) => {
      const busyKey =
        name === "typing.set.v1"
          ? "typingBusy"
          : name === "presence.set.v1"
            ? "presenceBusy"
            : "commandBusy"
      const callback =
        typeof args[args.length - 1] === "function"
          ? (args.pop() as (ack: RoomAckV1) => void)
          : null
      const reply = (ack: RoomAckV1) => {
        if (!socket.connected) return
        if (!socket.conn.transport.writable) {
          socket.disconnect(true)
          return
        }
        if (callback) callback(ack)
        else
          socket.emit("server.error.v1", {
            code: ack.code ?? "VALIDATION_FAILED",
            requestId: ack.requestId,
            serverTime: ack.serverTime,
          })
      }
      if (
        stopped ||
        socket.data[busyKey] ||
        handlers.size >= SOCKET_BOUNDS.connections
      ) {
        reply(reject("RATE_LIMITED"))
        return
      }
      socket.data[busyKey] = true
      const task = (async () => {
        if (stopped || !(await runtime.current(identity))) {
          socket.disconnect(true)
          return
        }
        if (name === "message.send.v1" || name === "message.read.v1") {
          const schema =
            name === "message.send.v1"
              ? socketSendCommandSchema
              : socketReadCommandSchema
          const parsed = args.length === 1 ? schema.safeParse(args[0]) : null
          if (!parsed?.success) {
            reply(reject("VALIDATION_FAILED"))
            return
          }
          reply(await runtime.command(identity, name, parsed.data))
          return
        }
        if (name === "typing.set.v1" || name === "presence.set.v1") {
          const parsed =
            args.length === 1 ? ephemeralSetSchema.safeParse(args[0]) : null
          if (!parsed?.success) {
            reply(reject("VALIDATION_FAILED"))
            return
          }
          const { conversationId, active } = parsed.data
          if (
            !socket.rooms.has(`conversation:${conversationId}`) ||
            !(await runtime.ephemeralActor(identity, conversationId))
          ) {
            ephemera.remove(socket.id)
            reply(reject("SOCKET_ROOM_DENIED"))
            return
          }
          const kind = name === "typing.set.v1" ? "typing" : "presence"
          const limit =
            kind === "typing"
              ? await runtime.typingLimit(identity, conversationId)
              : await runtime.presenceLimit(identity, socket.id)
          if (limit.outcome !== "allowed") {
            reply(
              reject(
                limit.outcome === "limited"
                  ? "RATE_LIMITED"
                  : "DEPENDENCY_UNAVAILABLE"
              )
            )
            return
          }
          if (stopped || !socket.connected) return
          ephemera.set(socket.id, identity, conversationId, kind, active)
          if (callback)
            reply({
              clientEventId: null,
              status: "accepted",
              requestId: randomUUID(),
              serverTime: new Date().toISOString(),
            })
          return
        }
        const limit = await runtime.roomLimit(identity, socket.id)
        if (limit.outcome !== "allowed") {
          reply(
            reject(
              limit.outcome === "limited"
                ? "RATE_LIMITED"
                : "DEPENDENCY_UNAVAILABLE"
            )
          )
          return
        }
        if (name !== "room.join.v1" && name !== "room.leave.v1") {
          reply(reject("EVENT_UNSUPPORTED"))
          return
        }
        const parsed =
          args.length === 1 ? roomCommandSchema.safeParse(args[0]) : null
        if (!parsed?.success) {
          reply(reject("VALIDATION_FAILED"))
          return
        }
        const command = parsed.data
        const room = `conversation:${command.resourceId}`
        let version: number | undefined
        if (name === "room.join.v1") {
          const authorized = await runtime.roomVersion(
            identity,
            command.resourceId
          )
          if (
            authorized === null ||
            (!socket.rooms.has(room) &&
              socket.rooms.size >= SOCKET_BOUNDS.rooms + 2)
          ) {
            reply(reject("SOCKET_ROOM_DENIED", command.clientEventId))
            return
          }
          version = authorized
          if (!socket.connected || stopped) return
          await socket.join(room)
          for (const lease of ephemera.leases.values())
            if (lease.conversationId === command.resourceId)
              ephemera.touch(lease)
        } else {
          if (
            ephemera.leases.get(socket.id)?.conversationId ===
            command.resourceId
          )
            ephemera.remove(socket.id)
          await socket.leave(room)
        }
        reply({
          clientEventId: command.clientEventId,
          status: "accepted",
          requestId: randomUUID(),
          serverTime: new Date().toISOString(),
          ...(version ? { resourceVersion: version } : {}),
        })
      })()
        .catch(() => reply(reject("DEPENDENCY_UNAVAILABLE")))
        .finally(() => {
          socket.data[busyKey] = false
          handlers.delete(task)
        })
      handlers.add(task)
    })
  })

  const worker = randomUUID()
  let dispatching: Promise<void> | null = null
  let sweeping: Promise<void> | null = null
  let dispatchTimer: ReturnType<typeof setTimeout> | undefined
  let sweepTimer: ReturnType<typeof setTimeout> | undefined
  let ephemeralTimer: ReturnType<typeof setTimeout> | undefined
  let publishingEphemera: Promise<void> | null = null
  async function publishEphemera() {
    ephemera.expire()
    const deadline = Date.now() + 1000
    let authorityReads = 0
    // Snapshot a bounded batch: continuous heartbeats cannot extend this pass.
    for (const [key, subject] of [...ephemera.dirty].slice(0, 64)) {
      // At most eight source tabs + eight counterpart tabs + one stop check.
      if (stopped || Date.now() >= deadline || authorityReads > 256 - 17) return
      ephemera.dirty.delete(key)
      let actor = null
      for (const lease of [...ephemera.leases.values()].filter(
        (row) =>
          row.identity.userId === subject.identity.userId &&
          row.conversationId === subject.conversationId
      )) {
        const source = namespace.sockets.get(lease.connectionId)
        authorityReads += 1
        const projected =
          source?.connected &&
          source.rooms.has(`conversation:${lease.conversationId}`)
            ? await runtime.ephemeralActor(lease.identity, lease.conversationId)
            : null
        if (!projected) ephemera.remove(lease.connectionId)
        else actor = projected
      }
      if (!actor) {
        authorityReads += 1
        actor = await runtime.ephemeralActor(
          subject.identity,
          subject.conversationId
        )
      }
      if (!actor) continue
      for (const recipient of namespace.sockets.values() as Iterable<ConnectionSocket>) {
        if (stopped) return
        const target = recipient.data.identity!
        if (
          target.userId === subject.identity.userId ||
          !recipient.rooms.has(`conversation:${subject.conversationId}`)
        )
          continue
        authorityReads += 1
        const viewer = await runtime.ephemeralActor(
          target,
          subject.conversationId
        )
        if (
          !viewer ||
          viewer.role === actor.role ||
          !recipient.connected ||
          !recipient.conn.transport.writable
        )
          continue
        // Recompute after awaits: a leave/stop must not resurrect an expired lease.
        const aggregate = ephemera.aggregate(subject)
        for (const kind of subject.kinds) {
          // A volatile write can make the websocket non-writable immediately.
          // Recompute that kind next pass rather than buffering or losing a
          // presence stop behind the preceding typing packet.
          if (!recipient.conn.transport.writable) {
            ephemera.touch(subject, [kind])
            continue
          }
          const until =
            kind === "typing" ? aggregate.typingUntil : aggregate.presenceUntil
          const name = `${kind}.changed.v1` as const
          recipient.volatile.emit(name, {
            name,
            conversationId: subject.conversationId,
            actor,
            active: until > Date.now(),
            expiresAt: new Date(Math.max(Date.now(), until)).toISOString(),
          })
        }
      }
    }
  }
  const scheduleEphemera = () => {
    if (stopped) return
    ephemeralTimer = setTimeout(() => {
      publishingEphemera = publishEphemera()
        .catch(() => {
          ephemera.clear()
        })
        .finally(() => {
          publishingEphemera = null
          scheduleEphemera()
        })
    }, 1000)
    ephemeralTimer.unref()
  }
  async function dispatchBatch(): Promise<void> {
    for (let i = 0; i < SOCKET_BOUNDS.batch && !stopped; i += 1) {
      const claim = await runtime.claim(worker)
      if (!claim) break
      try {
        const recipients = new Set(await runtime.recipients(claim))
        for (const socket of namespace.sockets.values() as Iterable<ConnectionSocket>) {
          const identity = socket.data.identity
          if (
            !identity ||
            !recipients.has(identity.userId) ||
            !socket.connected ||
            !socket.rooms.has(`conversation:${claim.recipientKey}`)
          )
            continue
          if (!socket.conn.transport.writable) {
            socket.disconnect(true)
            continue
          }
          const projected = await runtime.project(identity, claim)
          if (projected === "http_recovery_required") {
            if (
              !stopped &&
              socket.connected &&
              (await runtime.currentClaim(worker, claim)) &&
              socket.conn.transport.writable
            )
              socket.emit("server.error.v1", {
                code: "DEPENDENCY_UNAVAILABLE",
                requestId: randomUUID(),
                serverTime: new Date().toISOString(),
              })
            continue
          }
          if (!projected) {
            if (
              ephemera.leases.get(socket.id)?.conversationId ===
              claim.recipientKey
            )
              ephemera.remove(socket.id)
            await socket.leave(`conversation:${claim.recipientKey}`)
            if (!(await runtime.current(identity))) socket.disconnect(true)
            continue
          }
          const event = realtimeEventSchema.parse(projected)
          if (Buffer.byteLength(JSON.stringify(event)) > SOCKET_MAX_BYTES)
            throw new Error("Projection exceeds transport limit")
          if (
            stopped ||
            !socket.connected ||
            !(await runtime.currentClaim(worker, claim))
          )
            return
          if (!socket.conn.transport.writable) {
            socket.disconnect(true)
            continue
          }
          // Projection reloaded this recipient's current authority; no room-wide broadcast.
          socket.emit(event.name, event)
        }
        if (!stopped) await runtime.sent(worker, claim)
      } catch {
        await runtime.failed(worker, claim)
      }
    }
  }
  const dispatchOnce = (): Promise<void> => {
    if (stopped) return Promise.resolve()
    if (!dispatching)
      dispatching = dispatchBatch()
        .catch(() => undefined)
        .finally(() => {
          dispatching = null
        })
    return dispatching
  }
  async function sweep(): Promise<void> {
    for (const socket of namespace.sockets.values() as Iterable<ConnectionSocket>) {
      if (stopped) return
      try {
        const identity = socket.data.identity!
        if (!(await runtime.current(identity))) {
          socket.disconnect(true)
          continue
        }
        for (const room of socket.rooms) {
          if (
            room.startsWith("conversation:") &&
            (await runtime.roomVersion(identity, room.slice(13))) === null
          ) {
            if (
              ephemera.leases.get(socket.id)?.conversationId === room.slice(13)
            )
              ephemera.remove(socket.id)
            await socket.leave(room)
          }
        }
      } catch {
        socket.disconnect(true)
      }
    }
  }
  const scheduleDispatch = () => {
    if (stopped) return
    dispatchTimer = setTimeout(() => {
      void dispatchOnce().finally(scheduleDispatch)
    }, SOCKET_BOUNDS.dispatchMs)
    dispatchTimer.unref()
  }
  const scheduleSweep = () => {
    if (stopped) return
    sweepTimer = setTimeout(() => {
      sweeping = sweep().finally(() => {
        sweeping = null
        scheduleSweep()
      })
    }, SOCKET_BOUNDS.sweepMs)
    sweepTimer.unref()
  }
  if (options.automaticDispatch !== false) scheduleDispatch()
  scheduleSweep()
  scheduleEphemera()
  return Object.freeze({
    io,
    dispatchOnce,
    async close(): Promise<void> {
      if (stopped) return
      stopped = true
      runtime.drain()
      clearTimeout(dispatchTimer)
      clearTimeout(sweepTimer)
      clearTimeout(ephemeralTimer)
      let timeout: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        Promise.allSettled([
          dispatching,
          sweeping,
          publishingEphemera,
          ...handlers,
        ]),
        new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, SOCKET_BOUNDS.drainMs)
        }),
      ])
      clearTimeout(timeout)
      ephemera.clear()
      clearSocketConnectionMetrics()
      http.closeAllConnections()
      await new Promise<void>((resolve) => io.close(() => resolve()))
    },
  })
}
