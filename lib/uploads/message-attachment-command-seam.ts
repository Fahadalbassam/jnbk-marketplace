import "server-only"
import type { MongoClient } from "mongodb"
import { resolveBrowserProofMongoClient } from "@/lib/db/browser-proof-client-seam"

const SLOT = Symbol.for("jnbk.test.message-attachment.command-repository.v1")
type Slot = { client: MongoClient }
type Scope = typeof globalThis & { [SLOT]?: Slot }
/** Process-owned TEST repository with the existing governed attachment policies.
 * This never installs upload routes, enables a provider or skips binding checks. */
export function installMessageAttachmentCommandSeam(
  client: MongoClient
): () => void {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.APP_ENV !== "test" ||
    resolveBrowserProofMongoClient() !== client
  )
    throw new Error("Owned disposable proof client required")
  const scope = globalThis as Scope
  if (scope[SLOT]) throw new Error("Attachment command proof already installed")
  const slot = { client }
  scope[SLOT] = slot
  return () => {
    if (scope[SLOT] === slot) delete scope[SLOT]
  }
}
export function resolveMessageAttachmentCommandSeam(
  client: MongoClient
): boolean {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.APP_ENV !== "test" ||
    resolveBrowserProofMongoClient() !== client
  )
    return false
  const slot = (globalThis as Scope)[SLOT]
  return slot?.client === client
}
