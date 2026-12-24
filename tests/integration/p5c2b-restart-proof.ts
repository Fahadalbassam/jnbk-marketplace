import assert from "node:assert/strict"
import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { chromium, type Browser, type BrowserContext } from "playwright"
import { io, type Socket } from "socket.io-client"
import type { RoomAckV1 } from "@/lib/contracts/realtime/socket-v1"

createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
const fixtures = await import("./p5c1b-inbox-browser-proof")
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  const port = await fixtures.freePort()
  fixtures.configureTestProcess(port)
  const origin = `http://localhost:${port}`
  const mongo = await fixtures.startDisposableMongo()
  const output = path.resolve("tmp/p5c2b-restart-proof", mongo.runId)
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: mongo.runId,
    rootPid: process.pid,
    mongoPid: mongo.process.pid,
    mongo: mongo.uri,
    port,
    childPids: [] as number[],
    assertions: [] as string[],
    cleanup: false,
  }
  const save = () =>
    writeFileSync(
      path.join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2)
    )
  const sockets: Socket[] = []
  let child: ChildProcess | undefined
  let browser: Browser | undefined
  const exited = (process: ChildProcess) =>
    process.exitCode !== null || process.signalCode !== null
  const start = async () => {
    assert(!child, "Previous owned process must be reaped")
    child = spawn(
      process.execPath,
      [
        path.resolve("node_modules/tsx/dist/cli.mjs"),
        path.resolve("tests/integration/p5c2b-server-child.ts"),
      ],
      {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          ...process.env,
          JNBK_P5C1B_TEST_MONGODB_URI: mongo.uri,
          JNBK_P5C1B_TEST_MONGODB_DB_NAME: mongo.databaseName,
          JNBK_P5C1B_DISPOSABLE_RUN_ID: mongo.runId,
        },
      }
    )
    const current = child
    assert(current.pid)
    receipt.childPids.push(current.pid)
    save()
    // Observe complete stdout lines: a readiness marker may span pipe chunks.
    await new Promise<void>((resolve, reject) => {
      let pending = ""
      const timeout = setTimeout(
        () => finish(new Error("Owned server readiness timeout")),
        60_000
      )
      const finish = (error?: Error) => {
        clearTimeout(timeout)
        current.off("exit", onExit)
        current.off("error", onError)
        current.stdout!.off("data", onData)
        error ? reject(error) : resolve()
      }
      const onExit = (code: number | null) =>
        finish(new Error(`Owned server exited ${code}`))
      const onError = (error: Error) => finish(error)
      const onData = (data: Buffer) => {
        pending += data.toString()
        if (pending.includes("P5C2B_CHILD_READY\n")) finish()
        else pending = pending.slice(-100)
      }
      current.once("exit", onExit)
      current.once("error", onError)
      current.stdout!.on("data", onData)
      current.stderr!.on("data", (data: Buffer) => process.stderr.write(data))
    })
    // Continue draining stdout after readiness so child output cannot back up.
    current.stdout!.resume()
  }
  const close = async () => {
    if (!child) return
    const current = child
    if (!exited(current)) {
      current.stdin!.write("close\n")
      await Promise.race([once(current, "exit"), delay(30_000)])
    }
    if (!exited(current)) {
      current.kill("SIGTERM")
      await Promise.race([once(current, "exit"), delay(5000)])
    }
    assert(exited(current), "Owned server must exit")
    child = undefined
    assert.equal(current.exitCode, 0, "Owned server must shut down gracefully")
  }
  const post = async (
    context: BrowserContext,
    route: string,
    body: unknown
  ) => {
    const csrf = await context.request.get(`${origin}/api/v1/security/csrf`)
    assert.equal(csrf.status(), 200)
    return context.request.post(`${origin}${route}`, {
      headers: {
        Origin: origin,
        "Sec-Fetch-Site": "same-origin",
        "Sec-Fetch-Mode": "cors",
        "X-JNBK-CSRF": (await csrf.json()).data.csrfToken,
        "Idempotency-Key": randomUUID(),
      },
      data: body,
    })
  }
  const connect = async (context: BrowserContext) => {
    const ticket = await post(context, "/api/v1/socket-ticket", {})
    assert.equal(ticket.status(), 200)
    const socket = io(`${origin}/v1`, {
      path: "/socket.io",
      transports: ["websocket"],
      upgrade: false,
      reconnection: false,
      autoConnect: false,
      forceNew: true,
      timeout: 5000,
      auth: { ticket: (await ticket.json()).data.ticket },
      extraHeaders: { Origin: origin },
    })
    sockets.push(socket)
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve)
      socket.once("connect_error", reject)
      socket.connect()
    })
    socket.auth = {}
    return socket
  }
  const command = (socket: Socket, name: string, body: unknown) =>
    new Promise<RoomAckV1>((resolve, reject) => {
      socket
        .timeout(5000)
        .emit(name, body, (error: Error | null, ack: RoomAckV1) =>
          error ? reject(error) : resolve(ack)
        )
    })
  try {
    const { INDEX_MANIFEST } = await import("@/lib/db/index-manifest")
    for (const row of INDEX_MANIFEST.filter((entry) =>
      ["rate_limit_state", "notifications"].includes(entry.collection)
    )) {
      await mongo.db.collection(row.collection).createIndex(row.keys, {
        name: row.name,
        ...(row.unique === undefined ? {} : { unique: row.unique }),
        ...(row.expireAfterSeconds === undefined
          ? {}
          : { expireAfterSeconds: row.expireAfterSeconds }),
        ...(row.partialFilterExpression === undefined
          ? {}
          : { partialFilterExpression: row.partialFilterExpression }),
      })
    }
    const sessions = await fixtures.seedDatabase(mongo.db)
    await mongo.db
      .collection("proof_process_identity")
      .insertOne({ runId: mongo.runId })
    browser = await chromium.launch({ headless: true })
    const client = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.clientACookie
    )
    const provider = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.providerBCookie
    )
    await start()
    const response = await post(client, "/api/v1/conversations", {
      context: { type: "service", id: fixtures.SERVICE_ID },
      clientEventId: randomUUID(),
    })
    assert.equal(response.status(), 201)
    const conversationId = (await response.json()).data.conversationId as string
    const room = () => ({
      resourceType: "conversation",
      resourceId: conversationId,
      clientEventId: randomUUID(),
    })
    const a = await connect(client),
      b = await connect(provider)
    for (const socket of [a, b])
      assert.equal(
        (await command(socket, "room.join.v1", room())).status,
        "accepted"
      )
    const presence = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Counterpart presence missing")),
        5000
      )
      b.on("presence.changed.v1", (event: { active: boolean }) => {
        if (event.active) {
          clearTimeout(timer)
          resolve()
        }
      })
    })
    assert.equal(
      (await command(a, "presence.set.v1", { conversationId, active: true }))
        .status,
      "accepted"
    )
    await presence
    await close()
    assert(!a.connected && !b.connected)
    await start()
    const fresh = await connect(provider)
    const stale: unknown[] = []
    fresh.on("presence.changed.v1", (event: { active: boolean }) => {
      if (event.active) stale.push(event)
    })
    assert.equal(
      (await command(fresh, "room.join.v1", room())).status,
      "accepted"
    )
    await delay(1800)
    assert.equal(stale.length, 0)
    assert.equal(
      (
        await provider.request.get(
          `${origin}/api/v1/conversations/${conversationId}`
        )
      ).status(),
      200
    )
    await close()
    receipt.assertions.push(
      "actual-server-process-restart-clears-presence-preserves-durable-inquiry"
    )
  } finally {
    for (const socket of sockets) {
      socket.removeAllListeners()
      socket.disconnect()
    }
    try {
      await close()
    } finally {
      await browser?.close()
      await mongo.client.close()
      if (!exited(mongo.process)) {
        mongo.process.kill("SIGTERM")
        await Promise.race([once(mongo.process, "exit"), delay(5000)])
      }
      if (!exited(mongo.process)) {
        mongo.process.kill("SIGKILL")
        await Promise.race([once(mongo.process, "exit"), delay(5000)])
      }
      receipt.cleanup = !child && exited(mongo.process)
      save()
      process.stdout.write(
        `P5C2B restart receipt: ${path.join(output, "receipt.json")}\n`
      )
      assert(receipt.cleanup, "Owned processes must exit")
    }
  }
}
try {
  await main()
  process.exit(0)
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.stack : String(error)}\n`
  )
  process.exit(1)
}
