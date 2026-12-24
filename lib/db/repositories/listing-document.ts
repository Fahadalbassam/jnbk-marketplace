import "server-only"

import { Long } from "mongodb"

import {
  LISTING_DOCUMENT_SCHEMA_VERSION,
  isListingCondition,
  isListingLifecycleState,
  isListingModerationState,
  type ListingCondition,
  type ListingDeletionState,
  type ListingLifecycleState,
  type ListingLocalizedText,
  type ListingModerationState,
  type ListingRecord,
  type ListingTaxonomyRelease,
} from "@/lib/domain/shop/listing"
import {
  normalizePlainText,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"
import {
  parseCanonicalToken,
  parseDate,
  parseLowercaseUuid,
  parseNullableDate,
  parsePositiveInteger,
  parseSchemaVersion,
  readPersistenceRecord,
} from "@/lib/db/repositories/service-persistence"
import type { TaxonomyReleaseStatus } from "@/lib/taxonomy/types"

export type ListingDocument = Readonly<{
  _id: string
  schemaVersion: typeof LISTING_DOCUMENT_SCHEMA_VERSION
  ownerUserId: string
  title: Readonly<{ en: string; ar: string }>
  description: Readonly<{ en: string; ar: string }>
  price: Readonly<{ amountMinor: Long; currency: "SAR" }>
  categoryKey: string
  taxonomyRelease: Readonly<{
    id: string
    version: string
    status: TaxonomyReleaseStatus
  }>
  condition: ListingCondition
  lifecycleState: ListingLifecycleState
  moderationState: ListingModerationState
  deletionState: ListingDeletionState
  deletedAt: Date | null
  publishedAt: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export const LISTING_DOCUMENT_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  ownerUserId: 1,
  title: 1,
  description: 1,
  price: 1,
  categoryKey: 1,
  taxonomyRelease: 1,
  condition: 1,
  lifecycleState: 1,
  moderationState: 1,
  deletionState: 1,
  deletedAt: 1,
  publishedAt: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const satisfies Record<keyof ListingDocument, 1>

const TAXONOMY_RELEASE_STATUSES: readonly TaxonomyReleaseStatus[] =
  Object.freeze([
    "candidate",
    "candidate-translation-review-required",
    "draft",
    "published",
    "deprecated",
  ])

const MAX_SAFE_MINOR = BigInt(Number.MAX_SAFE_INTEGER)

function parseLocalizedText(
  value: unknown,
  label: string,
  mode: "single-line" | "multiline",
  minimum: number,
  maximum: number
): ListingLocalizedText {
  const record = readPersistenceRecord(value, ["en", "ar"], [], label)
  const parseMember = (locale: "en" | "ar"): string => {
    const source = record[locale]
    if (typeof source !== "string") {
      throw new TypeError(`${label}.${locale} is invalid`)
    }
    const normalized = normalizePlainText(source, mode)
    const length = unicodeCodePointLength(normalized)
    if (normalized !== source || length < minimum || length > maximum) {
      throw new TypeError(`${label}.${locale} is invalid`)
    }
    return normalized
  }

  return Object.freeze({ en: parseMember("en"), ar: parseMember("ar") })
}

function parsePrice(value: unknown): ListingRecord["price"] {
  const record = readPersistenceRecord(
    value,
    ["amountMinor", "currency"],
    [],
    "Listing price"
  )
  if (!Long.isLong(record.amountMinor)) {
    throw new TypeError("Listing price amountMinor is invalid")
  }
  const amountMinor = record.amountMinor.toBigInt()
  if (
    amountMinor <= BigInt(0) ||
    amountMinor > MAX_SAFE_MINOR ||
    record.currency !== "SAR"
  ) {
    throw new TypeError("Listing price is invalid")
  }
  return Object.freeze({ amountMinor, currency: "SAR" })
}

function parseTaxonomyRelease(value: unknown): ListingTaxonomyRelease {
  const record = readPersistenceRecord(
    value,
    ["id", "version", "status"],
    [],
    "Listing taxonomy release"
  )
  const status = record.status
  if (
    typeof status !== "string" ||
    !(TAXONOMY_RELEASE_STATUSES as readonly string[]).includes(status)
  ) {
    throw new TypeError("Listing taxonomy release status is invalid")
  }
  return Object.freeze({
    id: parseCanonicalToken(record.id, "Listing taxonomy release id"),
    version: parseCanonicalToken(
      record.version,
      "Listing taxonomy release version"
    ),
    status: status as TaxonomyReleaseStatus,
  })
}

function assertTimestampInvariants(record: ListingRecord): void {
  const created = record.createdAt.getTime()
  const updated = record.updatedAt.getTime()
  if (created > updated) throw new TypeError("Listing timestamps are invalid")

  const published = record.publishedAt?.getTime()
  if (record.lifecycleState === "DRAFT" && published !== undefined) {
    throw new TypeError("Draft listing publication time is invalid")
  }
  if (
    (record.lifecycleState === "PUBLISHED" ||
      record.lifecycleState === "PAUSED" ||
      record.lifecycleState === "CLOSED") &&
    published === undefined
  ) {
    throw new TypeError("Listing publication time is required")
  }
  if (published !== undefined && (published < created || published > updated)) {
    throw new TypeError("Listing publication time is invalid")
  }

  const deleted = record.deletedAt?.getTime()
  if (
    (record.deletionState === "active" && deleted !== undefined) ||
    (record.deletionState === "deleted" && deleted === undefined)
  ) {
    throw new TypeError("Listing deletion state is invalid")
  }
  if (deleted !== undefined && (deleted < created || deleted > updated)) {
    throw new TypeError("Listing deletion time is invalid")
  }
  if (deleted !== undefined && published !== undefined && deleted < published) {
    throw new TypeError("Listing deletion time precedes publication")
  }
}

export function mapListingDocumentToRecord(value: unknown): ListingRecord {
  const document = readPersistenceRecord(
    value,
    [
      "_id",
      "schemaVersion",
      "ownerUserId",
      "title",
      "description",
      "price",
      "categoryKey",
      "taxonomyRelease",
      "condition",
      "lifecycleState",
      "moderationState",
      "deletionState",
      "deletedAt",
      "publishedAt",
      "createdAt",
      "updatedAt",
      "version",
    ],
    [],
    "Listing document"
  )

  parseSchemaVersion(document.schemaVersion, "Listing schemaVersion")
  if (!isListingLifecycleState(document.lifecycleState)) {
    throw new TypeError("Listing lifecycle state is invalid")
  }
  if (!isListingModerationState(document.moderationState)) {
    throw new TypeError("Listing moderation state is invalid")
  }
  if (!isListingCondition(document.condition)) {
    throw new TypeError("Listing condition is invalid")
  }
  if (
    document.deletionState !== "active" &&
    document.deletionState !== "deleted"
  ) {
    throw new TypeError("Listing deletion state is invalid")
  }

  const record: ListingRecord = Object.freeze({
    listingId: parseLowercaseUuid(document._id, "Listing id"),
    schemaVersion: LISTING_DOCUMENT_SCHEMA_VERSION,
    ownerUserId: parseLowercaseUuid(document.ownerUserId, "Listing owner id"),
    title: parseLocalizedText(
      document.title,
      "Listing title",
      "single-line",
      8,
      80
    ),
    description: parseLocalizedText(
      document.description,
      "Listing description",
      "multiline",
      40,
      5_000
    ),
    price: parsePrice(document.price),
    categoryKey: parseCanonicalToken(
      document.categoryKey,
      "Listing category key"
    ),
    taxonomyRelease: parseTaxonomyRelease(document.taxonomyRelease),
    condition: document.condition,
    lifecycleState: document.lifecycleState,
    moderationState: document.moderationState,
    deletionState: document.deletionState,
    deletedAt: parseNullableDate(document.deletedAt, "Listing deletedAt"),
    publishedAt: parseNullableDate(document.publishedAt, "Listing publishedAt"),
    createdAt: parseDate(document.createdAt, "Listing createdAt"),
    updatedAt: parseDate(document.updatedAt, "Listing updatedAt"),
    version: parsePositiveInteger(document.version, "Listing version"),
  })

  assertTimestampInvariants(record)
  return record
}
