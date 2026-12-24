import { createRequire } from "node:module"
import { MongoClient } from "mongodb"
import { readP5C1BDisposableMongoTarget } from "./p5c1b-disposable-mongo-target"

createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
const target = readP5C1BDisposableMongoTarget()
if (
  !target ||
  process.env.APP_ENV !== "test" ||
  process.env.NODE_ENV !== "test"
)
  throw new Error("Owned test process required")
const client = await new MongoClient(target.uri).connect()
const hello = await client.db("admin").command({ hello: 1 })
if (hello.setName !== "rs0" || !hello.isWritablePrimary)
  throw new Error("Owned rs0 required")
const identity = await client
  .db(target.databaseName)
  .collection("proof_process_identity")
  .findOne({ runId: target.runId })
if (!identity) throw new Error("Owned disposable database identity required")
const dispose = (
  await import("@/lib/db/browser-proof-client-seam")
).installBrowserProofMongoClient(client)
const server = await (
  await import("../../server")
).startJnbkServer({
  dev: true,
  hostname: "localhost",
  port: Number(process.env.PORT),
})
process.stdout.write("P5C2B_CHILD_READY\n")
let closing = false
process.stdin.on("data", (data: Buffer) => {
  if (data.toString().trim() !== "close" || closing) return
  closing = true
  void server
    .close()
    .then(async () => {
      dispose()
      await client.close()
      process.exit(0)
    })
    .catch(() => process.exit(1))
})
