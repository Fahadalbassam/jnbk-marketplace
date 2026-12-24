import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

import { SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH } from "@/lib/api/v1/service-gig-owner-query"
import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"
import type { ServiceGigDraftState } from "@/lib/domain/services/gigs/lifecycle"

const CURSOR_DOMAIN = "jnbk-service-gig-owner-cursor-v1\0"
const IDENTITY_DOMAIN = "jnbk-service-gig-owner-cursor-identity-v1\0"
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u
const SHA256_BASE64URL_LENGTH = 43

export const SERVICE_GIG_OWNER_CURSOR_SCHEMA_VERSION = 1 as const

export type ServiceGigOwnerCursorIdentity = Readonly<{
  ownerUserId: InternalUserId
  providerProfileId: string
  draftState: ServiceGigDraftState
  sort: "updated-desc"
}>

export type ServiceGigOwnerCursorPosition = Readonly<{
  updatedAt: Date
  serviceId: string
}>

type CursorPayload = Readonly<{
  v: typeof SERVICE_GIG_OWNER_CURSOR_SCHEMA_VERSION
  k: "service-gig-owner"
  s: "updated-desc"
  q: string
  u: string
  i: string
}>

export class ServiceGigOwnerCursorError extends TypeError {
  readonly code = "CURSOR_INVALID"

  constructor() {
    super("Service Gig owner cursor is invalid")
    this.name = "ServiceGigOwnerCursorError"
  }
}

function validateDraftState(value: string): ServiceGigDraftState {
  if (
    value !== "DRAFT" &&
    value !== "SUBMITTED" &&
    value !== "REJECTED" &&
    value !== "ARCHIVED"
  ) {
    throw new ServiceGigOwnerCursorError()
  }
  return value
}

export function serviceGigOwnerCursorIdentity(
  input: Readonly<{
    ownerUserId: InternalUserId
    providerProfileId: string
    draftState: ServiceGigDraftState
  }>
): ServiceGigOwnerCursorIdentity {
  try {
    return Object.freeze({
      ownerUserId: parseInternalUserId(input.ownerUserId),
      providerProfileId: parseLowercaseUuid(
        input.providerProfileId,
        "Service Gig owner cursor provider profile"
      ),
      draftState: validateDraftState(input.draftState),
      sort: "updated-desc" as const,
    })
  } catch {
    throw new ServiceGigOwnerCursorError()
  }
}

function secretBytes(secret: string): Buffer {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new ServiceGigOwnerCursorError()
  }
  return Buffer.from(secret, "utf8")
}

function canonicalIdentity(identity: ServiceGigOwnerCursorIdentity): string {
  return JSON.stringify({
    ownerUserId: identity.ownerUserId,
    providerProfileId: identity.providerProfileId,
    draftState: identity.draftState,
    sort: identity.sort,
  })
}

function identityDigest(
  identity: ServiceGigOwnerCursorIdentity,
  secret: string
): string {
  return createHmac("sha256", secretBytes(secret))
    .update(IDENTITY_DOMAIN, "utf8")
    .update(canonicalIdentity(identity), "utf8")
    .digest("base64url")
}

function payloadJson(payload: CursorPayload): string {
  return JSON.stringify({
    v: payload.v,
    k: payload.k,
    s: payload.s,
    q: payload.q,
    u: payload.u,
    i: payload.i,
  })
}

function signature(unsigned: string, secret: string): Buffer {
  return createHmac("sha256", secretBytes(secret))
    .update(CURSOR_DOMAIN, "utf8")
    .update(unsigned, "utf8")
    .digest()
}

function decodeCanonicalBase64Url(segment: string): Buffer {
  if (!BASE64URL_PATTERN.test(segment) || segment.includes("=")) {
    throw new ServiceGigOwnerCursorError()
  }
  let decoded: Buffer
  try {
    decoded = Buffer.from(segment, "base64url")
  } catch {
    throw new ServiceGigOwnerCursorError()
  }
  if (decoded.length === 0 || decoded.toString("base64url") !== segment) {
    throw new ServiceGigOwnerCursorError()
  }
  return decoded
}

export function encodeServiceGigOwnerCursor(
  position: ServiceGigOwnerCursorPosition,
  identity: ServiceGigOwnerCursorIdentity,
  secret: string
): string {
  if (
    !(position.updatedAt instanceof Date) ||
    !Number.isFinite(position.updatedAt.getTime())
  ) {
    throw new ServiceGigOwnerCursorError()
  }
  const updatedAt = new Date(position.updatedAt.getTime())

  let serviceId: string
  try {
    serviceId = parseLowercaseUuid(
      position.serviceId,
      "Service Gig owner cursor serviceId"
    )
  } catch {
    throw new ServiceGigOwnerCursorError()
  }

  const payload: CursorPayload = Object.freeze({
    v: SERVICE_GIG_OWNER_CURSOR_SCHEMA_VERSION,
    k: "service-gig-owner",
    s: "updated-desc",
    q: identityDigest(identity, secret),
    u: updatedAt.toISOString(),
    i: serviceId,
  })
  const encodedPayload = Buffer.from(payloadJson(payload), "utf8").toString(
    "base64url"
  )
  const unsigned = `v1.${encodedPayload}`
  const token = `${unsigned}.${signature(unsigned, secret).toString("base64url")}`
  if (token.length > SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH) {
    throw new ServiceGigOwnerCursorError()
  }
  return token
}

export function decodeServiceGigOwnerCursor(
  token: string,
  identity: ServiceGigOwnerCursorIdentity,
  secret: string
): ServiceGigOwnerCursorPosition {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH
  ) {
    throw new ServiceGigOwnerCursorError()
  }

  const segments = token.split(".")
  if (segments.length !== 3 || segments[0] !== "v1") {
    throw new ServiceGigOwnerCursorError()
  }
  const payloadSegment = segments[1]!
  const signatureSegment = segments[2]!
  if (signatureSegment.length !== SHA256_BASE64URL_LENGTH) {
    throw new ServiceGigOwnerCursorError()
  }

  const suppliedSignature = decodeCanonicalBase64Url(signatureSegment)
  const expectedSignature = signature(`v1.${payloadSegment}`, secret)
  if (
    suppliedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(suppliedSignature, expectedSignature)
  ) {
    throw new ServiceGigOwnerCursorError()
  }

  const payloadBuffer = decodeCanonicalBase64Url(payloadSegment)
  let raw: string
  let parsed: unknown
  try {
    raw = new TextDecoder("utf-8", { fatal: true }).decode(payloadBuffer)
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new ServiceGigOwnerCursorError()
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.getPrototypeOf(parsed) !== Object.prototype
  ) {
    throw new ServiceGigOwnerCursorError()
  }

  const record = parsed as Record<string, unknown>
  if (
    Reflect.ownKeys(record).some((key) => typeof key !== "string") ||
    Object.keys(record).length !== 6 ||
    record.v !== SERVICE_GIG_OWNER_CURSOR_SCHEMA_VERSION ||
    record.k !== "service-gig-owner" ||
    record.s !== "updated-desc" ||
    typeof record.q !== "string" ||
    record.q.length !== SHA256_BASE64URL_LENGTH ||
    record.q !== identityDigest(identity, secret) ||
    typeof record.u !== "string" ||
    typeof record.i !== "string"
  ) {
    throw new ServiceGigOwnerCursorError()
  }
  if (payloadJson(record as unknown as CursorPayload) !== raw) {
    throw new ServiceGigOwnerCursorError()
  }

  const updatedAt = new Date(record.u)
  if (
    !Number.isFinite(updatedAt.getTime()) ||
    updatedAt.toISOString() !== record.u
  ) {
    throw new ServiceGigOwnerCursorError()
  }

  let serviceId: string
  try {
    serviceId = parseLowercaseUuid(
      record.i,
      "Service Gig owner cursor serviceId"
    )
  } catch {
    throw new ServiceGigOwnerCursorError()
  }
  return Object.freeze({ updatedAt, serviceId })
}
