import { afterEach, describe, expect, it } from "vitest"

import {
  clearSocketConnectionMetrics,
  getConnectedUserCount,
  getSocketConnectionCount,
  registerSocketConnectionMetrics,
} from "@/lib/realtime/socket-connection-metrics"

afterEach(() => {
  clearSocketConnectionMetrics()
})

describe("socket connection metrics", () => {
  it("returns null before registration", () => {
    expect(getConnectedUserCount()).toBeNull()
    expect(getSocketConnectionCount()).toBeNull()
  })

  it("returns registered counts", () => {
    registerSocketConnectionMetrics({
      connectedUsers: () => 3,
      socketConnections: () => 5,
    })

    expect(getConnectedUserCount()).toBe(3)
    expect(getSocketConnectionCount()).toBe(5)
  })
})
