import "server-only"

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

import type { SessionData } from "@auth0/nextjs-auth0/types"

const WEB_SESSION_REF_PREFIX = "wsr1_"
const WEB_SESSION_DIGEST_PREFIX = "wsrd1_"
const WEB_SESSION_METADATA_KEY = "jnbk"
const WEB_SESSION_REF_BYTES = 32
const WEB_SESSION_REF_LENGTH = WEB_SESSION_REF_PREFIX.length + 43

export type JnbkSessionMetadata = Readonly<{
  version: 1
  webSessionRef: string
}>

export function generateWebSessionRef(): string {
  return `${WEB_SESSION_REF_PREFIX}${randomBytes(WEB_SESSION_REF_BYTES).toString("base64url")}`
}

export function isValidWebSessionRef(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === WEB_SESSION_REF_LENGTH &&
    value.startsWith(WEB_SESSION_REF_PREFIX) &&
    /^[A-Za-z0-9_-]+$/.test(value.slice(WEB_SESSION_REF_PREFIX.length))
  )
}

export function digestWebSessionRef(
  secret: string,
  webSessionRef: string
): string {
  if (secret.length < 32 || !isValidWebSessionRef(webSessionRef)) {
    throw new TypeError("Web session reference key material is invalid")
  }

  return `${WEB_SESSION_DIGEST_PREFIX}${createHmac("sha256", secret)
    .update(webSessionRef, "utf8")
    .digest("base64url")}`
}

export function webSessionDigestsEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, "utf8")
  const rightBytes = Buffer.from(right, "utf8")
  return (
    leftBytes.length === rightBytes.length &&
    timingSafeEqual(leftBytes, rightBytes)
  )
}

export function setJnbkSessionMetadata(
  session: SessionData,
  webSessionRef: string
): void {
  if (!isValidWebSessionRef(webSessionRef)) {
    throw new TypeError("Web session reference is invalid")
  }
  session[WEB_SESSION_METADATA_KEY] = Object.freeze({
    version: 1,
    webSessionRef,
  } satisfies JnbkSessionMetadata)
}

export function readJnbkSessionMetadata(
  session: SessionData
): JnbkSessionMetadata | null {
  const value = session[WEB_SESSION_METADATA_KEY]
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null
  }
  const candidate = value as Record<string, unknown>
  if (
    Object.keys(candidate).length !== 2 ||
    candidate.version !== 1 ||
    !isValidWebSessionRef(candidate.webSessionRef)
  ) {
    return null
  }
  return Object.freeze({
    version: 1,
    webSessionRef: candidate.webSessionRef,
  })
}
