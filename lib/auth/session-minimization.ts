import "server-only"

import type { SessionData } from "@auth0/nextjs-auth0/types"

import { extractConnectionClaim } from "@/lib/auth/auth0-claims"
import {
  deriveUpstreamRegistrationProfileHints,
  readUpstreamRegistrationProfileHints,
  setUpstreamRegistrationProfileHints,
} from "@/lib/auth/upstream-registration-profile-hints"
import { readJnbkSessionMetadata } from "@/lib/auth/web-session-reference"

const STRIPPED_SESSION_KEYS = [
  "tokenSet",
  "accessToken",
  "refreshToken",
  "idToken",
] as const

export function minimizeAuth0Session(
  session: SessionData,
  connectionClaimNamespace: string
): SessionData {
  const sourceUser = (session.user ?? {}) as Record<string, unknown>
  const derivedProfileHints = deriveUpstreamRegistrationProfileHints(sourceUser)
  const existingProfileHints = readUpstreamRegistrationProfileHints(session)
  const profileHints =
    derivedProfileHints.displayNameHint === undefined
      ? existingProfileHints
      : derivedProfileHints
  const sub = sourceUser.sub
  const connectionClaim = extractConnectionClaim(
    sourceUser,
    connectionClaimNamespace
  )

  const minimizedUser: Record<string, unknown> = {}
  if (typeof sub === "string" && sub.length > 0) {
    minimizedUser.sub = sub
  }
  if (typeof connectionClaim === "string" && connectionClaim.length > 0) {
    minimizedUser[connectionClaimNamespace] = connectionClaim
  }

  const metadata = readJnbkSessionMetadata(session)
  const minimized = {
    user: minimizedUser as SessionData["user"],
    internal: session.internal,
    ...(metadata ? { jnbk: metadata } : {}),
  } as unknown as SessionData

  setUpstreamRegistrationProfileHints(minimized, profileHints)

  for (const key of STRIPPED_SESSION_KEYS) {
    if (key in minimized) {
      delete (minimized as Record<string, unknown>)[key]
    }
  }

  return minimized
}
