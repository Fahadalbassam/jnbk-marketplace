// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import type { RealtimeRuntime } from "@/lib/realtime/runtime-port"

const SLOT = Symbol.for("jnbk.realtime.custom-server.owner.v1")
type Owner = { runtime: RealtimeRuntime | null }
type Scope = typeof globalThis & { [SLOT]?: Owner }

function clearOwner() {
  delete (globalThis as Scope)[SLOT]
}

function makeRuntimeStub(overrides: Partial<Pick<RealtimeRuntime, "drain" | "close">> = {}) {
  return {
    drain: overrides.drain ?? vi.fn(),
    close: overrides.close ?? vi.fn(async () => undefined),
  } as unknown as RealtimeRuntime
}

const lifecycleMocks = vi.hoisted(() => ({
  createRuntime: vi.fn(async () => makeRuntimeStub()),
  attach: vi.fn(() => ({ close: vi.fn(async () => undefined) })),
  order: [] as string[],
}))

vi.mock("@/lib/realtime/application-runtime", () => ({
  createRealtimeApplicationRuntime: () => {
    lifecycleMocks.order.push("createRuntime")
    return lifecycleMocks.createRuntime()
  },
}))

vi.mock("@/lib/realtime/socket-server", () => ({
  attachSocketServer: () => {
    lifecycleMocks.order.push("attach")
    return lifecycleMocks.attach()
  },
}))

vi.mock("next", () => ({
  default: vi.fn(() => ({
    prepare: async () => {
      lifecycleMocks.order.push("prepare")
    },
    getRequestHandler: () => vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  })),
}))

vi.mock("@next/env", () => ({
  default: { loadEnvConfig: vi.fn() },
}))

vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:http")>()
  return {
    ...actual,
    createServer: (...args: Parameters<typeof actual.createServer>) => {
      const http = actual.createServer(...args)
      http.listen = ((...listenArgs: Parameters<typeof http.listen>) => {
        lifecycleMocks.order.push("listen")
        const callback = listenArgs[listenArgs.length - 1]
        if (typeof callback === "function") callback()
        return http
      }) as typeof http.listen
      return http
    },
  }
})

describe("realtime runtime lifecycle", () => {
  afterEach(async () => {
    clearOwner()
    lifecycleMocks.order = []
    vi.clearAllMocks()
    vi.resetModules()
  })

  it("rejects duplicate owner installation", async () => {
    const { installRealtimeOwner } = await import("@/lib/realtime/runtime-port")
    const dispose = installRealtimeOwner()
    expect(() => installRealtimeOwner()).toThrow(/already exists/)
    dispose()
  })

  it("rejects runtime registration without an owner", async () => {
    const { registerRealtimeRuntime } = await import("@/lib/realtime/runtime-port")
    expect(() => registerRealtimeRuntime(makeRuntimeStub())).toThrow(
      /registration invalid/
    )
  })

  it("rejects duplicate runtime registration", async () => {
    const {
      installRealtimeOwner,
      registerRealtimeRuntime,
    } = await import("@/lib/realtime/runtime-port")
    const dispose = installRealtimeOwner()
    const runtime = makeRuntimeStub()
    registerRealtimeRuntime(runtime)
    expect(() => registerRealtimeRuntime(runtime)).toThrow(
      /registration invalid/
    )
    dispose()
  })

  it("requires a registered runtime for readiness consumers", async () => {
    const {
      installRealtimeOwner,
      getRealtimeRuntime,
    } = await import("@/lib/realtime/runtime-port")
    const dispose = installRealtimeOwner()
    expect(() => getRealtimeRuntime()).toThrow(/unavailable/)
    dispose()
  })

  it("keeps instrumentation idempotent with no runtime side effects", async () => {
    const { register } = await import("@/instrumentation")
    process.env.NEXT_RUNTIME = "nodejs"
    await register()
    await register()
    expect((globalThis as Scope)[SLOT]).toBeUndefined()
  })

  it("registers exactly once after prepare and before listen", async () => {
    const { startJnbkServer } = await import("@/server")
    await startJnbkServer({
      dev: true,
      port: 0,
      hostname: "127.0.0.1",
      automaticDispatch: false,
    })

    expect(lifecycleMocks.createRuntime).toHaveBeenCalledOnce()
    expect(lifecycleMocks.order).toEqual([
      "prepare",
      "createRuntime",
      "attach",
      "listen",
    ])
  })

  it("resolves the same runtime for socket transport and ticket consumers", async () => {
    const {
      installRealtimeOwner,
      registerRealtimeRuntime,
      getRealtimeRuntime,
    } = await import("@/lib/realtime/runtime-port")
    const dispose = installRealtimeOwner()
    const runtime = makeRuntimeStub()
    registerRealtimeRuntime(runtime)
    expect(getRealtimeRuntime()).toBe(runtime)
    dispose()
  })

  it("preserves graceful shutdown ordering after registration", async () => {
    const { startJnbkServer } = await import("@/server")
    const closeOrder: string[] = []
    const runtime = makeRuntimeStub({
      drain: vi.fn(() => {
        closeOrder.push("drain")
      }),
      close: vi.fn(async () => {
        closeOrder.push("runtime")
      }),
    })
    lifecycleMocks.createRuntime.mockResolvedValueOnce(runtime)
    lifecycleMocks.attach.mockReturnValueOnce({
      close: vi.fn(async () => {
        closeOrder.push("transport")
      }),
    })

    const server = await startJnbkServer({
      dev: true,
      port: 0,
      hostname: "127.0.0.1",
      automaticDispatch: false,
    })
    await server.close()
    expect(closeOrder).toEqual(["drain", "transport", "runtime"])
  })
})
