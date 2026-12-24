import { io, type Socket } from "socket.io-client"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"
import { generateClientEventId } from "@/features/inbox/client-event-id"
import { InboxEventState } from "@/features/inbox/realtime/event-state"
import {
  SOCKET_NAMESPACE,
  SOCKET_PATH,
  ephemeralEventSchema,
  PRESENCE_HEARTBEAT_MS,
  type RoomAckV1,
} from "@/lib/contracts/realtime/socket-v1"
import type { CommandEmitter } from "@/features/inbox/realtime/command-transport"

export type InboxEphemeralState = Readonly<{
  typing: boolean
  connected: boolean
}>

export async function mintInboxTicket(signal: AbortSignal): Promise<string> {
  const csrf = await getBrowserMutationCsrfHeader(signal)
  if (signal.aborted) throw new Error("Cancelled")
  const response = await fetch("/api/v1/socket-ticket", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...csrf,
    },
    body: "{}",
  })
  if (!response.ok) throw new Error("Realtime unavailable")
  const payload = (await response.json()) as {
    data?: { ticket?: unknown; expiresInSeconds?: unknown }
  }
  if (
    payload.data?.expiresInSeconds !== 60 ||
    typeof payload.data.ticket !== "string" ||
    payload.data.ticket.length > 2048
  )
    throw new Error("Realtime unavailable")
  return payload.data.ticket
}

type TransportOptions = {
  ephemeral?(state: InboxEphemeralState): void
  recovered?(): void
  recover(signal: AbortSignal): Promise<boolean | void>
  mint?: typeof mintInboxTicket
  connect?: (ticket: string) => Socket
  random?: () => number
}

/** One bounded connection lifecycle per mounted Inbox. HTTP remains usable independently. */
export function createInboxTransport(options: TransportOptions) {
  const events = new InboxEventState()
  let socket: Socket | null = null
  let selected: string | null = null
  let disposed = false
  let attempts = 0
  let connecting = false
  let mintAbort: AbortController | null = null
  let recoveryAbort: AbortController | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let recoveryTimer: ReturnType<typeof setTimeout> | undefined
  let recoveryRunning = false
  let recoveryPending = false
  let recoveryWindow = Date.now()
  let recoveryCount = 0
  let roomGeneration = 0
  let joined: string | null = null
  let roomBusy = false
  let visible = true
  let typingInputAt = 0
  let typingSent = false
  let typingSentAt = 0
  let presenceSentAt = 0
  let typingExpires = 0
  let presenceExpires = 0
  let lastState = ""
  let commandBusy = false
  const publishState = () => {
    const typing =
      visible && Boolean(socket?.connected) && typingExpires > Date.now()
    const connected =
      visible && Boolean(socket?.connected) && presenceExpires > Date.now()
    const state = `${typing}:${connected}`
    if (state !== lastState) {
      lastState = state
      options.ephemeral?.({ typing, connected })
    }
  }
  const clearEphemeral = () => {
    typingExpires = 0
    presenceExpires = 0
    typingInputAt = 0
    typingSent = false
    presenceSentAt = 0
    publishState()
  }
  const ephemeral = (
    kind: "typing" | "presence",
    active: boolean,
    conversationId = joined
  ) => {
    if (socket?.connected && conversationId)
      socket.volatile.emit(`${kind}.set.v1`, { conversationId, active })
  }
  const tick = () => {
    publishState()
    if (
      disposed ||
      !visible ||
      !joined ||
      joined !== selected ||
      !socket?.connected ||
      roomBusy
    )
      return
    const now = Date.now()
    if (now - presenceSentAt >= PRESENCE_HEARTBEAT_MS) {
      ephemeral("presence", true)
      presenceSentAt = now
      return
    }
    const active = typingInputAt > 0 && now - typingInputAt < 4000
    if (active !== typingSent || (active && now - typingSentAt >= 3000)) {
      ephemeral("typing", active)
      typingSent = active
      typingSentAt = now
    }
  }
  const ephemeralTimer = setInterval(tick, 500)
  const connect =
    options.connect ??
    ((ticket) =>
      io(SOCKET_NAMESPACE, {
        path: SOCKET_PATH,
        transports: ["websocket"],
        upgrade: false,
        reconnection: false,
        autoConnect: false,
        timeout: 5000,
        forceNew: true,
        auth: { ticket },
      }))
  const recover = () => {
    if (disposed) return
    recoveryPending = true
    if (recoveryRunning || recoveryTimer) return
    if (Date.now() - recoveryWindow >= 60_000) {
      recoveryWindow = Date.now()
      recoveryCount = 0
    }
    const delay =
      recoveryCount >= 20
        ? Math.max(200, 60_000 - (Date.now() - recoveryWindow))
        : 200
    recoveryTimer = setTimeout(() => {
      recoveryTimer = undefined
      if (disposed || !recoveryPending) return
      if (Date.now() - recoveryWindow >= 60_000) {
        recoveryWindow = Date.now()
        recoveryCount = 0
      }
      recoveryPending = false
      recoveryRunning = true
      recoveryCount += 1
      recoveryAbort = new AbortController()
      const signal = recoveryAbort.signal
      const deadline = setTimeout(() => recoveryAbort?.abort(), 15_000)
      void options
        .recover(signal)
        .then((more) => {
          if (!disposed && !signal.aborted) options.recovered?.()
          if (more && !signal.aborted) recoveryPending = true
        })
        .catch(() => undefined)
        .finally(() => {
          clearTimeout(deadline)
          recoveryAbort = null
          recoveryRunning = false
          if (recoveryPending) recover()
        })
    }, delay)
  }
  const join = () => {
    const active = socket
    if (!active?.connected || roomBusy || joined === selected) return
    roomBusy = true
    const generation = roomGeneration
    const previous = joined
    const issue = (name: string, resourceId: string) =>
      new Promise<boolean>((resolve) => {
        active.timeout(5000).emit(
          name,
          {
            resourceType: "conversation",
            resourceId,
            clientEventId: generateClientEventId("room"),
          },
          (error: Error | null, ack?: RoomAckV1) =>
            resolve(!error && ack?.status === "accepted")
        )
      })
    void (async () => {
      if (previous && !(await issue("room.leave.v1", previous))) {
        // An uncertain leave must not retain a forgotten private subscription.
        active.disconnect()
        return
      }
      if (active === socket) joined = null
      if (
        disposed ||
        active !== socket ||
        !active.connected ||
        generation !== roomGeneration
      )
        return
      const target = selected
      if (target && (await issue("room.join.v1", target))) {
        joined = target
        presenceSentAt = 0
      }
      recover()
    })().finally(() => {
      roomBusy = false
      // A rapid selection change is serialized, never an unbounded command queue.
      if (!disposed && generation !== roomGeneration) join()
    })
  }
  const scheduleReconnect = () => {
    if (disposed || reconnectTimer || attempts >= 8) return
    const delay =
      Math.min(30_000, 1000 * 2 ** Math.min(attempts - 1, 5)) *
      (0.8 + (options.random ?? Math.random)() * 0.4)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined
      void start()
    }, delay)
  }
  const releaseSocket = () => {
    if (!socket) return
    socket.removeAllListeners()
    socket.auth = {}
    socket.disconnect()
    socket = null
  }
  const start = async () => {
    if (disposed || connecting || socket?.connected || attempts >= 8) return
    connecting = true
    attempts += 1
    mintAbort = new AbortController()
    const deadline = setTimeout(() => mintAbort?.abort(), 8000)
    try {
      const ticket = await (options.mint ?? mintInboxTicket)(mintAbort.signal)
      if (disposed) return
      releaseSocket()
      const active = connect(ticket)
      socket = active
      active.on("connect", () => {
        active.auth = {}
        joined = null
        join()
        recover()
      })
      active.on("disconnect", () => {
        active.auth = {}
        joined = null
        clearEphemeral()
        roomGeneration += 1
        recover()
        scheduleReconnect()
      })
      active.on("connect_error", () => {
        active.auth = {}
        scheduleReconnect()
      })
      active.on("server.error.v1", () => recover())
      for (const name of ["typing.changed.v1", "presence.changed.v1"]) {
        active.on(name, (raw: unknown) => {
          const parsed = ephemeralEventSchema.safeParse(raw)
          if (
            !parsed.success ||
            parsed.data.name !== name ||
            parsed.data.conversationId !== selected ||
            selected !== joined ||
            !visible
          )
            return
          const expires = parsed.data.active
            ? Math.min(
                Date.parse(parsed.data.expiresAt),
                Date.now() + (name === "typing.changed.v1" ? 8000 : 30_000)
              )
            : 0
          if (name === "typing.changed.v1") typingExpires = expires
          else presenceExpires = expires
          publishState()
        })
      }
      for (const name of ["message.created.v1", "message.read.v1"]) {
        active.on(name, (raw: unknown) => {
          const accepted = events.accept(raw)
          if (accepted?.event.name === name) recover()
        })
      }
      active.connect()
    } catch {
      scheduleReconnect()
    } finally {
      connecting = false
      clearTimeout(deadline)
      mintAbort = null
    }
  }
  const emitCommand: CommandEmitter = async (name, envelope) => {
    const active = socket
    if (
      disposed ||
      !active?.connected ||
      joined !== envelope.command.conversationId ||
      commandBusy
    )
      return null
    commandBusy = true
    try {
      return await new Promise<RoomAckV1 | null>((resolve) => {
        // Volatile prevents a packet entering Socket.IO's disconnected sendBuffer.
        active.volatile
          .timeout(5000)
          .emit(name, envelope, (error: Error | null, ack?: RoomAckV1) =>
            resolve(error ? null : (ack ?? null))
          )
      })
    } finally {
      commandBusy = false
    }
  }
  return Object.freeze({
    start,
    emitCommand,
    typing(active: boolean) {
      typingInputAt = active && visible ? Date.now() : 0
      if (!active && typingSent) {
        ephemeral("typing", false)
        typingSent = false
      }
    },
    visibility(active: boolean) {
      if (visible === active) return
      visible = active
      if (!active) {
        ephemeral("presence", false)
        clearEphemeral()
      } else {
        presenceSentAt = 0
        tick()
      }
    },
    select(conversationId: string | null) {
      if (selected === conversationId) return
      ephemeral("presence", false)
      clearEphemeral()
      selected = conversationId
      roomGeneration += 1
      join()
    },
    resume() {
      recover()
      if (!socket?.connected) scheduleReconnect()
    },
    close() {
      ephemeral("presence", false)
      disposed = true
      roomGeneration += 1
      clearTimeout(reconnectTimer)
      clearTimeout(recoveryTimer)
      clearInterval(ephemeralTimer)
      clearEphemeral()
      mintAbort?.abort()
      recoveryAbort?.abort()
      releaseSocket()
      events.clear()
    },
  })
}
