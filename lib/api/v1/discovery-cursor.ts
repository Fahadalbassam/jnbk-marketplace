import "server-only"

import { createHash, createHmac, timingSafeEqual } from "node:crypto"

import {
  DISCOVERY_CURSOR_SCHEMA_VERSION,
  type DiscoveryLocaleV1,
} from "@/lib/contracts/discovery-v1"
import type { PublicListingSeek } from "@/lib/db/repositories/public-listing.repository"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"
import { DISCOVERY_MAX_CURSOR_LENGTH } from "@/lib/api/v1/discovery-query"

const CURSOR_DOMAIN = "jnbk-public-discovery-cursor-v1\0"
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u
const SHA256_BASE64URL_LENGTH = 43

export type DiscoveryCursorQueryIdentity = Readonly<{
  kind: "listing"
  locale: DiscoveryLocaleV1
  category: null
  condition: null
  sort: "newest"
}>

type CursorPayload = Readonly<{
  v: typeof DISCOVERY_CURSOR_SCHEMA_VERSION
  k: "listing"
  s: "newest"
  q: string
  p: string
  i: string
}>

export class DiscoveryCursorError extends TypeError {
  readonly code = "CURSOR_INVALID"

  constructor() {
    super("Discovery cursor is invalid")
    this.name = "DiscoveryCursorError"
  }
}

export function discoveryCursorQueryIdentity(
  locale: DiscoveryLocaleV1
): DiscoveryCursorQueryIdentity {
  return Object.freeze({
    kind: "listing",
    locale,
    category: null,
    condition: null,
    sort: "newest",
  })
}

function canonicalIdentity(identity: DiscoveryCursorQueryIdentity): string {
  return JSON.stringify({
    kind: identity.kind,
    locale: identity.locale,
    category: identity.category,
    condition: identity.condition,
    sort: identity.sort,
  })
}

function queryDigest(identity: DiscoveryCursorQueryIdentity): string {
  return createHash("sha256")
    .update(canonicalIdentity(identity), "utf8")
    .digest("base64url")
}

function payloadJson(payload: CursorPayload): string {
  return JSON.stringify({
    v: payload.v,
    k: payload.k,
    s: payload.s,
    q: payload.q,
    p: payload.p,
    i: payload.i,
  })
}

function signature(unsigned: string, secret: string): Buffer {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new DiscoveryCursorError()
  }
  return createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(CURSOR_DOMAIN, "utf8")
    .update(unsigned, "utf8")
    .digest()
}

function decodeCanonicalBase64Url(segment: string): Buffer {
  if (!BASE64URL_PATTERN.test(segment) || segment.includes("=")) {
    throw new DiscoveryCursorError()
  }
  let decoded: Buffer
  try {
    decoded = Buffer.from(segment, "base64url")
  } catch {
    throw new DiscoveryCursorError()
  }
  if (decoded.length === 0 || decoded.toString("base64url") !== segment) {
    throw new DiscoveryCursorError()
  }
  return decoded
}

export function encodeDiscoveryCursor(
  position: PublicListingSeek,
  identity: DiscoveryCursorQueryIdentity,
  secret: string
): string {
  const publishedAt = new Date(position.publishedAt.getTime())
  if (!Number.isFinite(publishedAt.getTime())) throw new DiscoveryCursorError()
  const listingId = parseLowercaseUuid(
    position.listingId,
    "Discovery cursor listing id"
  )
  const payload: CursorPayload = Object.freeze({
    v: DISCOVERY_CURSOR_SCHEMA_VERSION,
    k: "listing",
    s: "newest",
    q: queryDigest(identity),
    p: publishedAt.toISOString(),
    i: listingId,
  })
  const encodedPayload = Buffer.from(payloadJson(payload), "utf8").toString(
    "base64url"
  )
  const unsigned = `v1.${encodedPayload}`
  const token = `${unsigned}.${signature(unsigned, secret).toString("base64url")}`
  if (token.length > DISCOVERY_MAX_CURSOR_LENGTH) {
    throw new DiscoveryCursorError()
  }
  return token
}

export function decodeDiscoveryCursor(
  token: string,
  identity: DiscoveryCursorQueryIdentity,
  secret: string
): PublicListingSeek {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > DISCOVERY_MAX_CURSOR_LENGTH
  ) {
    throw new DiscoveryCursorError()
  }
  const segments = token.split(".")
  if (segments.length !== 3 || segments[0] !== "v1") {
    throw new DiscoveryCursorError()
  }
  const payloadSegment = segments[1]!
  const signatureSegment = segments[2]!
  if (signatureSegment.length !== SHA256_BASE64URL_LENGTH) {
    throw new DiscoveryCursorError()
  }
  const suppliedSignature = decodeCanonicalBase64Url(signatureSegment)
  const expectedSignature = signature(`v1.${payloadSegment}`, secret)
  if (
    suppliedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(suppliedSignature, expectedSignature)
  ) {
    throw new DiscoveryCursorError()
  }

  const payloadBuffer = decodeCanonicalBase64Url(payloadSegment)
  let raw: string
  let parsed: unknown
  try {
    raw = new TextDecoder("utf-8", { fatal: true }).decode(payloadBuffer)
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new DiscoveryCursorError()
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.getPrototypeOf(parsed) !== Object.prototype
  ) {
    throw new DiscoveryCursorError()
  }
  const record = parsed as Record<string, unknown>
  if (
    Reflect.ownKeys(record).some((key) => typeof key !== "string") ||
    Object.keys(record).length !== 6 ||
    record.v !== DISCOVERY_CURSOR_SCHEMA_VERSION ||
    record.k !== "listing" ||
    record.s !== "newest" ||
    typeof record.q !== "string" ||
    record.q.length !== SHA256_BASE64URL_LENGTH ||
    record.q !== queryDigest(identity) ||
    typeof record.p !== "string" ||
    typeof record.i !== "string"
  ) {
    throw new DiscoveryCursorError()
  }
  const canonical = payloadJson(record as unknown as CursorPayload)
  if (canonical !== raw) throw new DiscoveryCursorError()

  const publishedAt = new Date(record.p)
  if (
    !Number.isFinite(publishedAt.getTime()) ||
    publishedAt.toISOString() !== record.p
  ) {
    throw new DiscoveryCursorError()
  }
  let listingId: string
  try {
    listingId = parseLowercaseUuid(record.i, "Discovery cursor listing id")
  } catch {
    throw new DiscoveryCursorError()
  }
  return Object.freeze({ publishedAt, listingId })
}
