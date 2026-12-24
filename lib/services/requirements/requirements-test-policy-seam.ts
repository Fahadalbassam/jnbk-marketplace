import "server-only"
import type { MongoClient } from "mongodb"
import { resolveBrowserProofMongoClient } from "@/lib/db/browser-proof-client-seam"
import { P5F_RETENTION_POLICY } from "@/lib/domain/services/requirements/retention"

const SLOT = Symbol.for("jnbk.test.managed-requirements.policy.v1")
type Installed = Readonly<{
  client: MongoClient
  policy: typeof P5F_RETENTION_POLICY
}>
type Scope = typeof globalThis & { [SLOT]?: Installed }
function owned(client: MongoClient) {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.APP_ENV === "test" &&
    resolveBrowserProofMongoClient() === client
  )
}
export function installRequirementsTestPolicy(client: MongoClient): () => void {
  if (!owned(client) || (globalThis as Scope)[SLOT])
    throw new TypeError("Owned disposable requirements policy required")
  const installed = Object.freeze({ client, policy: P5F_RETENTION_POLICY })
  ;(globalThis as Scope)[SLOT] = installed
  return () => {
    if ((globalThis as Scope)[SLOT] === installed)
      delete (globalThis as Scope)[SLOT]
  }
}
export function resolveRequirementsTestPolicy(
  client: MongoClient
): typeof P5F_RETENTION_POLICY | null {
  const entry = (globalThis as Scope)[SLOT]
  return owned(client) && entry?.client === client ? entry.policy : null
}
