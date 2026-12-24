import "server-only"

import { Long } from "mongodb"

import { serviceGigDraftContentSchema } from "@/lib/domain/services/gigs/command-schemas"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  SIGNED_INT64_MAX,
  SIGNED_INT64_MIN,
} from "@/lib/domain/services/gigs/money"
import { normalizeReleaseReference } from "@/lib/domain/services/gigs/snapshot-authorities"
import type {
  ReleaseKind,
  ResolvedReleaseRef,
  ServiceGigDraftContent,
} from "@/lib/domain/services/gigs/types"
import type { InternalUserId } from "@/lib/db/object-id"

export const SERVICE_PERSISTENCE_SCHEMA_VERSION = 1 as const

const LOWERCASE_UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const CANONICAL_TOKEN_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,127})$/u
const LOWERCASE_SHA256_DIGEST_PATTERN = /^[0-9a-f]{64}$/u
const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/u
const CANONICAL_INTEGER_PATTERN = /^(?:0|-?[1-9][0-9]*)$/u

export class PersistenceDocumentError extends TypeError {
  readonly code = "PERSISTENCE_DOCUMENT_INVALID"

  constructor(label: string) {
    super(`${label} is invalid`)
    this.name = "PersistenceDocumentError"
  }
}

export function readPersistenceRecord(
  value: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[],
  label: string
): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null)
  ) {
    throw new PersistenceDocumentError(label)
  }

  const record = value as Record<string, unknown>
  const allowed = new Set([...requiredKeys, ...optionalKeys])
  const keys = Reflect.ownKeys(record)
  if (
    keys.some((key) => typeof key !== "string" || !allowed.has(key)) ||
    requiredKeys.some(
      (key) => !Object.prototype.hasOwnProperty.call(record, key)
    )
  ) {
    throw new PersistenceDocumentError(label)
  }

  for (const key of keys) {
    if (typeof key !== "string") throw new PersistenceDocumentError(label)
    const descriptor = Object.getOwnPropertyDescriptor(record, key)
    if (!descriptor?.enumerable || !("value" in descriptor)) {
      throw new PersistenceDocumentError(label)
    }
  }

  return record
}

export function parseSchemaVersion(value: unknown, label: string): 1 {
  if (value !== SERVICE_PERSISTENCE_SCHEMA_VERSION) {
    throw new PersistenceDocumentError(label)
  }
  return SERVICE_PERSISTENCE_SCHEMA_VERSION
}

export function parseLowercaseUuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !LOWERCASE_UUID_V4_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

export function parseInternalOwnerId(
  value: unknown,
  label: string
): InternalUserId {
  return parseLowercaseUuid(value, label) as InternalUserId
}

export function parseCanonicalToken(value: unknown, label: string): string {
  if (typeof value !== "string" || !CANONICAL_TOKEN_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

export function parseBoundedString(
  value: unknown,
  label: string,
  maximum = 512
): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > maximum ||
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

export function parseSha256(value: unknown, label: string): `sha256:${string}` {
  if (typeof value !== "string" || !SHA256_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value as `sha256:${string}`
}

export function parseLowercaseSha256Digest(
  value: unknown,
  label: string
): string {
  if (
    typeof value !== "string" ||
    !LOWERCASE_SHA256_DIGEST_PATTERN.test(value)
  ) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

export function parseDate(value: unknown, label: string): Date {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new PersistenceDocumentError(label)
  }
  return new Date(value.getTime())
}

export function parseNullableDate(value: unknown, label: string): Date | null {
  return value === null ? null : parseDate(value, label)
}

export function parseSafeInteger(
  value: unknown,
  label: string,
  minimum = 0
): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum) {
    throw new PersistenceDocumentError(label)
  }
  return value as number
}

export function parsePositiveInteger(value: unknown, label: string): number {
  return parseSafeInteger(value, label, 1)
}

export function parseNullableUuid(
  value: unknown,
  label: string
): string | null {
  return value === null ? null : parseLowercaseUuid(value, label)
}

export function parseCanonicalTokenArray(
  value: unknown,
  label: string,
  maximum: number
): readonly string[] {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new PersistenceDocumentError(label)
  }
  const parsed = value.map((item) => parseCanonicalToken(item, label))
  if (new Set(parsed).size !== parsed.length) {
    throw new PersistenceDocumentError(label)
  }
  return Object.freeze(parsed)
}

export function parseServiceGigContent(
  value: unknown,
  label: string
): ServiceGigDraftContent {
  const parsed = serviceGigDraftContentSchema.safeParse(value)
  if (!parsed.success) throw new PersistenceDocumentError(label)
  return cloneAndDeepFreeze(parsed.data)
}

export type ServiceGigReleaseRefs = Readonly<{
  taxonomy: ResolvedReleaseRef
  gigSchema: ResolvedReleaseRef
  briefSchema: ResolvedReleaseRef | null
}>

export function parseServiceGigReleaseRefs(
  value: unknown,
  label: string
): ServiceGigReleaseRefs {
  const record = readPersistenceRecord(
    value,
    ["taxonomy", "gigSchema", "briefSchema"],
    [],
    label
  )
  const parseRelease = (
    release: unknown,
    kind: ReleaseKind,
    field: string
  ): ResolvedReleaseRef => {
    try {
      return cloneAndDeepFreeze(
        normalizeReleaseReference(release, kind, `${label}.${field}`)
      )
    } catch {
      throw new PersistenceDocumentError(`${label}.${field}`)
    }
  }

  return Object.freeze({
    taxonomy: parseRelease(record.taxonomy, "service-taxonomy", "taxonomy"),
    gigSchema: parseRelease(
      record.gigSchema,
      "service-gig-schema",
      "gigSchema"
    ),
    briefSchema:
      record.briefSchema === null
        ? null
        : parseRelease(
            record.briefSchema,
            "service-brief-schema",
            "briefSchema"
          ),
  })
}

export type ServiceLegalHoldDocument = Readonly<{
  active: boolean
  holdId: string | null
  authorityCode: string | null
  reviewAt: Date | null
  version: number
}>

export type ServiceRetentionEnvelope = Readonly<{
  deletionState: string
  deletedAt: Date | null
  retentionClass: string
  retentionPolicyVersion: string
  legalHold: ServiceLegalHoldDocument
  purgeAfter: Date | null
}>

export function parseServiceRetentionEnvelope(
  value: unknown,
  label: string
): ServiceRetentionEnvelope {
  const record = readPersistenceRecord(
    value,
    [
      "deletionState",
      "deletedAt",
      "retentionClass",
      "retentionPolicyVersion",
      "legalHold",
      "purgeAfter",
    ],
    [],
    label
  )
  const hold = readPersistenceRecord(
    record.legalHold,
    ["active", "holdId", "authorityCode", "reviewAt", "version"],
    [],
    `${label}.legalHold`
  )
  if (typeof hold.active !== "boolean") {
    throw new PersistenceDocumentError(`${label}.legalHold.active`)
  }
  const parsedHold: ServiceLegalHoldDocument = Object.freeze({
    active: hold.active,
    holdId:
      hold.holdId === null
        ? null
        : parseLowercaseUuid(hold.holdId, `${label}.legalHold.holdId`),
    authorityCode:
      hold.authorityCode === null
        ? null
        : parseCanonicalToken(
            hold.authorityCode,
            `${label}.legalHold.authorityCode`
          ),
    reviewAt: parseNullableDate(hold.reviewAt, `${label}.legalHold.reviewAt`),
    version: parsePositiveInteger(hold.version, `${label}.legalHold.version`),
  })
  const purgeAfter = parseNullableDate(record.purgeAfter, `${label}.purgeAfter`)
  if (parsedHold.active && purgeAfter !== null) {
    throw new PersistenceDocumentError(`${label}.purgeAfter`)
  }

  return Object.freeze({
    deletionState: parseCanonicalToken(
      record.deletionState,
      `${label}.deletionState`
    ),
    deletedAt: parseNullableDate(record.deletedAt, `${label}.deletedAt`),
    retentionClass: parseCanonicalToken(
      record.retentionClass,
      `${label}.retentionClass`
    ),
    retentionPolicyVersion: parseCanonicalToken(
      record.retentionPolicyVersion,
      `${label}.retentionPolicyVersion`
    ),
    legalHold: parsedHold,
    purgeAfter,
  })
}

export function toBsonInt64(value: bigint): Long {
  if (value < SIGNED_INT64_MIN || value > SIGNED_INT64_MAX) {
    throw new PersistenceDocumentError("Service money")
  }
  return Long.fromBigInt(value)
}

export function fromBsonInt64(value: unknown): bigint {
  if (!Long.isLong(value)) {
    throw new PersistenceDocumentError("Stored Service money")
  }
  const parsed = value.toBigInt()
  if (parsed < SIGNED_INT64_MIN || parsed > SIGNED_INT64_MAX) {
    throw new PersistenceDocumentError("Stored Service money")
  }
  return parsed
}

export function parseCanonicalInt64String(
  value: unknown,
  label: string
): string {
  if (typeof value !== "string" || !CANONICAL_INTEGER_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  const parsed = BigInt(value)
  if (parsed < SIGNED_INT64_MIN || parsed > SIGNED_INT64_MAX) {
    throw new PersistenceDocumentError(label)
  }
  return value
}
