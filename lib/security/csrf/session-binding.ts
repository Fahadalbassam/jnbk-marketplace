import "server-only"

import type { SessionData } from "@auth0/nextjs-auth0/types"

/**
 * Resolves the stable server-trusted session identifier used for CSRF binding.
 * Never returns the raw identifier to callers outside this module boundary.
 */
export function resolveCsrfSessionIdentifier(
  session: SessionData
): string | null {
  const sid = session.internal?.sid
  if (typeof sid === "string" && sid.length > 0) {
    return sid
  }
  return null
}
