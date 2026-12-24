import { createHash } from "node:crypto"

import {
  canonicalizeJson,
  type CanonicalJsonHash,
} from "@/lib/domain/services/gigs/canonical-json"

/** Produces the canonical JSON snapshot digest with Node's SHA-256 primitive. */
export function hashCanonicalJson(value: unknown): CanonicalJsonHash {
  const digest = createHash("sha256")
    .update(canonicalizeJson(value), "utf8")
    .digest("hex")
  return ("sha256:" + digest) as CanonicalJsonHash
}
