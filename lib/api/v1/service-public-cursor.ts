import "server-only"

import { createHash, createHmac, timingSafeEqual } from "node:crypto"

import {
  PUBLIC_SERVICE_CURSOR_SCHEMA_VERSION,
  type PublicServiceListQueryV1,
} from "@/lib/contracts/services/public-service-v1"
import type { PublicServiceSeek } from "@/lib/db/repositories/public-service.repository"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"
import { PUBLIC_SERVICE_MAX_CURSOR_LENGTH } from "@/lib/api/v1/service-public-query"

const CURSOR_DOMAIN = "jnbk-public-service-cursor-v1\0"
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u
const SHA256_BASE64URL_LENGTH = 43

export type PublicServiceCursorQueryIdentity = Readonly<{
  locale: PublicServiceListQueryV1["locale"]
  mode: PublicServiceListQueryV1["mode"]
  categoryKey: string | null
  skillId: string | null
  providerHandle: string | null
  currency: string | null
  direction: "asc" | "desc" | null
  minPrice: string | null
  maxPrice: string | null
}>

type CursorPayload = Readonly<{
  v: typeof PUBLIC_SERVICE_CURSOR_SCHEMA_VERSION
  q: string
  k: "published" | "price"
  p: string
  m: string
  i: string
}>

export class PublicServiceCursorError extends TypeError {
  readonly code = "CURSOR_INVALID"

  constructor() {
    super("Public Service cursor is invalid")
    this.name = "PublicServiceCursorError"
  }
}

export function publicServiceCursorQueryIdentity(
  query: PublicServiceListQueryV1
): PublicServiceCursorQueryIdentity {
  if (query.mode === "newest") {
    return Object.freeze({
      locale: query.locale,
      mode: query.mode,
      categoryKey: null,
      skillId: null,
      providerHandle: null,
      currency: null,
      direction: null,
      minPrice: null,
      maxPrice: null,
    })
  }
  if (query.mode === "category") {
    return Object.freeze({
      locale: query.locale,
      mode: query.mode,
      categoryKey: query.categoryKey,
      skillId: null,
      providerHandle: null,
      currency: null,
      direction: null,
      minPrice: null,
      maxPrice: null,
    })
  }
  if (query.mode === "skill") {
    return Object.freeze({
      locale: query.locale,
      mode: query.mode,
      categoryKey: null,
      skillId: query.skillId,
      providerHandle: null,
      currency: null,
      direction: null,
      minPrice: null,
      maxPrice: null,
    })
  }
  if (query.mode === "provider") {
    return Object.freeze({
      locale: query.locale,
      mode: query.mode,
      categoryKey: null,
      skillId: null,
      providerHandle: query.providerHandle,
      currency: null,
      direction: null,
      minPrice: null,
      maxPrice: null,
    })
  }
  return Object.freeze({
    locale: query.locale,
    mode: query.mode,
    categoryKey: null,
    skillId: null,
    providerHandle: null,
    currency: query.currency,
    direction: query.direction,
    minPrice: query.minPrice?.toString() ?? null,
    maxPrice: query.maxPrice?.toString() ?? null,
  })
}

function canonicalIdentity(identity: PublicServiceCursorQueryIdentity): string {
  return JSON.stringify(identity)
}

function queryDigest(identity: PublicServiceCursorQueryIdentity): string {
  return createHash("sha256")
    .update(canonicalIdentity(identity), "utf8")
    .digest("base64url")
}

function payloadJson(payload: CursorPayload): string {
  return JSON.stringify({
    v: payload.v,
    q: payload.q,
    k: payload.k,
    p: payload.p,
    m: payload.m,
    i: payload.i,
  })
}

function signature(unsigned: string, secret: string): Buffer {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new PublicServiceCursorError()
  }
  return createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(CURSOR_DOMAIN, "utf8")
    .update(unsigned, "utf8")
    .digest()
}

function decodeCanonicalBase64Url(segment: string): Buffer {
  if (!BASE64URL_PATTERN.test(segment) || segment.includes("=")) {
    throw new PublicServiceCursorError()
  }
  let decoded: Buffer
  try {
    decoded = Buffer.from(segment, "base64url")
  } catch {
    throw new PublicServiceCursorError()
  }
  if (decoded.length === 0 || decoded.toString("base64url") !== segment) {
    throw new PublicServiceCursorError()
  }
  return decoded
}

export function encodePublicServiceCursor(
  position: PublicServiceSeek,
  identity: PublicServiceCursorQueryIdentity,
  secret: string
): string {
  const serviceId = parseLowercaseUuid(
    position.serviceId,
    "Public Service cursor serviceId"
  )
  let payload: CursorPayload
  if (position.kind === "published") {
    const publishedAt = new Date(position.activePublishedAt.getTime())
    if (!Number.isFinite(publishedAt.getTime())) throw new PublicServiceCursorError()
    payload = Object.freeze({
      v: PUBLIC_SERVICE_CURSOR_SCHEMA_VERSION,
      q: queryDigest(identity),
      k: "published",
      p: publishedAt.toISOString(),
      m: "",
      i: serviceId,
    })
  } else {
    if (position.activeStartingPriceMinor < BigInt(0)) {
      throw new PublicServiceCursorError()
    }
    payload = Object.freeze({
      v: PUBLIC_SERVICE_CURSOR_SCHEMA_VERSION,
      q: queryDigest(identity),
      k: "price",
      p: "",
      m: position.activeStartingPriceMinor.toString(),
      i: serviceId,
    })
  }
  const encodedPayload = Buffer.from(payloadJson(payload), "utf8").toString(
    "base64url"
  )
  const unsigned = `v1.${encodedPayload}`
  const token = `${unsigned}.${signature(unsigned, secret).toString("base64url")}`
  if (token.length > PUBLIC_SERVICE_MAX_CURSOR_LENGTH) {
    throw new PublicServiceCursorError()
  }
  return token
}

export function decodePublicServiceCursor(
  token: string,
  identity: PublicServiceCursorQueryIdentity,
  secret: string
): PublicServiceSeek {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > PUBLIC_SERVICE_MAX_CURSOR_LENGTH
  ) {
    throw new PublicServiceCursorError()
  }
  const segments = token.split(".")
  if (segments.length !== 3 || segments[0] !== "v1") {
    throw new PublicServiceCursorError()
  }
  const payloadSegment = segments[1]!
  const signatureSegment = segments[2]!
  if (signatureSegment.length !== SHA256_BASE64URL_LENGTH) {
    throw new PublicServiceCursorError()
  }
  const suppliedSignature = decodeCanonicalBase64Url(signatureSegment)
  const expectedSignature = signature(`v1.${payloadSegment}`, secret)
  if (
    suppliedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(suppliedSignature, expectedSignature)
  ) {
    throw new PublicServiceCursorError()
  }

  const payloadBuffer = decodeCanonicalBase64Url(payloadSegment)
  let raw: string
  let parsed: unknown
  try {
    raw = new TextDecoder("utf-8", { fatal: true }).decode(payloadBuffer)
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new PublicServiceCursorError()
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.getPrototypeOf(parsed) !== Object.prototype
  ) {
    throw new PublicServiceCursorError()
  }
  const record = parsed as Record<string, unknown>
  if (
    Reflect.ownKeys(record).some((key) => typeof key !== "string") ||
    Object.keys(record).length !== 6 ||
    record.v !== PUBLIC_SERVICE_CURSOR_SCHEMA_VERSION ||
    typeof record.q !== "string" ||
    record.q.length !== SHA256_BASE64URL_LENGTH ||
    record.q !== queryDigest(identity) ||
    (record.k !== "published" && record.k !== "price") ||
    typeof record.p !== "string" ||
    typeof record.m !== "string" ||
    typeof record.i !== "string"
  ) {
    throw new PublicServiceCursorError()
  }
  const canonical = payloadJson(record as unknown as CursorPayload)
  if (canonical !== raw) throw new PublicServiceCursorError()

  let serviceId: string
  try {
    serviceId = parseLowercaseUuid(record.i, "Public Service cursor serviceId")
  } catch {
    throw new PublicServiceCursorError()
  }

  if (record.k === "published") {
    if (record.m !== "") throw new PublicServiceCursorError()
    const publishedAt = new Date(record.p)
    if (
      !Number.isFinite(publishedAt.getTime()) ||
      publishedAt.toISOString() !== record.p
    ) {
      throw new PublicServiceCursorError()
    }
    return Object.freeze({
      kind: "published",
      activePublishedAt: publishedAt,
      serviceId,
    })
  }

  if (record.p !== "") throw new PublicServiceCursorError()
  if (!/^(?:0|[1-9][0-9]*)$/u.test(record.m)) {
    throw new PublicServiceCursorError()
  }
  return Object.freeze({
    kind: "price",
    activeStartingPriceMinor: BigInt(record.m),
    serviceId,
  })
}
