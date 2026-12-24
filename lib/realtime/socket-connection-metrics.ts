const SLOT = Symbol.for("jnbk.realtime.socket.connection-metrics.v1")

type Metrics = Readonly<{
  connectedUsers: () => number | null
  socketConnections: () => number | null
}>

type Scope = typeof globalThis & { [SLOT]?: Metrics }

export function registerSocketConnectionMetrics(metrics: Metrics): void {
  const scope = globalThis as Scope
  if (scope[SLOT]) {
    throw new Error("Socket connection metrics already registered")
  }
  scope[SLOT] = metrics
}

export function clearSocketConnectionMetrics(): void {
  delete (globalThis as Scope)[SLOT]
}

export function getConnectedUserCount(): number | null {
  return (globalThis as Scope)[SLOT]?.connectedUsers() ?? null
}

export function getSocketConnectionCount(): number | null {
  return (globalThis as Scope)[SLOT]?.socketConnections() ?? null
}
