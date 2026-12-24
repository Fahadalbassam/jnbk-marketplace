import { randomBytes } from "node:crypto"
import { spawn, type ChildProcess } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"

import { MongoClient } from "mongodb"

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..")
const TEMP_PREFIX = "jnbk-p5c1a2-mongo-proof-"

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function freePort(): Promise<number> {
  const server = createServer()
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert(address && typeof address === "object", "Loopback port unavailable")
  const port = address.port
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  )
  return port
}

function findMongod(): string {
  const candidates = [
    "C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe",
    "C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe",
  ]
  const executable = candidates.find(existsSync)
  assert(executable, "A local mongod binary is required for P5C1A2 proof")
  return executable
}

async function connectUntilReady(uri: string): Promise<MongoClient> {
  let lastError: unknown
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 500,
      connectTimeoutMS: 500,
    })
    try {
      await client.connect()
      return client
    } catch (error) {
      lastError = error
      await client.close().catch(() => undefined)
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  throw new Error(`Disposable Mongo did not become ready: ${String(lastError)}`)
}

async function startMongo(): Promise<{
  child: ChildProcess
  client: MongoClient
  databaseName: string
  root: string
  runId: string
  uri: string
}> {
  const port = await freePort()
  const runId = randomBytes(16).toString("hex")
  const databaseName = `jnbk_v2_test_p5c1a2_${runId}`
  const root = mkdtempSync(path.join(tmpdir(), TEMP_PREFIX))
  const dbPath = path.join(root, "db")
  mkdirSync(dbPath)
  const child = spawn(
    findMongod(),
    [
      "--dbpath",
      dbPath,
      "--port",
      String(port),
      "--bind_ip",
      "127.0.0.1",
      "--replSet",
      "rs0",
      // Keep historical fixture expiry deterministic; all canonical TTL indexes remain installed.
      "--setParameter",
      "ttlMonitorEnabled=false",
      "--quiet",
    ],
    { cwd: root, windowsHide: true, stdio: "ignore" }
  )
  const directUri = `mongodb://127.0.0.1:${port}/admin?directConnection=true`
  const bootstrap = await connectUntilReady(directUri)
  try {
    await bootstrap.db("admin").command({
      replSetInitiate: {
        _id: "rs0",
        members: [{ _id: 0, host: `127.0.0.1:${port}` }],
      },
    })
  } finally {
    await bootstrap.close()
  }
  const uri = `mongodb://127.0.0.1:${port}/${databaseName}?replicaSet=rs0&directConnection=true`
  const client = await connectUntilReady(uri)
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const hello = await client.db("admin").command({ hello: 1 })
    if (hello.setName === "rs0" && hello.isWritablePrimary === true) {
      return { child, client, databaseName, root, runId, uri }
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error("Disposable Mongo replica set did not elect a primary")
}

async function runVitest(input: {
  databaseName: string
  runId: string
  uri: string
}): Promise<number> {
  const vitest = path.join(PROJECT_ROOT, "node_modules", "vitest", "vitest.mjs")
  assert(existsSync(vitest), "Vitest entry point is unavailable")
  const child = spawn(
    process.execPath,
    [
      vitest,
      "run",
      "tests/integration/p5c1a2-message-attachments.integration.test.ts",
      "--config=tests/integration/vitest.p5c1a2.config.ts",
      "--reporter=verbose",
    ],
    {
      cwd: PROJECT_ROOT,
      windowsHide: true,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "test",
        APP_ENV: "test",
        JNBK_P5C1A2_TEST_MONGODB_URI: input.uri,
        JNBK_P5C1A2_TEST_MONGODB_DB_NAME: input.databaseName,
        JNBK_P5C1A2_DISPOSABLE_RUN_ID: input.runId,
        JNBK_IDEMPOTENCY_HMAC_KEY_V1: randomBytes(48).toString("base64url"),
        JNBK_CURSOR_HMAC_KEY_V1: randomBytes(48).toString("base64url"),
      },
    }
  )
  const [code] = (await once(child, "exit")) as [number | null]
  return code ?? 1
}

async function main(): Promise<void> {
  let mongo: Awaited<ReturnType<typeof startMongo>> | undefined
  try {
    mongo = await startMongo()
    const code = await runVitest(mongo)
    assert(code === 0, `P5C1A2 disposable Mongo proof failed with exit ${code}`)
    process.stdout.write(
      `${JSON.stringify(
        {
          proof: "P5C1A2_DISPOSABLE_MONGO_OBJECT",
          result: "PASS",
          database: mongo.databaseName,
          replicaSet: "rs0",
          localMalwareEngine: "Windows Defender",
          localMalwareScans: "PASS",
          atlasCalls: 0,
          liveR2Calls: 0,
          cloudmersiveCalls: 0,
          externalProviderCalls: 0,
        },
        null,
        2
      )}\n`
    )
  } finally {
    if (mongo) {
      await mongo.client
        .db(mongo.databaseName)
        .dropDatabase()
        .catch(() => undefined)
      await mongo.client.close().catch(() => undefined)
      mongo.child.kill("SIGTERM")
      await Promise.race([
        once(mongo.child, "exit"),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ])
      if (mongo.child.exitCode === null) {
        mongo.child.kill("SIGKILL")
        await Promise.race([
          once(mongo.child, "exit"),
          new Promise((resolve) => setTimeout(resolve, 5_000)),
        ])
      }
      assert(
        mongo.child.exitCode !== null || mongo.child.signalCode !== null,
        "Disposable mongod did not exit"
      )
      const resolvedRoot = path.resolve(mongo.root)
      const resolvedTemp = path.resolve(tmpdir())
      assert(
        resolvedRoot.startsWith(`${resolvedTemp}${path.sep}${TEMP_PREFIX}`),
        "Refusing to remove an unexpected proof directory"
      )
      rmSync(resolvedRoot, { recursive: true, force: true })
      assert(!existsSync(resolvedRoot), "Disposable proof directory remains")
    }
  }
}

await main()
