import "server-only"

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import type { ServicePublicationDependencies } from "@/lib/services/gigs/service-publication-application"
import type { Db, MongoClient } from "mongodb"

/**
 * Process-owned dependency slot for the disposable browser proof server.
 *
 * The normal Next.js composition never installs this slot. The resolver also
 * rejects production independently of the slot contents, so request data,
 * cookies, headers, query strings, roles, and deploy-time feature flags cannot
 * activate publication execution.
 */
const PROOF_SLOT = Symbol.for(
  "jnbk.services.publication.browser-proof-dependencies.v1"
)
const PROOF_AUTHORITY = Symbol.for(
  "jnbk.services.publication.browser-proof-authority.v1"
)

export type ServicePublicationBrowserProofFactory = (
  input: Readonly<{
    auth: AuthenticatedAccountApiContext
    client: MongoClient
    db: Db
  }>
) => ServicePublicationDependencies

type ProofSlot = Readonly<{
  authority: symbol
  factory: ServicePublicationBrowserProofFactory
}>

type ProofGlobal = typeof globalThis & {
  [PROOF_SLOT]?: ProofSlot
}

function proofRuntimeAllowed(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.APP_ENV === "test"
}

export function installServicePublicationBrowserProofFactory(
  factory: ServicePublicationBrowserProofFactory
): () => void {
  if (!proofRuntimeAllowed()) {
    throw new TypeError(
      "Service publication browser proof composition requires a non-production test runtime"
    )
  }

  const scope = globalThis as ProofGlobal
  if (scope[PROOF_SLOT] !== undefined) {
    throw new TypeError(
      "Service publication browser proof composition is already installed"
    )
  }

  const installed = Object.freeze({
    authority: PROOF_AUTHORITY,
    factory,
  })
  scope[PROOF_SLOT] = installed

  return () => {
    if (scope[PROOF_SLOT] === installed) {
      delete scope[PROOF_SLOT]
    }
  }
}

export function resolveServicePublicationBrowserProofFactory(): ServicePublicationBrowserProofFactory | null {
  if (!proofRuntimeAllowed()) return null

  const slot = (globalThis as ProofGlobal)[PROOF_SLOT]
  return slot?.authority === PROOF_AUTHORITY &&
    typeof slot.factory === "function"
    ? slot.factory
    : null
}
