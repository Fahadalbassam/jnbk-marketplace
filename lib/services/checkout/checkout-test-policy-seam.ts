import "server-only"
import type { MongoClient } from "mongodb"
import { resolveBrowserProofMongoClient } from "@/lib/db/browser-proof-client-seam"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  isPublicationCheckoutPolicyUsable,
  type PublicationCheckoutPolicy,
} from "@/lib/domain/services/checkout/policy"
const SLOT = Symbol.for("jnbk.test.publication-checkout.policy.v1")
type Installed = Readonly<{
  client: MongoClient
  policy: PublicationCheckoutPolicy
}>
type Scope = typeof globalThis & { [SLOT]?: Installed }
function owns(client: MongoClient) {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.APP_ENV === "test" &&
    resolveBrowserProofMongoClient() === client
  )
}
export function installCheckoutTestPolicy(
  client: MongoClient,
  policy: PublicationCheckoutPolicy
): () => void {
  if (
    !owns(client) ||
    !isPublicationCheckoutPolicyUsable(policy, "test", new Date(), true)
  )
    throw new TypeError("Owned synthetic checkout policy required")
  const scope = globalThis as Scope
  if (scope[SLOT]) throw new TypeError("Checkout test policy already installed")
  const installed = Object.freeze({
    client,
    policy: cloneAndDeepFreeze(policy),
  })
  scope[SLOT] = installed
  return () => {
    if (scope[SLOT] === installed) delete scope[SLOT]
  }
}
export function resolveCheckoutTestPolicy(
  client: MongoClient
): PublicationCheckoutPolicy | null {
  const installed = (globalThis as Scope)[SLOT]
  return owns(client) && installed?.client === client ? installed.policy : null
}
