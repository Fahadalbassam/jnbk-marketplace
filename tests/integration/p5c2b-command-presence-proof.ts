import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import {
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { once } from "node:events"
import { spawn, type ChildProcess } from "node:child_process"
import { chromium, type BrowserContext } from "playwright"
import { io, type Socket } from "socket.io-client"
import type {
  RoomAckV1,
  EphemeralEventV1,
  RealtimeEventV1,
} from "@/lib/contracts/realtime/socket-v1"

createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
const fixtures = await import("./p5c1b-inbox-browser-proof")
const sockets: Socket[] = []
const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))
async function eventually(
  predicate: () => boolean | Promise<boolean>,
  label: string,
  timeout = 15_000
) {
  const until = Date.now() + timeout
  while (Date.now() < until) {
    if (await predicate()) return
    await delay(50)
  }
  throw new Error(`Timed out: ${label}`)
}
async function post(
  context: BrowserContext,
  origin: string,
  route: string,
  body: unknown,
  key = randomUUID()
) {
  const csrfResponse = await context.request.get(
    `${origin}/api/v1/security/csrf`
  )
  assert.equal(csrfResponse.status(), 200)
  return context.request.post(`${origin}${route}`, {
    headers: {
      Origin: origin,
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-Mode": "cors",
      "X-JNBK-CSRF": (await csrfResponse.json()).data.csrfToken,
      "Idempotency-Key": key,
    },
    data: body,
  })
}
async function connect(context: BrowserContext, origin: string) {
  const minted = await post(context, origin, "/api/v1/socket-ticket", {})
  assert.equal(minted.status(), 200)
  const socket = io(`${origin}/v1`, {
    path: "/socket.io",
    transports: ["websocket"],
    upgrade: false,
    reconnection: false,
    forceNew: true,
    autoConnect: false,
    auth: { ticket: (await minted.json()).data.ticket },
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
function command(
  socket: Socket,
  name: string,
  body: unknown,
  timeout = 5000
): Promise<RoomAckV1> {
  return new Promise((resolve, reject) =>
    socket
      .timeout(timeout)
      .emit(name, body, (error: Error | null, ack: RoomAckV1) =>
        error ? reject(error) : resolve(ack)
      )
  )
}
const room = (conversationId: string) => ({
  resourceType: "conversation",
  resourceId: conversationId,
  clientEventId: randomUUID(),
})

async function main() {
  const port = await fixtures.freePort()
  fixtures.configureTestProcess(port)
  const origin = `http://localhost:${port}`
  const mongo = await fixtures.startDisposableMongo()
  assert.match(
    mongo.uri,
    /^mongodb:\/\/127\.0\.0\.1:\d+\/jnbk_v2_test\?replicaSet=rs0&directConnection=true$/u
  )
  const hello = await mongo.client.db("admin").command({ hello: 1 })
  assert.equal(hello.setName, "rs0")
  const output = path.resolve("tmp/p5c2b-command-presence-proof", mongo.runId)
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: mongo.runId,
    mongo: mongo.uri,
    port,
    automaticDispatch: true,
    assertions: [] as string[],
    screenshots: [] as string[],
    externalRequests: [] as string[],
    consoleErrors: [] as string[],
    apiErrors: [] as string[],
    childPids: [] as number[],
    cleanup: false,
  }
  const pass = (name: string) => {
    receipt.assertions.push(name)
    process.stdout.write(`PASS ${name}\n`)
    writeFileSync(
      path.join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2)
    )
  }
  let server:
    | Awaited<ReturnType<typeof import("../../server").startJnbkServer>>
    | undefined
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  let counterpartBrowser:
    Awaited<ReturnType<typeof chromium.launch>> | undefined
  let nativeFocusBrowser:
    Awaited<ReturnType<typeof chromium.connectOverCDP>> | undefined
  let nativeFocusProcess: ChildProcess | undefined
  let nativeFocusProfile: string | undefined
  let disposeMongo: (() => void) | undefined
  let disposeAttachmentCommands: (() => void) | undefined
  let ownedServerChild: ChildProcess | undefined
  let objects:
    | ReturnType<
        typeof import("@/lib/uploads/message-attachment-object-read-seam").installMessageAttachmentObjectReadSeam
      >
    | undefined
  try {
    await mongo.client
      .db("admin")
      .command({ setParameter: 1, ttlMonitorEnabled: false })
    const { INDEX_MANIFEST } = await import("@/lib/db/index-manifest")
    for (const row of INDEX_MANIFEST.filter((entry) =>
      ["rate_limit_state", "notifications"].includes(entry.collection)
    ))
      await mongo.db
        .collection(row.collection)
        .createIndex(row.keys, {
          name: row.name,
          ...(row.unique === undefined ? {} : { unique: row.unique }),
          ...(row.expireAfterSeconds === undefined
            ? {}
            : { expireAfterSeconds: row.expireAfterSeconds }),
          ...(row.partialFilterExpression === undefined
            ? {}
            : { partialFilterExpression: row.partialFilterExpression }),
        })
    disposeMongo = (
      await import("@/lib/db/browser-proof-client-seam")
    ).installBrowserProofMongoClient(mongo.client)
    objects = (
      await import("@/lib/uploads/message-attachment-object-read-seam")
    ).installMessageAttachmentObjectReadSeam()
    const sessions = await fixtures.seedDatabase(mongo.db)
    disposeAttachmentCommands = (
      await import("@/lib/uploads/message-attachment-command-seam")
    ).installMessageAttachmentCommandSeam(mongo.client)
    await mongo.db
      .collection("proof_process_identity")
      .insertOne({ runId: mongo.runId })
    server = await (
      await import("../../server")
    ).startJnbkServer({ dev: true, hostname: "localhost", port })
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
    const start = await post(client, origin, "/api/v1/conversations", {
      context: { type: "service", id: fixtures.SERVICE_ID },
      clientEventId: randomUUID(),
    })
    assert.equal(start.status(), 201)
    const conversationId = (await start.json()).data.conversationId as string
    const a = await connect(client, origin),
      b = await connect(provider, origin),
      c = await connect(attacker, origin)
    for (const socket of [a, b])
      assert.equal(
        (await command(socket, "room.join.v1", room(conversationId))).status,
        "accepted"
      )
    assert.equal(
      (await command(c, "room.join.v1", room(conversationId))).code,
      "SOCKET_ROOM_DENIED"
    )
    const ephemeralB: EphemeralEventV1[] = [],
      ephemeralC: EphemeralEventV1[] = [],
      durableB: RealtimeEventV1[] = []
    for (const name of ["typing.changed.v1", "presence.changed.v1"]) {
      b.on(name, (value) => ephemeralB.push(value))
      c.on(name, (value) => ephemeralC.push(value))
    }
    for (const name of ["message.created.v1", "message.read.v1"])
      b.on(name, (value) => durableB.push(value))
    const version = async () =>
      (
        await (
          await client.request.get(
            `${origin}/api/v1/conversations/${conversationId}`
          )
        ).json()
      ).data.version as number
    const sendInput = async (body: string) => ({
      idempotencyKey: randomUUID(),
      command: {
        conversationId,
        clientEventId: randomUUID(),
        expectedConversationVersion: await version(),
        body,
      },
    })
    const countTruth = async (messageId: string) => {
      assert.equal(
        await mongo.db
          .collection<{ _id: string }>("messages")
          .countDocuments({ _id: messageId }),
        1
      )
      const persisted = await mongo.db
        .collection<{ _id: string; idempotencyKeyDigest: string }>("messages")
        .findOne({ _id: messageId })
      assert(persisted)
      assert.equal(
        await mongo.db
          .collection("messages")
          .countDocuments({
            conversationId,
            idempotencyKeyDigest: persisted.idempotencyKeyDigest,
          }),
        1
      )
      assert.equal(
        await mongo.db
          .collection("unsafe_command_idempotency")
          .countDocuments({
            operation: "conversation.message.send",
            keyFingerprint: persisted.idempotencyKeyDigest,
          }),
        1
      )
      assert.equal(
        await mongo.db
          .collection("audit_events")
          .countDocuments({
            actionCode: "message.created",
            targetMessageId: messageId,
          }),
        1
      )
      assert.equal(
        await mongo.db
          .collection("notifications")
          .countDocuments({
            "event.name": "message.created",
            "event.payload.messageId": messageId,
          }),
        1
      )
    }
    if (!process.argv.includes("--browser-only")) {
      const first = await sendInput(
        "A real socket command commits durable truth"
      )
      const firstAck = await command(a, "message.send.v1", first)
      assert.equal(firstAck.status, "accepted")
      assert(firstAck.result && "messageId" in firstAck.result)
      const firstMessageId = firstAck.result.messageId
      await countTruth(firstAck.result.messageId)
      await eventually(
        () =>
          durableB.some(
            (event) =>
              event.name === "message.created.v1" &&
              event.message.messageId === firstMessageId
          ),
        "natural automatic dispatcher"
      )
      pass("socket-send-domain-audit-outbox-and-natural-automatic-dispatch")
      const replayHttp = await post(
        client,
        origin,
        "/api/v1/messages",
        first.command,
        first.idempotencyKey
      )
      assert.equal(replayHttp.status(), 201)
      assert.equal(
        (await replayHttp.json()).data.messageId,
        firstAck.result.messageId
      )
      await countTruth(firstAck.result.messageId)
      pass("socket-commit-http-replay-one-result")
      const second = await sendInput(
        "HTTP commit recovered through the socket adapter"
      )
      const secondHttp = await post(
        client,
        origin,
        "/api/v1/messages",
        second.command,
        second.idempotencyKey
      )
      assert.equal(secondHttp.status(), 201)
      const secondAck = await command(a, "message.send.v1", second)
      assert.equal(secondAck.status, "accepted")
      assert(secondAck.result && "messageId" in secondAck.result)
      assert.equal(
        secondAck.result?.messageId,
        (await secondHttp.json()).data.messageId
      )
      assert.equal(secondAck.result?.replayed, true)
      pass("http-commit-socket-replay")
      const conflict = await command(a, "message.send.v1", {
        ...second,
        command: { ...second.command, body: "Changed payload" },
      })
      assert.equal(conflict.code, "IDEMPOTENCY_CONFLICT")
      pass("cross-transport-same-key-different-payload-conflict")
      const concurrent = await sendInput("Concurrent HTTP and socket converge")
      await Promise.all([
        command(a, "message.send.v1", concurrent),
        post(
          client,
          origin,
          "/api/v1/messages",
          concurrent.command,
          concurrent.idempotencyKey
        ),
      ])
      const converge = await post(
        client,
        origin,
        "/api/v1/messages",
        concurrent.command,
        concurrent.idempotencyKey
      )
      assert.equal(converge.status(), 201)
      await countTruth((await converge.json()).data.messageId)
      pass("concurrent-cross-transport-one-write")
      const lost = await sendInput(
        "The committed result survives a physically dropped acknowledgement"
      )
      const serverSocket = server.transport.io.of("/v1").sockets.get(a.id!)!
      const packetOwner = serverSocket as unknown as {
        packet(packet: { type: number }, options?: unknown): void
      }
      const originalPacket = packetOwner.packet
      let dropped = false
      packetOwner.packet = function (packet, options) {
        if (packet.type === 3 && !dropped) {
          dropped = true
          return
        }
        originalPacket.call(this, packet, options)
      }
      await assert.rejects(command(a, "message.send.v1", lost, 1200))
      packetOwner.packet = originalPacket
      assert(dropped)
      const lostRecovery = await post(
        client,
        origin,
        "/api/v1/messages",
        lost.command,
        lost.idempotencyKey
      )
      assert.equal(lostRecovery.status(), 201)
      await countTruth((await lostRecovery.json()).data.messageId)
      pass("actual-commit-lost-ack-http-retry-one-message-audit-intent")
      const readInput = {
        idempotencyKey: randomUUID(),
        command: {
          conversationId,
          throughMessageId: firstAck.result.messageId,
          clientEventId: randomUUID(),
        },
      }
      const read = await command(b, "message.read.v1", readInput)
      assert.equal(read.status, "accepted")
      assert(read.result && "throughSequence" in read.result)
      assert.equal(read.result?.throughSequence, 1)
      const replayRead = await post(
        provider,
        origin,
        "/api/v1/messages/read",
        readInput.command,
        readInput.idempotencyKey
      )
      assert.equal(replayRead.status(), 200)
      assert.equal((await replayRead.json()).data.version, read.result?.version)
      const olderRead = await command(b, "message.read.v1", {
        idempotencyKey: randomUUID(),
        command: { ...readInput.command, clientEventId: randomUUID() },
      })
      assert(olderRead.result && "throughSequence" in olderRead.result)
      assert.equal(olderRead.result?.throughSequence, 1)
      pass("socket-read-http-replay-and-monotonic-watermark")
      const b1 = await sendInput("Please pay me outside JNBK by bank transfer")
      assert.equal(
        (await command(a, "message.send.v1", b1)).code,
        "CONTACT_POLICY_BLOCKED"
      )
      const stale = await sendInput("Stale command")
      stale.command.expectedConversationVersion = 1
      assert.equal(
        (await command(a, "message.send.v1", stale)).code,
        "VERSION_CONFLICT"
      )
      const attachment = await sendInput("")
      const attachmentAck = await command(a, "message.send.v1", {
        ...attachment,
        command: { ...attachment.command, attachmentUploadIds: [randomUUID()] },
      })
      assert.equal(attachmentAck.status, "rejected")
      const foreign = await sendInput("Attacker cannot write")
      assert.equal(
        (await command(c, "message.send.v1", foreign)).status,
        "rejected"
      )
      pass("b1-stale-version-governed-attachment-and-attacker-denial")
      await mongo.db
        .collection("rate_limit_state")
        .deleteMany({
          entryType: "counter",
          policyCode: /^RL-(CHAT|USER-MUTATION)/u,
        })
      const governed = (await fixtures.spawnAttachmentSeed({
        uri: mongo.uri,
        databaseName: mongo.databaseName,
        runId: mongo.runId,
        conversationId,
        outputPath: path.join(output, "finalized-attachment.json"),
        finalizedOnlyRunId: mongo.runId,
      })) as unknown as {
        uploadId: string
        filename: string
        contentType: string
        bytesBase64: string
        objectRead: Parameters<NonNullable<typeof objects>["put"]>[0]
      }
      objects.put(governed.objectRead, {
        body: Buffer.from(governed.bytesBase64, "base64"),
        contentType: governed.contentType,
      })
      const attached = await sendInput("")
      const attachedCommand = {
        ...attached.command,
        attachmentUploadIds: [governed.uploadId],
      }
      assert.equal(
        (
          await command(b, "message.send.v1", {
            ...attached,
            command: attachedCommand,
          })
        ).status,
        "rejected"
      )
      dropped = false
      packetOwner.packet = function (packet, options) {
        if (packet.type === 3 && !dropped) {
          dropped = true
          return
        }
        originalPacket.call(this, packet, options)
      }
      await assert.rejects(
        command(
          a,
          "message.send.v1",
          { ...attached, command: attachedCommand },
          1200
        )
      )
      packetOwner.packet = originalPacket
      assert(dropped)
      const attachmentRecovery = await post(
        client,
        origin,
        "/api/v1/messages",
        attachedCommand,
        attached.idempotencyKey
      )
      assert.equal(attachmentRecovery.status(), 201)
      const attachmentSend = await command(a, "message.send.v1", {
        ...attached,
        command: attachedCommand,
      })
      assert.equal(
        attachmentSend.status,
        "accepted",
        `Attachment command: ${attachmentSend.code ?? "no code"}`
      )
      assert(attachmentSend.result && "messageId" in attachmentSend.result)
      await countTruth(attachmentSend.result.messageId)
      const attachmentReplay = await post(
        client,
        origin,
        "/api/v1/messages",
        attachedCommand,
        attached.idempotencyKey
      )
      assert.equal(attachmentReplay.status(), 201)
      assert.equal(
        (await attachmentReplay.json()).data.messageId,
        attachmentSend.result.messageId
      )
      await eventually(
        () =>
          durableB.some(
            (event) =>
              event.name === "message.created.v1" &&
              event.message.attachments.some(
                (row) => row.filename === governed.filename
              )
          ),
        "governed attachment socket delivery"
      )
      pass(
        "real-finalized-attachment-owner-denial-socket-bind-lost-ack-http-recovery-replay"
      )
      const durableSnapshot = async () =>
        JSON.stringify(
          await Promise.all([
            mongo.db
              .collection("messages")
              .find({ conversationId })
              .sort({ sequence: 1 })
              .toArray(),
            mongo.db
              .collection("conversation_participants")
              .find({ conversationId })
              .sort({ userId: 1 })
              .toArray(),
            mongo.db
              .collection("audit_events")
              .find({ conversationId })
              .sort({ createdAt: 1 })
              .toArray(),
            mongo.db
              .collection<{ _id: string }>("conversations")
              .findOne({ _id: conversationId }),
          ])
        )
      const before = await durableSnapshot()
      const outboxCount = await mongo.db
        .collection("notifications")
        .countDocuments({ recipientKey: conversationId })
      assert.equal(
        (await command(a, "presence.set.v1", { conversationId, active: true }))
          .status,
        "accepted"
      )
      assert.equal(
        (await command(a, "typing.set.v1", { conversationId, active: true }))
          .status,
        "accepted"
      )
      await eventually(
        () =>
          ephemeralB.some(
            (event) => event.name === "typing.changed.v1" && event.active
          ),
        "typing start"
      )
      const projection = ephemeralB.at(-1)!
      assert.deepEqual(Object.keys(projection).sort(), [
        "active",
        "actor",
        "conversationId",
        "expiresAt",
        "name",
      ])
      assert.deepEqual(Object.keys(projection.actor).sort(), [
        "avatarUrl",
        "displayName",
        "role",
      ])
      assert.equal(ephemeralC.length, 0)
      await eventually(
        () =>
          ephemeralB.some(
            (event) => event.name === "typing.changed.v1" && !event.active
          ),
        "8-second typing expiry",
        12_000
      )
      pass("typing-eight-second-expiry-and-safe-counterpart-only-projection")
      await command(a, "typing.set.v1", { conversationId, active: true })
      await delay(1400)
      ephemeralB.length = 0
      await command(a, "typing.set.v1", { conversationId, active: false })
      await eventually(
        () =>
          ephemeralB.some(
            (event) => event.name === "typing.changed.v1" && !event.active
          ),
        "explicit typing stop"
      )
      pass("real-typing-stop-before-ttl")
      const a2 = await connect(client, origin)
      await command(a2, "room.join.v1", room(conversationId))
      await command(a2, "presence.set.v1", { conversationId, active: true })
      await command(a, "typing.set.v1", { conversationId, active: true })
      await command(a2, "typing.set.v1", { conversationId, active: true })
      await delay(1300)
      ephemeralB.length = 0
      await command(a, "presence.set.v1", { conversationId, active: false })
      await eventually(
        () =>
          ephemeralB.some(
            (event) => event.name === "typing.changed.v1" && event.active
          ),
        "second tab preserves typing"
      )
      assert(
        !ephemeralB.some(
          (event) => event.name === "presence.changed.v1" && !event.active
        )
      )
      a2.disconnect()
      await eventually(
        () =>
          ephemeralB.some(
            (event) => event.name === "presence.changed.v1" && !event.active
          ),
        "last tab disconnect clears presence"
      )
      assert.equal(await durableSnapshot(), before)
      assert.equal(
        await mongo.db
          .collection("notifications")
          .countDocuments({ recipientKey: conversationId }),
        outboxCount
      )
      pass(
        "multi-tab-aggregate-disconnect-no-business-audit-unread-order-outbox-mutations"
      )
      ephemeralB.length = 0
      await command(a, "presence.set.v1", { conversationId, active: true })
      await eventually(
        () =>
          ephemeralB.some(
            (event) => event.name === "presence.changed.v1" && event.active
          ),
        "presence active"
      )
      await eventually(
        () =>
          ephemeralB.some(
            (event) => event.name === "presence.changed.v1" && !event.active
          ),
        "presence server lease expiry",
        35_000
      )
      pass("presence-server-lease-expiry")
      await command(a, "presence.set.v1", { conversationId, active: true })
      await command(a, "typing.set.v1", { conversationId, active: true })
      await mongo.db
        .collection("conversation_participants")
        .updateMany(
          { conversationId, userId: fixtures.PROVIDER_B_ID },
          { $set: { status: "removed" } }
        )
      ephemeralB.length = 0
      await delay(1700)
      assert.equal(ephemeralB.length, 0)
      assert.equal(
        (await command(b, "presence.set.v1", { conversationId, active: true }))
          .code,
        "SOCKET_ROOM_DENIED"
      )
      assert.equal(
        (await command(c, "presence.set.v1", { conversationId, active: true }))
          .code,
        "SOCKET_ROOM_DENIED"
      )
      await mongo.db
        .collection("conversation_participants")
        .updateMany(
          { conversationId, userId: fixtures.PROVIDER_B_ID },
          { $set: { status: "active" } }
        )
      await command(b, "room.join.v1", room(conversationId))
      pass("removed-participant-and-attacker-receive-no-ephemera")
      // Real fixed-window counters: start early in a minute so a lawful window
      // rollover cannot be mistaken for a transport allowance bypass.
      if (Date.now() % 60_000 > 5000)
        await delay(60_000 - (Date.now() % 60_000) + 100)
      await mongo.db
        .collection("rate_limit_state")
        .deleteMany({
          entryType: "counter",
          policyCode: /^RL-(CHAT|USER-MUTATION)/u,
        })
      const budget = await sendInput("One shared HTTP and socket allowance")
      const budgetFirst = await post(
        client,
        origin,
        "/api/v1/messages",
        budget.command,
        budget.idempotencyKey
      )
      assert.equal(budgetFirst.status(), 201)
      for (let i = 0; i < 12; i++) {
        const next = await sendInput(`HTTP shared budget distinct command ${i}`)
        assert.equal(
          (
            await post(
              client,
              origin,
              "/api/v1/messages",
              next.command,
              next.idempotencyKey
            )
          ).status(),
          201
        )
      }
      const budgetCodes: string[] = []
      for (let i = 0; i < 12; i++)
        budgetCodes.push(
          (
            await command(
              a,
              "message.send.v1",
              await sendInput(`Socket shared budget distinct command ${i}`)
            )
          ).code ?? "accepted"
        )
      assert(
        budgetCodes.includes("RATE_LIMITED"),
        `Budget trace: ${JSON.stringify({
          codes: budgetCodes,
          counters: await mongo.db
            .collection("rate_limit_state")
            .find(
              { policyCode: "RL-CHAT:v1" },
              { projection: { _id: 0, count: 1, windowStart: 1 } }
            )
            .toArray(),
        })}`
      )
      assert(budgetCodes.filter((code) => code === "accepted").length < 12)
      assert.equal(
        (
          await post(
            client,
            origin,
            "/api/v1/messages",
            budget.command,
            budget.idempotencyKey
          )
        ).status(),
        429
      )
      pass("persistent-combined-http-socket-rate-budget")
    }
    await mongo.db
      .collection("rate_limit_state")
      .deleteMany({
        entryType: "counter",
        policyCode: /^RL-(CHAT|USER-MUTATION)/u,
      })
    await command(a, "presence.set.v1", { conversationId, active: false })
    counterpartBrowser = await chromium.launch({ headless: true })
    const liveProvider = await fixtures.createAuthenticatedContext(
      counterpartBrowser,
      origin,
      sessions.providerBCookie
    )
    await liveProvider.route("**/*", (route) => {
      if (new URL(route.request().url()).origin !== origin) {
        receipt.externalRequests.push(new URL(route.request().url()).origin)
        return route.abort()
      }
      return route.continue()
    })
    // A dedicated, owned Chromium default context with the documented
    // noDefaults CDP option avoids Playwright's forced-focus override. This
    // lets a real tab switch exercise native document.hasFocus/blur behavior.
    const browserPort = await fixtures.freePort()
    nativeFocusProfile = mkdtempSync(path.join(tmpdir(), "jnbk-p5c2b-browser-"))
    nativeFocusProcess = spawn(
      chromium.executablePath(),
      [
        "--headless=new",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        `--remote-debugging-port=${browserPort}`,
        `--user-data-dir=${nativeFocusProfile}`,
        "about:blank",
      ],
      { windowsHide: true, stdio: "ignore" }
    )
    await eventually(async () => {
      try {
        return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).ok
      } catch {
        return false
      }
    }, "owned native-focus Chromium readiness")
    nativeFocusBrowser = await chromium.connectOverCDP(
      `http://127.0.0.1:${browserPort}`,
      { noDefaults: true }
    )
    const liveClient = nativeFocusBrowser.contexts()[0]
    await liveClient.addCookies([
      {
        name: "__session",
        value: sessions.clientACookie,
        url: origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ])
    await liveClient.route("**/*", (route) => {
      if (new URL(route.request().url()).origin !== origin) {
        receipt.externalRequests.push(new URL(route.request().url()).origin)
        return route.abort()
      }
      return route.continue()
    })
    const pageA = await liveClient.newPage(),
      pageB = await liveProvider.newPage()
    await pageA.setViewportSize({ width: 1440, height: 900 })
    await pageA.emulateMedia({ reducedMotion: "reduce" })
    const browserPackets: string[] = []
    for (const [page, label] of [
      [pageA, "client"],
      [pageB, "provider"],
    ] as const)
      page.on("websocket", (websocket) => {
        const capture = (
          direction: string,
          { payload }: { payload: string | Buffer }
        ) => {
          const value = String(payload)
          if (
            browserPackets.length < 100 &&
            /(?:presence\.(?:set|changed)|typing\.(?:set|changed)|server\.error)\.v1/u.test(
              value
            )
          )
            browserPackets.push(`${label} ${direction} ${value}`)
        }
        websocket.on("framesent", (frame) => capture("framesent", frame))
        websocket.on("framereceived", (frame) =>
          capture("framereceived", frame)
        )
      })
    await pageB.setViewportSize({ width: 390, height: 844 })
    for (const page of [pageA, pageB])
      page.on("pageerror", (error) => receipt.consoleErrors.push(error.message))
    for (const page of [pageA, pageB])
      page.on("response", (response) => {
        if (
          response.status() >= 400 &&
          new URL(response.url()).pathname.startsWith("/api/")
        )
          receipt.apiErrors.push(
            `${response.status()} ${new URL(response.url()).pathname}`
          )
      })
    await pageA.goto(
      `${origin}/en/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded" }
    )
    await pageB.goto(
      `${origin}/ar/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded" }
    )
    await pageA
      .getByRole("textbox", { name: "Write a message" })
      .waitFor({ timeout: 60_000 })
    await pageB.getByRole("textbox").last().waitFor({ timeout: 60_000 })
    await pageA.bringToFront()
    try {
      await eventually(
        () =>
          [...server!.transport.io.of("/v1").sockets.values()].some(
            (socket) =>
              socket.id !== a.id &&
              socket.data.identity?.userId === fixtures.CLIENT_A_ID &&
              socket.rooms.has(`conversation:${conversationId}`)
          ),
        "actual Inbox socket join",
        30_000
      )
    } catch (error) {
      process.stdout.write(
        `Browser diagnostics: ${JSON.stringify({ apiErrors: receipt.apiErrors, consoleErrors: receipt.consoleErrors, socketCount: server.transport.io.of("/v1").sockets.size, clientConnections: [...server.transport.io.of("/v1").sockets.values()].filter((socket) => socket.data.identity?.userId === fixtures.CLIENT_A_ID).map((socket) => ({ joined: socket.rooms.has(`conversation:${conversationId}`), original: socket.id === a.id })), visibility: await pageA.evaluate(() => ({ visibility: document.visibilityState, focused: document.hasFocus() })) })}\n`
      )
      const failureScreenshot = path.join(output, "browser-join-failure.png")
      await pageA.screenshot({ path: failureScreenshot })
      receipt.screenshots.push(failureScreenshot)
      throw error
    }
    process.stdout.write(
      `Initial browser visibility: ${JSON.stringify(await Promise.all([pageA, pageB].map((page) => page.evaluate(() => ({ visibility: document.visibilityState, focused: document.hasFocus() })))))}\n`
    )
    try {
      await pageA
        .locator("[data-inbox-realtime-status]")
        .getByText("Connected to this conversation", { exact: true })
        .waitFor({ timeout: 20_000 })
    } catch (error) {
      process.stdout.write(
        `Presence diagnostics: ${JSON.stringify({ packets: browserPackets, statusA: await pageA.locator("[data-inbox-realtime-status]").allTextContents(), statusB: await pageB.locator("[data-inbox-realtime-status]").allTextContents() })}\n`
      )
      throw error
    }
    await pageB
      .locator("[data-inbox-realtime-status]")
      .getByText("متصل بهذه المحادثة", { exact: true })
      .waitFor({ timeout: 20_000 })
    const composer = pageA.getByRole("textbox", { name: "Write a message" })
    await composer.fill("A private draft is never sent by typing")
    await pageB
      .locator("[data-inbox-realtime-status]")
      .getByText("يكتب الآن…", { exact: true })
      .waitFor({ timeout: 10_000 })
    const typingScreenshot = path.join(output, "ar-mobile-typing.png")
    await pageB.screenshot({ path: typingScreenshot, fullPage: true })
    receipt.screenshots.push(typingScreenshot)
    await composer.fill("")
    await pageB
      .locator("[data-inbox-realtime-status]")
      .getByText("متصل بهذه المحادثة", { exact: true })
      .waitFor({ timeout: 10_000 })
    await composer.fill("Draft survives background and reconnect")
    await pageB
      .locator("[data-inbox-realtime-status]")
      .getByText("يكتب الآن…", { exact: true })
      .waitFor({ timeout: 10_000 })
    const background = await liveClient.newPage()
    await background.bringToFront()
    await eventually(
      () => pageA.evaluate(() => !document.hasFocus()),
      "browser actually unfocused"
    )
    try {
      await eventually(
        async () =>
          (
            await pageB.locator("[data-inbox-realtime-status]").innerText()
          ).trim() === "",
        "real browser blur clears typing and presence",
        12_000
      )
    } catch (error) {
      process.stdout.write(
        `Blur diagnostics: ${JSON.stringify({ packets: browserPackets.slice(-30), status: await pageB.locator("[data-inbox-realtime-status]").allTextContents(), source: await pageA.evaluate(() => ({ focused: document.hasFocus(), visibility: document.visibilityState })) })}\n`
      )
      throw error
    }
    await pageA.bringToFront()
    await pageB
      .locator("[data-inbox-realtime-status]")
      .getByText("متصل بهذه المحادثة", { exact: true })
      .waitFor({ timeout: 15_000 })
    assert.equal(
      await composer.inputValue(),
      "Draft survives background and reconnect"
    )
    await composer.fill("Draft remains private after fresh socket reconnect")
    await pageB
      .locator("[data-inbox-realtime-status]")
      .getByText("يكتب الآن…", { exact: true })
      .waitFor({ timeout: 10_000 })
    const browserSocket = [
      ...server.transport.io.of("/v1").sockets.values(),
    ].find(
      (socket) =>
        socket.data.identity?.userId === fixtures.CLIENT_A_ID &&
        socket.id !== a.id
    )!
    const oldBrowserId = browserSocket.id
    browserSocket.disconnect(true)
    await eventually(
      () =>
        [...server!.transport.io.of("/v1").sockets.values()].some(
          (socket) =>
            socket.data.identity?.userId === fixtures.CLIENT_A_ID &&
            socket.id !== a.id &&
            socket.id !== oldBrowserId &&
            socket.rooms.has(`conversation:${conversationId}`)
        ),
      "actual Inbox reconnect with fresh ticket",
      20_000
    )
    await pageB
      .locator("[data-inbox-realtime-status]")
      .getByText("متصل بهذه المحادثة", { exact: true })
      .waitFor({ timeout: 15_000 })
    assert.equal(
      await pageB.getByText("يكتب الآن…", { exact: true }).count(),
      0
    )
    assert.equal(
      await composer.inputValue(),
      "Draft remains private after fresh socket reconnect"
    )
    await background.close()
    pass(
      "actual-browser-typing-empty-stop-background-clear-and-fresh-reconnect-no-draft-replay"
    )
    const seenSocketCommands: string[] = []
    for (const socket of server.transport.io.of("/v1").sockets.values())
      socket.onAny((name: string) => seenSocketCommands.push(name))
    await pageA
      .getByRole("textbox", { name: "Write a message" })
      .fill("Browser socket send with unchanged identity")
    await delay(1800)
    await pageA.getByRole("button", { name: "Send", exact: true }).click()
    await pageA
      .locator('[data-slot="message-scroller-viewport"]')
      .getByText("Browser socket send with unchanged identity", { exact: true })
      .waitFor({ timeout: 30_000 })
    assert(seenSocketCommands.includes("message.send.v1"))
    await pageB.bringToFront()
    await pageB
      .locator('[data-slot="message-scroller-viewport"]')
      .getByText("Browser socket send with unchanged identity", { exact: true })
      .waitFor({ timeout: 30_000 })
    await eventually(
      () => seenSocketCommands.includes("message.read.v1"),
      "actual visible socket read",
      20_000
    )
    assert.equal(await pageB.locator("html").getAttribute("dir"), "rtl")
    for (const [page, name] of [
      [pageA, "en-desktop"],
      [pageB, "ar-mobile"],
    ] as const) {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1
        )
      )
      assert.equal(await page.locator('input[type="file"]').count(), 0)
      const screenshot = path.join(output, `${name}.png`)
      await page.screenshot({ path: screenshot, fullPage: true })
      receipt.screenshots.push(screenshot)
    }
    pass("actual-en-ar-inbox-socket-send-visible-read-no-overflow-no-upload-ui")
    await pageA.bringToFront()
    const largeBody = "أ".repeat(5000)
    const beforeLargeSocketCount = seenSocketCommands.filter(
      (name) => name === "message.send.v1"
    ).length
    await pageA
      .getByRole("textbox", { name: "Write a message" })
      .fill(largeBody)
    const largeResponse = pageA.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname === "/api/v1/messages"
    )
    await pageA.getByRole("button", { name: "Send", exact: true }).click()
    assert.equal((await largeResponse).status(), 201)
    assert.equal(
      seenSocketCommands.filter((name) => name === "message.send.v1").length,
      beforeLargeSocketCount
    )
    assert.equal(
      await mongo.db
        .collection("messages")
        .countDocuments({ conversationId, body: largeBody }),
      1
    )
    pass(
      "actual-browser-large-valid-http-message-selected-before-socket-without-truncation"
    )
    const fallback = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.clientACookie
    )
    await fallback.route("**/*", (route) => {
      if (new URL(route.request().url()).origin !== origin) {
        receipt.externalRequests.push(new URL(route.request().url()).origin)
        return route.abort()
      }
      return route.continue()
    })
    await fallback.route("**/api/v1/socket-ticket", (route) => route.abort())
    const fallbackPage = await fallback.newPage()
    await fallbackPage.goto(
      `${origin}/en/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded" }
    )
    await fallbackPage
      .getByRole("textbox", { name: "Write a message" })
      .waitFor({ timeout: 30_000 })
    await fallbackPage
      .getByRole("textbox", { name: "Write a message" })
      .fill("HTTP remains usable without a socket")
    const response = fallbackPage.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname === "/api/v1/messages"
    )
    await fallbackPage
      .getByRole("button", { name: "Send", exact: true })
      .click()
    assert.equal((await response).status(), 201)
    await fallback.close()
    pass("actual-browser-http-fallback")
    const revoked = await sendInput("Revoked session cannot command")
    await mongo.db
      .collection("sessions")
      .updateMany(
        { userId: fixtures.CLIENT_A_ID },
        { $set: { status: "revoked" } }
      )
    await assert.rejects(command(a, "message.send.v1", revoked, 1500))
    assert.equal(
      await mongo.db
        .collection("messages")
        .countDocuments({ conversationId, body: revoked.command.body }),
      0
    )
    pass("session-revoked-between-connection-and-command-denied")
    await mongo.db
      .collection("sessions")
      .updateMany(
        { userId: fixtures.CLIENT_A_ID },
        { $set: { status: "active" } }
      )
    await browser.close()
    await counterpartBrowser.close()
    await (
      await liveClient.newCDPSession(pageA)
    )
      .send("Browser.close")
      .catch(() => undefined)
    await nativeFocusBrowser.close()
    nativeFocusBrowser = undefined
    await eventually(
      () => nativeFocusProcess!.exitCode !== null,
      "owned Chromium exit"
    )
    counterpartBrowser = undefined
    browser = undefined
    await server.close()
    server = undefined
    const startChild = async () => {
      const child = spawn(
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
      ownedServerChild = child
      assert(child.pid)
      assert(!receipt.childPids.includes(child.pid))
      receipt.childPids.push(child.pid)
      let ready = false
      child.stdout!.on("data", (data: Buffer) => {
        if (data.toString().includes("P5C2B_CHILD_READY")) ready = true
      })
      child.stderr!.on("data", (data: Buffer) => process.stderr.write(data))
      await eventually(
        () => {
          if (child.exitCode !== null)
            throw new Error(`Owned child exited ${child.exitCode}`)
          return ready
        },
        "fresh process custom-server readiness",
        60_000
      )
      return child
    }
    const closeChild = async () => {
      const child = ownedServerChild!
      child.stdin!.write("close\n")
      await eventually(
        () => child.exitCode !== null,
        "owned child graceful exit",
        30_000
      )
      assert.equal(child.exitCode, 0)
      ownedServerChild = undefined
    }
    browser = await chromium.launch({ headless: true })
    const restartClient = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.clientACookie
    )
    const restartProvider = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.providerBCookie
    )
    await startChild()
    const restartA = await connect(restartClient, origin),
      restartB = await connect(restartProvider, origin)
    for (const socket of [restartA, restartB])
      await command(socket, "room.join.v1", room(conversationId))
    const restartEvents: EphemeralEventV1[] = []
    restartB.on("presence.changed.v1", (event) => restartEvents.push(event))
    await command(restartA, "presence.set.v1", { conversationId, active: true })
    await eventually(
      () => restartEvents.some((event) => event.active),
      "presence before actual process restart"
    )
    await closeChild()
    assert(!restartA.connected && !restartB.connected)
    await startChild()
    const afterRestart = await connect(restartProvider, origin)
    const stalePresence: EphemeralEventV1[] = []
    afterRestart.on("presence.changed.v1", (event) => stalePresence.push(event))
    await command(afterRestart, "room.join.v1", room(conversationId))
    await delay(1800)
    assert(!stalePresence.some((event) => event.active))
    assert.equal(
      (
        await restartProvider.request.get(
          `${origin}/api/v1/conversations/${conversationId}`
        )
      ).status(),
      200
    )
    await closeChild()
    pass(
      "actual-server-process-restart-clears-presence-preserves-durable-inquiry"
    )
    assert.equal(receipt.externalRequests.length, 0)
    assert.equal(receipt.consoleErrors.length, 0)
  } finally {
    for (const socket of sockets) {
      socket.removeAllListeners()
      socket.disconnect()
    }
    if (ownedServerChild && ownedServerChild.exitCode === null) {
      ownedServerChild.stdin?.write("close\n")
      await Promise.race([once(ownedServerChild, "exit"), delay(25_000)])
      if (ownedServerChild.exitCode === null) ownedServerChild.kill("SIGTERM")
    }
    await browser?.close()
    await counterpartBrowser?.close()
    await nativeFocusBrowser?.close()
    if (nativeFocusProcess && nativeFocusProcess.exitCode === null) {
      nativeFocusProcess.kill("SIGTERM")
      await Promise.race([once(nativeFocusProcess, "exit"), delay(5000)])
    }
    if (nativeFocusProfile && nativeFocusProcess?.exitCode !== null) {
      const resolved = realpathSync(nativeFocusProfile)
      assert.equal(path.dirname(resolved), realpathSync(tmpdir()))
      assert(path.basename(resolved).startsWith("jnbk-p5c2b-browser-"))
      rmSync(resolved, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      })
    }
    await server?.close()
    objects?.dispose()
    disposeAttachmentCommands?.()
    disposeMongo?.()
    await mongo.client.close().catch(() => undefined)
    // Kill only the child handle created above; retain its owned proof evidence.
    mongo.process.kill("SIGTERM")
    if (mongo.process.exitCode === null)
      await Promise.race([once(mongo.process, "exit"), delay(5000)])
    if (mongo.process.exitCode === null) mongo.process.kill("SIGKILL")
    receipt.cleanup = true
    writeFileSync(
      path.join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2)
    )
    process.stdout.write(
      `P5C2B receipt: ${path.join(output, "receipt.json")}\n`
    )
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
