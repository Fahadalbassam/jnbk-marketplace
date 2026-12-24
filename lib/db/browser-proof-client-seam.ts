import "server-only"

import type { MongoClient } from "mongodb"

const SLOT = Symbol.for("jnbk.test.browser-proof.mongo-client.v1")
const AUTHORITY = Symbol.for(
  "jnbk.test.browser-proof.mongo-client.authority.v1"
)

type BrowserProofMongoClientSlot = Readonly<{
  authority: symbol
  client: MongoClient
}>

type GlobalWithBrowserProofMongoClient = typeof globalThis & {
  [SLOT]?: BrowserProofMongoClientSlot
}

function testProcessOwnsAuthority(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.APP_ENV === "test"
}

/**
 * Installs an already-connected disposable client for one in-process browser
 * proof server. There is deliberately no environment-variable or HTTP-input
 * selection path.
 */
export function installBrowserProofMongoClient(
  client: MongoClient
): () => void {
  if (!testProcessOwnsAuthority()) {
    throw new Error("Browser proof Mongo authority requires APP_ENV=test")
  }

  const scope = globalThis as GlobalWithBrowserProofMongoClient
  if (scope[SLOT] !== undefined) {
    throw new Error("Browser proof Mongo authority is already installed")
  }
  const installed = Object.freeze({ authority: AUTHORITY, client })
  scope[SLOT] = installed

  return () => {
    if (scope[SLOT] === installed) delete scope[SLOT]
  }
}

export function resolveBrowserProofMongoClient(): MongoClient | null {
  if (!testProcessOwnsAuthority()) return null
  const slot = (globalThis as GlobalWithBrowserProofMongoClient)[SLOT]
  return slot?.authority === AUTHORITY ? slot.client : null
}
