import assert from "node:assert/strict"
import { createHmac, randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { once } from "node:events"
import { chromium, type BrowserContext } from "playwright"
import { io, type Socket } from "socket.io-client"
import type { RoomAckV1 } from "@/lib/contracts/realtime/socket-v1"
import type { RealtimeEventV1 } from "@/lib/contracts/realtime/socket-v1"
import { SignJWT } from "jose"

createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
const fixtures = await import("./p5c1b-inbox-browser-proof")

const sockets: Socket[] = []
async function connectSocket(
  origin: string,
  ticket: string,
  overrideOrigin: string | null = origin
) {
  const socket = io(`${origin}/v1`, {
    path: "/socket.io",
    transports: ["websocket"],
    upgrade: false,
    reconnection: false,
    forceNew: true,
    autoConnect: false,
    timeout: 5000,
    auth: { ticket },
    extraHeaders: overrideOrigin === null ? {} : { Origin: overrideOrigin },
  })
  sockets.push(socket)
  const result = await new Promise<boolean>((resolve) => {
    socket.once("connect", () => resolve(true))
    socket.once("connect_error", () => resolve(false))
    socket.connect()
  })
  socket.auth = {}
  return { socket, connected: result }
}
async function post(
  context: BrowserContext,
  origin: string,
  route: string,
  body: unknown
) {
  const csrfResponse = await context.request.get(
    `${origin}/api/v1/security/csrf`
  )
  assert.equal(csrfResponse.status(), 200, "CSRF issuance")
  const csrf = await csrfResponse.json()
  return context.request.post(`${origin}${route}`, {
    headers: {
      Origin: origin,
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-Mode": "cors",
      "X-JNBK-CSRF": csrf.data.csrfToken,
      "Idempotency-Key": randomUUID(),
    },
    data: body,
  })
}
async function mint(context: BrowserContext, origin: string) {
  const response = await post(context, origin, "/api/v1/socket-ticket", {})
  assert.equal(
    response.status(),
    200,
    `Ticket route status ${response.status()}`
  )
  assert.match(response.headers()["cache-control"], /no-store/u)
  const body = await response.json()
  assert.equal(body.data.expiresInSeconds, 60)
  return body.data.ticket as string
}
function command(
  socket: Socket,
  name: string,
  resourceId: string
): Promise<RoomAckV1> {
  return new Promise((resolve, reject) =>
    socket.timeout(5000).emit(
      name,
      {
        resourceType: "conversation",
        resourceId,
        clientEventId: randomUUID(),
      },
      (error: Error | null, ack: RoomAckV1) =>
        error ? reject(error) : resolve(ack)
    )
  )
}
async function eventually(
  predicate: () => boolean | Promise<boolean>,
  label: string,
  timeout = 10_000
) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Timed out: ${label}`)
}

async function main() {
  const port = await fixtures.freePort()
  fixtures.configureTestProcess(port)
  const origin = `http://localhost:${port}`
  const mongo = await fixtures.startDisposableMongo()
  const output = path.resolve("tmp/p5c2a-realtime-proof-od048", mongo.runId)
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: mongo.runId,
    rootPid: process.pid,
    mongoPid: mongo.process.pid,
    proofMode: process.argv.includes("--security-only")
      ? "security-only"
      : "foundation",
    mongo: mongo.uri,
    port,
    namespace: "/v1",
    path: "/socket.io",
    assertions: [] as string[],
    externalRequests: [] as string[],
    screenshots: [] as string[],
    consoleErrors: [] as string[],
    cleanup: false,
  }
  let server:
    | Awaited<ReturnType<typeof import("../../server").startJnbkServer>>
    | undefined
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  let disposeMongo: (() => void) | undefined
  let objects:
    | ReturnType<
        typeof import("@/lib/uploads/message-attachment-object-read-seam").installMessageAttachmentObjectReadSeam
      >
    | undefined
  try {
    // Owned loopback process only. Canonical TTL indexes remain present.
    await mongo.client
      .db("admin")
      .command({ setParameter: 1, ttlMonitorEnabled: false })
    const { INDEX_MANIFEST } = await import("@/lib/db/index-manifest")
    for (const entry of INDEX_MANIFEST.filter((row) =>
      ["rate_limit_state", "notifications"].includes(row.collection)
    )) {
      await mongo.db.collection(entry.collection).createIndex(entry.keys, {
        name: entry.name,
        ...(entry.unique === undefined ? {} : { unique: entry.unique }),
        ...(entry.expireAfterSeconds === undefined
          ? {}
          : { expireAfterSeconds: entry.expireAfterSeconds }),
        ...(entry.partialFilterExpression === undefined
          ? {}
          : { partialFilterExpression: entry.partialFilterExpression }),
      })
    }
    const { installBrowserProofMongoClient } =
      await import("@/lib/db/browser-proof-client-seam")
    disposeMongo = installBrowserProofMongoClient(mongo.client)
    const { installMessageAttachmentObjectReadSeam } =
      await import("@/lib/uploads/message-attachment-object-read-seam")
    objects = installMessageAttachmentObjectReadSeam()
    const sessions = await fixtures.seedDatabase(mongo.db)
    const { startJnbkServer } = await import("../../server")
    server = await startJnbkServer({
      dev: true,
      port,
      hostname: "localhost",
      automaticDispatch: false,
    })
    receipt.assertions.push("actual-custom-server-ready")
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
    const attacker = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.attackerCCookie
    )
    for (const context of [client, provider, attacker])
      await context.route("**/*", (route) => {
        if (new URL(route.request().url()).origin !== origin) {
          receipt.externalRequests.push(new URL(route.request().url()).origin)
          return route.abort()
        }
        return route.continue()
      })
    const ticket = await mint(client, origin)
    const claims = JSON.parse(
      Buffer.from(ticket.split(".")[1], "base64url").toString()
    )
    assert.deepEqual(Object.keys(claims).sort(), [
      "aud",
      "clientType",
      "exp",
      "iat",
      "iss",
      "jti",
      "securityVersion",
      "sid",
      "sub",
    ])
    assert.equal(claims.aud, "jnbk.socket.v1")
    assert.equal(claims.exp - claims.iat, 60)
    const clientSocket = await connectSocket(origin, ticket)
    assert(clientSocket.connected, "Valid ticket must connect")
    assert(
      !(await connectSocket(origin, ticket)).connected,
      "Same ticket must fail replay"
    )
    receipt.assertions.push("valid-minimal-ticket", "single-use-replay")
    const concurrentTicket = await mint(client, origin)
    const racing = await Promise.all([
      connectSocket(origin, concurrentTicket),
      connectSocket(origin, concurrentTicket),
    ])
    assert.equal(racing.filter((value) => value.connected).length, 1)
    racing.forEach((value) => value.socket.disconnect())
    receipt.assertions.push("concurrent-ticket-one-winner")
    const originTicket = await mint(client, origin)
    for (const bad of [
      null,
      "null",
      "https://attacker.invalid",
      `${origin}/`,
      `${origin}.attacker.invalid`,
    ])
      assert(!(await connectSocket(origin, originTicket, bad)).connected)
    const afterBadOrigin = await connectSocket(origin, originTicket)
    assert(afterBadOrigin.connected)
    afterBadOrigin.socket.disconnect()
    receipt.assertions.push(
      "exact-origin-missing-null-wrong",
      "origin-denial-does-not-consume-ticket"
    )
    const noCsrf = await client.request.post(`${origin}/api/v1/socket-ticket`, {
      headers: { Origin: origin, "Sec-Fetch-Site": "same-origin" },
      data: {},
    })
    assert.equal(noCsrf.status(), 403)
    const wrongMintOrigin = await client.request.post(
      `${origin}/api/v1/socket-ticket`,
      { headers: { Origin: "null" }, data: {} }
    )
    assert.equal(wrongMintOrigin.status(), 403)
    receipt.assertions.push("ticket-csrf-required", "ticket-origin-denied")
    const { loadConfig } = await import("@/lib/config/load-config")
    const { newSocketTicketClaims } =
      await import("@/lib/security/socket-ticket")
    const { SocketTicketReplayRepository } =
      await import("@/lib/db/repositories/socket-ticket-replay.repository")
    const config = loadConfig()
    const replay = new SocketTicketReplayRepository({
      db: mongo.db,
      keyMaterial: config.socket.ticketSecret,
    })
    const fixtureTicket = async (
      changes: Record<string, unknown> = {},
      wrongKey = false
    ) => {
      const payload = {
        ...newSocketTicketClaims(config.socket, {
          userId: claims.sub,
          sessionId: claims.sid,
          securityVersion: 1,
        }),
        ...changes,
      }
      if (payload.aud === "jnbk.socket.v1") await replay.reserve(payload)
      const key = createHmac(
        "sha256",
        wrongKey ? "invalid-proof-key" : config.socket.ticketSecret
      )
        .update("jnbk.socket-ticket.signing.v1")
        .digest()
      return new SignJWT(payload)
        .setProtectedHeader({
          alg: "HS256",
          typ: "JWT",
          kid: "socket-ticket-v1",
        })
        .sign(key)
    }
    const seconds = Math.floor(Date.now() / 1000)
    for (const change of [
      { iss: "wrong-issuer" },
      { aud: "wrong-audience" },
      { iat: seconds - 61, exp: seconds - 1 },
      { iat: seconds + 30, exp: seconds + 90 },
      { securityVersion: 2 },
    ])
      assert(
        !(await connectSocket(origin, await fixtureTicket(change))).connected
      )
    assert(
      !(await connectSocket(origin, await fixtureTicket({}, true))).connected
    )
    const skewTicket = await fixtureTicket({
      iat: seconds + 4,
      exp: seconds + 64,
    })
    const skewConnection = await connectSocket(origin, skewTicket)
    assert(skewConnection.connected)
    skewConnection.socket.disconnect()
    receipt.assertions.push(
      "issuer-audience-signature-expiry-iat-security-version-matrix"
    )
    const start = await post(client, origin, "/api/v1/conversations", {
      context: { type: "service", id: fixtures.SERVICE_ID },
      clientEventId: randomUUID(),
    })
    assert.equal(start.status(), 201)
    const conversationId = (await start.json()).data.conversationId as string
    const providerSocket = await connectSocket(
      origin,
      await mint(provider, origin)
    )
    const attackerSocket = await connectSocket(
      origin,
      await mint(attacker, origin)
    )
    assert(providerSocket.connected && attackerSocket.connected)
    assert.equal(
      (await command(clientSocket.socket, "room.join.v1", conversationId))
        .status,
      "accepted"
    )
    assert.equal(
      (await command(providerSocket.socket, "room.join.v1", conversationId))
        .status,
      "accepted"
    )
    assert.equal(
      (await command(attackerSocket.socket, "room.join.v1", conversationId))
        .code,
      "SOCKET_ROOM_DENIED"
    )
    receipt.assertions.push("participant-rooms", "attacker-room-denied")
    assert.equal(
      (await command(attackerSocket.socket, "room.join.v1", randomUUID())).code,
      "SOCKET_ROOM_DENIED"
    )
    const probeCodes: (string | undefined)[] = []
    for (let attempt = 0; attempt < 62; attempt += 1)
      probeCodes.push(
        (await command(attackerSocket.socket, "room.join.v1", randomUUID()))
          .code
      )
    const probeCounts = Object.fromEntries(
      [...new Set(probeCodes)].map((code) => [
        String(code),
        probeCodes.filter((value) => value === code).length,
      ])
    )
    process.stdout.write(
      `P5C2A bounded room probe codes: ${JSON.stringify(probeCounts)}\n`
    )
    assert(probeCodes.includes("RATE_LIMITED"))
    receipt.assertions.push("mongo-room-probe-rate-limit")
    // P5C2B owns current message/read commands. Reuse the foundation ticket,
    // origin, CSRF and room security proof without its historical write ban.
    if (process.argv.includes("--security-only")) {
      receipt.assertions.push("nonexistent-and-foreign-nonenumeration")
      const revokedTicket = await mint(client, origin)
      const session = await mongo.db.collection("sessions").findOne({
        _id: claims.sid,
      })
      assert(session && session.status === "active")
      try {
        await mongo.db
          .collection("sessions")
          .updateOne({ _id: claims.sid }, { $set: { status: "revoked" } })
        assert(!(await connectSocket(origin, revokedTicket)).connected)
      } finally {
        await mongo.db
          .collection("sessions")
          .updateOne({ _id: claims.sid }, { $set: { status: session.status } })
      }
      receipt.assertions.push("session-revoked-after-mint-denied-at-handshake")
      assert.equal(receipt.externalRequests.length, 0)
      return
    }
    assert.equal(
      (await command(clientSocket.socket, "message.send.v1", conversationId))
        .code,
      "EVENT_UNSUPPORTED"
    )
    receipt.assertions.push(
      "nonexistent-and-foreign-nonenumeration",
      "socket-mutations-unsupported"
    )
    const providerEvents: RealtimeEventV1[] = []
    const clientEvents: RealtimeEventV1[] = []
    const attackerEvents: RealtimeEventV1[] = []
    for (const [socket, list] of [
      [providerSocket.socket, providerEvents],
      [clientSocket.socket, clientEvents],
      [attackerSocket.socket, attackerEvents],
    ] as const)
      for (const event of ["message.created.v1", "message.read.v1"])
        socket.on(event, (value: RealtimeEventV1) => list.push(value))
    const send = async (context: BrowserContext, body: string) => {
      const detail = await context.request.get(
        `${origin}/api/v1/conversations/${conversationId}`
      )
      assert.equal(detail.status(), 200)
      const response = await post(context, origin, "/api/v1/messages", {
        conversationId,
        clientEventId: randomUUID(),
        expectedConversationVersion: (await detail.json()).data.version,
        body,
      })
      assert.equal(
        response.status(),
        201,
        `HTTP send status ${response.status()}`
      )
      return (await response.json()).data as { messageId: string }
    }
    const first = await send(
      client,
      "A committed message for realtime delivery"
    )
    const beforeEmit = await mongo.db
      .collection("notifications")
      .findOne({ "event.payload.messageId": first.messageId })
    assert(beforeEmit && beforeEmit.deliveryState === "pending")
    assert.equal(providerEvents.length, 0)
    await server.transport.dispatchOnce()
    await eventually(
      () =>
        providerEvents.some(
          (event) =>
            event.name === "message.created.v1" &&
            event.message.messageId === first.messageId
        ),
      "provider realtime receipt"
    )
    await eventually(
      () =>
        clientEvents.some(
          (event) =>
            event.name === "message.created.v1" &&
            event.message.messageId === first.messageId
        ),
      "sender realtime receipt"
    )
    assert.equal(attackerEvents.length, 0)
    assert.equal(
      await mongo.db
        .collection<{ _id: string }>("messages")
        .countDocuments({ _id: first.messageId }),
      1
    )
    receipt.assertions.push(
      "real-http-message-commit",
      "outbox-durable-before-emit",
      "provider-and-sender-receipt",
      "attacker-no-private-delivery"
    )
    const read = await post(provider, origin, "/api/v1/messages/read", {
      conversationId,
      throughMessageId: first.messageId,
      clientEventId: randomUUID(),
    })
    assert.equal(read.status(), 200)
    await server.transport.dispatchOnce()
    await eventually(
      () =>
        clientEvents.some(
          (event) =>
            event.name === "message.read.v1" &&
            event.throughMessageId === first.messageId
        ),
      "HTTP read realtime receipt"
    )
    receipt.assertions.push("http-read-then-realtime-read")

    const clientPage = await client.newPage()
    const providerPage = await provider.newPage()
    await providerPage.setViewportSize({ width: 390, height: 844 })
    for (const page of [clientPage, providerPage])
      page.on("pageerror", (error) => receipt.consoleErrors.push(error.message))
    await clientPage.goto(
      `${origin}/en/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded" }
    )
    await providerPage.goto(
      `${origin}/ar/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded" }
    )
    await clientPage
      .getByRole("textbox", { name: "Write a message" })
      .waitFor({ timeout: 60_000 })
    await providerPage.getByRole("textbox").last().waitFor({ timeout: 60_000 })
    const namespace = server.transport.io.of("/v1")
    await eventually(
      () =>
        [...namespace.sockets.values()].filter(
          (socket) =>
            socket.data.identity?.userId === fixtures.CLIENT_A_ID &&
            socket.rooms.has(`conversation:${conversationId}`)
        ).length >= 2 &&
        [...namespace.sockets.values()].filter(
          (socket) =>
            socket.data.identity?.userId === fixtures.PROVIDER_B_ID &&
            socket.rooms.has(`conversation:${conversationId}`)
        ).length >= 2,
      "browser participant joins",
      30_000
    )
    const draft = "Unsent draft survives counterpart delivery"
    let mainFrameNavigations = 0
    for (const page of [clientPage, providerPage])
      page.on("framenavigated", (frame) => {
        if (frame === page.mainFrame()) mainFrameNavigations += 1
      })
    await clientPage
      .getByRole("textbox", { name: "Write a message" })
      .fill(draft)
    const replyBody = "The provider replied through authoritative HTTP"
    await send(provider, replyBody)
    await server.transport.dispatchOnce()
    await clientPage
      .locator('[data-slot="message-scroller-content"]')
      .getByText(replyBody, { exact: true })
      .waitFor({ timeout: 30_000 })
    assert.equal(
      await clientPage
        .getByRole("textbox", { name: "Write a message" })
        .inputValue(),
      draft
    )
    const arabicReply = "تم تأكيد تفاصيل المشروع عبر المحادثة"
    await send(client, arabicReply)
    await server.transport.dispatchOnce()
    await providerPage
      .locator('[data-slot="message-scroller-content"]')
      .getByText(arabicReply, { exact: true })
      .waitFor({ timeout: 30_000 })
    assert.equal(await providerPage.locator("html").getAttribute("dir"), "rtl")
    assert.equal(
      mainFrameNavigations,
      0,
      "counterpart delivery performs no navigation or reload"
    )
    for (const [page, name] of [
      [clientPage, "en-desktop-realtime"],
      [providerPage, "ar-mobile-realtime"],
    ] as const) {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1
        )
      )
      const screenshot = path.join(output, `${name}.png`)
      await page.screenshot({ path: screenshot, fullPage: true })
      receipt.screenshots.push(screenshot)
    }
    receipt.assertions.push(
      "en-desktop-counterpart-no-reload",
      "ar-mobile-counterpart-no-reload-rtl",
      "composer-draft-preserved"
    )

    const { InboxEventState } =
      await import("@/features/inbox/realtime/event-state")
    const state = new InboxEventState()
    const durableEvent = providerEvents.find(
      (event) => event.name === "message.created.v1"
    )!
    assert(state.accept(durableEvent))
    assert.equal(state.accept(durableEvent), null)
    assert.equal(
      state.accept({
        ...durableEvent,
        eventId: randomUUID(),
        resourceVersion: durableEvent.resourceVersion + 3,
      })?.order,
      "gap"
    )
    assert.equal(
      state.accept({
        ...durableEvent,
        eventId: randomUUID(),
        resourceVersion: durableEvent.resourceVersion + 1,
      })?.order,
      "stale"
    )
    const clientBrowserSocket = [...namespace.sockets.values()].find(
      (socket) =>
        socket.data.identity?.userId === fixtures.CLIENT_A_ID &&
        socket.id !== clientSocket.socket.id
    )!
    assert(clientBrowserSocket)
    const messageCount = await clientPage
      .locator('[data-slot="message-scroller-content"]')
      .getByText(replyBody, { exact: true })
      .count()
    for (let index = 0; index < 3; index += 1)
      clientBrowserSocket.emit(durableEvent.name, durableEvent)
    await new Promise((resolve) => setTimeout(resolve, 1200))
    const gapBody =
      "HTTP recovers this committed message after a websocket version gap"
    await send(provider, gapBody)
    const gapRecovery = clientPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/messages" &&
        response.request().method() === "GET" &&
        response.status() === 200
    )
    clientBrowserSocket.emit(durableEvent.name, {
      ...durableEvent,
      eventId: randomUUID(),
      resourceVersion: durableEvent.resourceVersion + 50,
    })
    await gapRecovery
    await clientPage
      .locator('[data-slot="message-scroller-content"]')
      .getByText(gapBody, { exact: true })
      .waitFor({ timeout: 30_000 })
    const staleRecovery = clientPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/messages" &&
        response.request().method() === "GET" &&
        response.status() === 200
    )
    clientBrowserSocket.emit(durableEvent.name, {
      ...durableEvent,
      eventId: randomUUID(),
      resourceVersion: 1,
    })
    await staleRecovery
    assert.equal(mainFrameNavigations, 0)
    assert.equal(
      await clientPage
        .locator('[data-slot="message-scroller-content"]')
        .getByText(replyBody, { exact: true })
        .count(),
      messageCount
    )
    receipt.assertions.push(
      "sender-event-dedup",
      "out-of-order-no-regression",
      "version-gap-http-recovery"
    )

    const mintedBefore = await mongo.db
      .collection("rate_limit_state")
      .countDocuments({ entryType: "replay" })
    await client.setOffline(true)
    clientBrowserSocket.disconnect(true)
    const offlineBody = "Committed while the client was offline"
    await send(provider, offlineBody)
    await server.transport.dispatchOnce()
    await client.setOffline(false)
    await clientPage.evaluate(() => window.dispatchEvent(new Event("online")))
    await clientPage
      .locator('[data-slot="message-scroller-content"]')
      .getByText(offlineBody, { exact: true })
      .waitFor({ timeout: 30_000 })
    await eventually(
      async () =>
        (await mongo.db
          .collection("rate_limit_state")
          .countDocuments({ entryType: "replay" })) > mintedBefore,
      "fresh reconnect ticket"
    )
    await eventually(
      () =>
        [...namespace.sockets.values()].some(
          (socket) =>
            socket.data.identity?.userId === fixtures.CLIENT_A_ID &&
            socket.id !== clientSocket.socket.id &&
            socket.rooms.has(`conversation:${conversationId}`)
        ),
      "reconnect room authorization"
    )
    receipt.assertions.push(
      "offline-http-commit",
      "fresh-ticket-reconnect",
      "reconnect-room-reauth",
      "missed-state-http-recovery"
    )

    const attachment = await fixtures.spawnAttachmentSeed({
      uri: mongo.uri,
      databaseName: mongo.databaseName,
      runId: mongo.runId,
      conversationId,
      outputPath: path.join(output, "attachment-seed.json"),
    })
    objects.put(attachment.objectRead, {
      body: Buffer.from(attachment.bytesBase64, "base64"),
      contentType: attachment.contentType,
    })
    await server.transport.dispatchOnce()
    await clientPage
      .getByText(attachment.filename, { exact: true })
      .waitFor({ timeout: 30_000 })
    const href = await clientPage
      .locator('a[href*="/attachments/"]')
      .first()
      .getAttribute("href")
    assert(
      href?.startsWith(`/api/v1/conversations/${conversationId}/messages/`)
    )
    assert.equal((await client.request.get(`${origin}${href}`)).status(), 200)
    assert.equal((await attacker.request.get(`${origin}${href}`)).status(), 404)
    assert.equal(await clientPage.locator('input[type="file"]').count(), 0)
    receipt.assertions.push(
      "governed-attachment-realtime",
      "private-http-attachment-delivery",
      "upload-controls-absent"
    )
    const fallback = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.clientACookie
    )
    await fallback.route("**/api/v1/socket-ticket", (route) => route.abort())
    const fallbackPage = await fallback.newPage()
    await fallbackPage.goto(
      `${origin}/en/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded" }
    )
    await fallbackPage
      .getByRole("textbox", { name: "Write a message" })
      .waitFor({ timeout: 30_000 })
    const fallbackBody = "HTTP send still works with realtime unavailable"
    await fallbackPage
      .getByRole("textbox", { name: "Write a message" })
      .fill(fallbackBody)
    const fallbackSend = fallbackPage.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/messages"
    )
    await fallbackPage
      .getByRole("button", { name: "Send", exact: true })
      .click()
    assert.equal((await fallbackSend).status(), 201)
    await fallbackPage
      .locator('[data-slot="message-scroller-content"]')
      .getByText(fallbackBody, { exact: true })
      .waitFor()
    assert.equal((await fallback.request.get(`${origin}${href}`)).status(), 200)
    const firstPage = await fallback.request.get(
      `${origin}/api/v1/messages?conversationId=${conversationId}&limit=1`
    )
    assert.equal(firstPage.status(), 200)
    const cursor = (await firstPage.json()).meta.page.nextCursor
    assert(cursor)
    assert.equal(
      (
        await fallback.request.get(
          `${origin}/api/v1/messages?conversationId=${conversationId}&limit=1&cursor=${encodeURIComponent(cursor)}`
        )
      ).status(),
      200
    )
    await fallback.close()
    receipt.assertions.push(
      "socket-unavailable-http-inbox-send-read-pagination-attachment-fallback"
    )

    // A failed local emit leaves the HTTP result committed and the durable lease retryable.
    const failureMessage = await send(
      provider,
      "HTTP truth survives a transport failure"
    )
    const failureSocket = [...namespace.sockets.values()].find(
      (socket) =>
        socket.data.identity?.userId === fixtures.CLIENT_A_ID &&
        socket.rooms.has(`conversation:${conversationId}`)
    )!
    const originalEmit = failureSocket.emit
    failureSocket.emit = function (name: string, ...args: unknown[]) {
      if (name === "message.created.v1")
        throw new Error("owned-proof-emit-failure")
      return originalEmit.call(this, name, ...args)
    }
    await server.transport.dispatchOnce()
    failureSocket.emit = originalEmit
    const failedRow = await mongo.db.collection("notifications").findOne({
      "event.payload.messageId": failureMessage.messageId,
      "event.name": "message.created",
    })
    assert.equal(failedRow?.deliveryState, "retry")
    assert.equal(failedRow?.attemptCount, 1)
    assert(failedRow.nextAttemptAt instanceof Date)
    const retryDelay = failedRow.nextAttemptAt.getTime() - Date.now()
    assert(retryDelay <= 1000, "first retry is bounded to one second")
    assert.equal(
      (
        await client.request.get(
          `${origin}/api/v1/messages?conversationId=${conversationId}`
        )
      ).status(),
      200
    )
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, retryDelay) + 50)
    )
    await server.transport.dispatchOnce()
    const retriedRow = await mongo.db
      .collection("notifications")
      .findOne({
        "event.payload.messageId": failureMessage.messageId,
        "event.name": "message.created",
      })
    assert.equal(retriedRow?.deliveryState, "sent")
    assert.equal(retriedRow?.attemptCount, 2)
    await eventually(
      () =>
        clientEvents.some(
          (event) =>
            event.name === "message.created.v1" &&
            event.message.messageId === failureMessage.messageId
        ),
      "retry reaches authorized client"
    )
    receipt.assertions.push(
      "emit-failure-after-commit",
      "bounded-outbox-retry",
      "retry-delivers-on-second-attempt",
      "http-truth-survives-emit-failure"
    )

    await clientPage.close()
    await providerPage.close()
    const suppressed = async (
      kind: "session" | "securityVersion" | "participant"
    ) => {
      if (!providerSocket.socket.connected) {
        const fresh = await connectSocket(origin, await mint(provider, origin))
        assert(fresh.connected)
        providerSocket.socket = fresh.socket
        providerSocket.socket.on(
          "message.created.v1",
          (value: RealtimeEventV1) => providerEvents.push(value)
        )
        assert.equal(
          (await command(fresh.socket, "room.join.v1", conversationId)).status,
          "accepted"
        )
      }
      const queued = await send(client, `Committed before ${kind} revocation`)
      if (kind === "session")
        await mongo.db
          .collection("sessions")
          .updateMany(
            { userId: fixtures.PROVIDER_B_ID },
            { $set: { status: "revoked" } }
          )
      if (kind === "securityVersion")
        await mongo.db
          .collection("users")
          .updateMany({ _id: fixtures.PROVIDER_B_ID } as never, {
            $set: { securityVersion: 2 },
          })
      if (kind === "participant")
        await mongo.db
          .collection("conversation_participants")
          .updateMany(
            { conversationId, userId: fixtures.PROVIDER_B_ID },
            { $set: { status: "removed" } }
          )
      await server!.transport.dispatchOnce()
      await new Promise((resolve) => setTimeout(resolve, 100))
      assert(
        !providerEvents.some(
          (event) =>
            event.name === "message.created.v1" &&
            event.message.messageId === queued.messageId
        )
      )
      if (kind === "participant")
        assert.equal(
          (
            await provider.request.get(
              `${origin}/api/v1/conversations/${conversationId}`
            )
          ).status(),
          403
        )
      if (kind === "session")
        await mongo.db
          .collection("sessions")
          .updateMany(
            { userId: fixtures.PROVIDER_B_ID },
            { $set: { status: "active" } }
          )
      if (kind === "securityVersion")
        await mongo.db
          .collection("users")
          .updateMany({ _id: fixtures.PROVIDER_B_ID } as never, {
            $set: { securityVersion: 1 },
          })
      if (kind === "participant")
        await mongo.db
          .collection("conversation_participants")
          .updateMany(
            { conversationId, userId: fixtures.PROVIDER_B_ID },
            { $set: { status: "active" } }
          )
      receipt.assertions.push(`${kind}-revocation-suppresses-queued-delivery`)
    }
    await suppressed("session")
    await suppressed("securityVersion")
    await suppressed("participant")
    // Shared durable counters deny repeated probes; no query yields resource existence.
    const oversize = await connectSocket(origin, await mint(attacker, origin))
    assert(oversize.connected)
    oversize.socket.emit("room.join.v1", {
      resourceType: "conversation",
      resourceId: conversationId,
      clientEventId: randomUUID(),
      oversized: "x".repeat(17000),
    })
    await eventually(
      () => !oversize.socket.connected,
      "oversized packet disconnect"
    )
    receipt.assertions.push("physical-16k-oversize-rejected")
    const replayRows = await mongo.db
      .collection("rate_limit_state")
      .find({ entryType: "replay" })
      .toArray()
    assert(!JSON.stringify(replayRows).includes(ticket))
    assert(!JSON.stringify(replayRows).includes(claims.jti))
    assert.equal(receipt.externalRequests.length, 0)
    assert.equal(receipt.consoleErrors.length, 0)
    writeFileSync(
      path.join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2)
    )
    process.stdout.write(
      `P5C2A proof assertions: ${receipt.assertions.join(", ")}\n`
    )
  } finally {
    process.stdout.write("P5C2A cleanup: client sockets\n")
    for (const socket of sockets) {
      socket.removeAllListeners()
      socket.disconnect()
    }
    process.stdout.write("P5C2A cleanup: browser\n")
    await browser?.close()
    process.stdout.write("P5C2A cleanup: server\n")
    await server?.close()
    process.stdout.write("P5C2A cleanup: Mongo\n")
    objects?.dispose()
    disposeMongo?.()
    await mongo.client.close().catch(() => undefined)
    mongo.process.kill("SIGTERM")
    if (mongo.process.exitCode === null && mongo.process.signalCode === null)
      await Promise.race([
        once(mongo.process, "exit"),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ])
    if (mongo.process.exitCode === null && mongo.process.signalCode === null) {
      mongo.process.kill("SIGKILL")
      await Promise.race([
        once(mongo.process, "exit"),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ])
    }
    // This run retains its owned local evidence directory; no owner artifact is removed.
    receipt.cleanup =
      mongo.process.exitCode !== null || mongo.process.signalCode !== null
    writeFileSync(
      path.join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2)
    )
    process.stdout.write(
      `P5C2A receipt: ${path.join(output, "receipt.json")}\n`
    )
    assert(receipt.cleanup, "Owned Mongo process must exit")
  }
}
try {
  await main()
  process.exit(0)
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.stack : "Proof failed"}\n`
  )
  process.exit(1)
}
