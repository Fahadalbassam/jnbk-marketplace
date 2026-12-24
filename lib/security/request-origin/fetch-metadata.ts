import "server-only"

import type { OriginRejectionReason } from "@/lib/security/request-origin/types"

export type FetchMetadataResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; reason: OriginRejectionReason }>

export function validateFetchMetadata(
  secFetchSite: string | null
): FetchMetadataResult {
  if (!secFetchSite) {
    return { ok: true }
  }
  const normalized = secFetchSite.trim().toLowerCase()
  if (normalized === "cross-site") {
    return { ok: false, reason: "cross_site_fetch" }
  }
  return { ok: true }
}

export function hasMethodOverrideHeader(headers: Headers): boolean {
  const candidates = [
    "x-http-method-override",
    "x-method-override",
    "x-http-method",
  ]
  return candidates.some((name) => {
    const value = headers.get(name)
    return value !== null && value.trim().length > 0
  })
}

const ALLOWED_MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

export function normalizeAllowedMethod(method: string): string | null {
  const upper = method.toUpperCase()
  return ALLOWED_MUTATION_METHODS.has(upper) ? upper : null
}

export function methodNotAllowedAllowHeader(): string {
  return [...ALLOWED_MUTATION_METHODS].join(", ")
}
