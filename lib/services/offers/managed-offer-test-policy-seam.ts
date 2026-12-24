import "server-only"
import type { MongoClient } from "mongodb"
import { resolveBrowserProofMongoClient } from "@/lib/db/browser-proof-client-seam"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  isManagedOfferPolicyUsable,
  type ManagedOfferPolicy,
} from "@/lib/domain/services/offers/policy"

const SLOT = Symbol.for("jnbk.test.managed-offer.policy.v1")
type Installed = Readonly<{ client: MongoClient; policy: ManagedOfferPolicy }>
type Scope = typeof globalThis & { [SLOT]?: Installed }
function ownsClient(client: MongoClient) {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.APP_ENV === "test" &&
    resolveBrowserProofMongoClient() === client
  )
}
/** Synthetic configuration is installed by the owner of the disposable client,
 * never selected by a request, role, header or environment flag alone. */
export function installManagedOfferTestPolicy(
  client: MongoClient,
  policy: ManagedOfferPolicy
): () => void {
  if (
    !ownsClient(client) ||
    !isManagedOfferPolicyUsable(policy, "test", new Date(), true)
  )
    throw new TypeError("Owned synthetic managed-offer policy required")
  const scope = globalThis as Scope
  if (scope[SLOT])
    throw new TypeError("Managed-offer test policy already installed")
  const installed = Object.freeze({
    client,
    policy: cloneAndDeepFreeze(policy),
  })
  scope[SLOT] = installed
  return () => {
    if (scope[SLOT] === installed) delete scope[SLOT]
  }
}
export function resolveManagedOfferTestPolicy(
  client: MongoClient
): ManagedOfferPolicy | null {
  const slot = (globalThis as Scope)[SLOT]
  return ownsClient(client) && slot?.client === client ? slot.policy : null
}
