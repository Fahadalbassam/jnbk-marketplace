import "server-only"

import type { SessionData } from "@auth0/nextjs-auth0/types"

import { BASE_PROFILE_DEFAULT_DISPLAY_NAME } from "@/lib/auth/base-profile-completeness"
import { loadConfig } from "@/lib/config"

export const UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY =
  "jnbkRegistrationProfileHints" as const

const FORBIDDEN_DISPLAY_NAME_CHARACTER =
  /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u
const EMAIL_SHAPED_PATTERN = /\S+@\S+/u
const DISPLAY_NAME_HINT_MAX_CODE_POINTS = 80

export type UpstreamRegistrationProfileHints = Readonly<{
  displayNameHint?: string
}>

type StoredUpstreamRegistrationProfileHints = Readonly<{
  version: 1
  displayNameHint: string
}>

const EMPTY_UPSTREAM_REGISTRATION_PROFILE_HINTS: UpstreamRegistrationProfileHints =
  Object.freeze({})

function normalizeNameText(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    FORBIDDEN_DISPLAY_NAME_CHARACTER.test(value)
  ) {
    return null
  }

  const normalized = value.normalize("NFKC").trim().replace(/\s+/gu, " ")
  if (
    normalized.length === 0 ||
    Array.from(normalized).length > DISPLAY_NAME_HINT_MAX_CODE_POINTS ||
    EMAIL_SHAPED_PATTERN.test(normalized)
  ) {
    return null
  }

  return normalized
}

function normalizeDisplayNameHint(value: unknown): string | null {
  const normalized = normalizeNameText(value)
  if (
    normalized === null ||
    normalized.toLocaleLowerCase("en-US") ===
      BASE_PROFILE_DEFAULT_DISPLAY_NAME.toLocaleLowerCase("en-US")
  ) {
    return null
  }
  return normalized
}

function hintsWithDisplayName(
  displayNameHint: string
): UpstreamRegistrationProfileHints {
  return Object.freeze({ displayNameHint })
}

/**
 * Derive one non-authoritative registration prefill from validated upstream
 * session user data. No contact, avatar, nickname, or raw profile object is
 * retained.
 */
export function deriveUpstreamRegistrationProfileHints(
  user: Record<string, unknown>
): UpstreamRegistrationProfileHints {
  const directName = normalizeDisplayNameHint(user.name)
  if (directName !== null) {
    return hintsWithDisplayName(directName)
  }

  const givenName = normalizeNameText(user.given_name)
  const familyName = normalizeNameText(user.family_name)
  const combinedName = normalizeDisplayNameHint(
    [givenName, familyName]
      .filter((part): part is string => part !== null)
      .join(" ")
  )

  return combinedName === null
    ? EMPTY_UPSTREAM_REGISTRATION_PROFILE_HINTS
    : hintsWithDisplayName(combinedName)
}

/** Strictly read the separately stored, non-authoritative session hint. */
export function readUpstreamRegistrationProfileHints(
  session: SessionData | null | undefined
): UpstreamRegistrationProfileHints {
  const value = session?.[UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY]
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return EMPTY_UPSTREAM_REGISTRATION_PROFILE_HINTS
  }

  const candidate = value as Record<string, unknown>
  if (
    Object.keys(candidate).length !== 2 ||
    candidate.version !== 1 ||
    typeof candidate.displayNameHint !== "string"
  ) {
    return EMPTY_UPSTREAM_REGISTRATION_PROFILE_HINTS
  }

  const normalized = normalizeDisplayNameHint(candidate.displayNameHint)
  if (normalized === null || normalized !== candidate.displayNameHint) {
    return EMPTY_UPSTREAM_REGISTRATION_PROFILE_HINTS
  }

  return hintsWithDisplayName(normalized)
}

/** Store only the strict derived value; an empty/invalid hint removes the key. */
export function setUpstreamRegistrationProfileHints(
  session: SessionData,
  hints: UpstreamRegistrationProfileHints
): void {
  const normalized = normalizeDisplayNameHint(hints.displayNameHint)
  if (normalized === null || normalized !== hints.displayNameHint) {
    delete session[UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY]
    return
  }

  session[UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY] = Object.freeze({
    version: 1,
    displayNameHint: normalized,
  } satisfies StoredUpstreamRegistrationProfileHints)
}

/**
 * Read the current encrypted SDK session without adding profile data to the
 * authentication principal. Missing and pre-hint sessions return an empty
 * strict object.
 */
export async function getCurrentUpstreamRegistrationProfileHints(): Promise<UpstreamRegistrationProfileHints> {
  const config = loadConfig()
  if (!config.auth0.enabled) {
    return EMPTY_UPSTREAM_REGISTRATION_PROFILE_HINTS
  }

  const { createAuth0Client } = await import("@/lib/auth/auth0-client")
  const session = await createAuth0Client(config.auth0).getSession()
  return readUpstreamRegistrationProfileHints(session)
}
