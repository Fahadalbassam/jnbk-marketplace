import "server-only"

import {
  Long,
  type ClientSession,
  type Db,
  type Filter,
  type Sort,
} from "mongodb"

import {
  LISTING_DOCUMENT_SCHEMA_VERSION,
  isListingCondition,
  isListingPubliclyEligible,
  type ListingCondition,
  type ListingLocalizedText,
  type ListingTaxonomyRelease,
} from "@/lib/domain/shop/listing"
import { normalizePlainText } from "@/lib/domain/services/gigs/normalization"
import type { ListingDocument } from "@/lib/db/repositories/listing-document"
import {
  parseCanonicalToken,
  parseDate,
  parseLowercaseUuid,
  parseNullableDate,
  parsePositiveInteger,
  parseSchemaVersion,
  readPersistenceRecord,
} from "@/lib/db/repositories/service-persistence"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import type { InternalUserId } from "@/lib/db/object-id"
import type { ProfileDocument } from "@/lib/db/repositories/profile-document"
import type { UserDocument } from "@/lib/db/repositories/user-document"
import { rethrowMongoTransactionControlError } from "@/lib/db/repositories/insert-error"

export const PUBLIC_LISTING_INDEX_NAME = "ix_listings_public_published" as const
export const PUBLIC_LISTING_DEFAULT_LIMIT = 20 as const
export const PUBLIC_LISTING_MAX_LIMIT = 50 as const

export type PublicReadRepositoryContext = Readonly<{
  requestId: string
  correlationId: string
  session?: ClientSession
}>

export type PublicListingSeek = Readonly<{
  publishedAt: Date
  listingId: string
}>

export type PublicListingQuery = Readonly<{
  mode: "newest"
  cursor?: PublicListingSeek
  limit?: number
}>

export type PublicListingCandidate = Readonly<{
  listingId: string
  title: ListingLocalizedText
  amountMinor: bigint
  currency: "SAR"
  categoryKey: string
  taxonomyRelease: ListingTaxonomyRelease
  condition: ListingCondition
  publishedAt: Date
  seller: Readonly<{ displayName: string }>
}>

export type PublicListingCandidatePage = Readonly<{
  items: readonly PublicListingCandidate[]
  /** Last structurally scanned row when another scan window exists. */
  nextSeek: PublicListingSeek | null
  /** Conservative structural-scan continuation, not a public-card count. */
  hasMore: boolean
}>

export type PublicListingDetailCandidate = Readonly<{
  listingId: string
  title: ListingLocalizedText
  description: ListingLocalizedText
  amountMinor: bigint
  currency: "SAR"
  categoryKey: string
  taxonomyRelease: ListingTaxonomyRelease
  condition: ListingCondition
  publishedAt: Date
  updatedAt: Date
  version: number
  seller: Readonly<{ displayName: string }>
}>

export type PublicListingQueryPlan = Readonly<{
  filter: Filter<ListingDocument>
  sort: Sort
  expectedIndexName: typeof PUBLIC_LISTING_INDEX_NAME
  limit: number
  fetchLimit: number
}>

type PublicListingScanRow = Readonly<{
  listingId: string
  ownerUserId: string
  title: ListingLocalizedText
  amountMinor: bigint
  currency: "SAR"
  categoryKey: string
  taxonomyRelease: ListingTaxonomyRelease
  condition: ListingCondition
  publishedAt: Date
}>

type PublicListingDetailRow = Omit<PublicListingDetailCandidate, "seller"> &
  Readonly<{ ownerUserId: string }>

const PUBLIC_LISTING_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  ownerUserId: 1,
  title: 1,
  price: 1,
  categoryKey: 1,
  taxonomyRelease: 1,
  condition: 1,
  lifecycleState: 1,
  moderationState: 1,
  deletionState: 1,
  deletedAt: 1,
  publishedAt: 1,
} as const

export const PUBLIC_LISTING_DETAIL_PROJECTION = {
  ...PUBLIC_LISTING_PROJECTION,
  description: 1,
  updatedAt: 1,
  version: 1,
} as const

const PUBLIC_LISTING_BASE_FILTER: Filter<ListingDocument> = {
  schemaVersion: LISTING_DOCUMENT_SCHEMA_VERSION,
  lifecycleState: "PUBLISHED",
  moderationState: "APPROVED",
  deletionState: "active",
  deletedAt: null,
  publishedAt: { $type: "date" },
  "taxonomyRelease.status": "published",
}

const PUBLIC_LISTING_SORT: Sort = { publishedAt: -1, _id: 1 }
const MAX_SAFE_MINOR = BigInt(Number.MAX_SAFE_INTEGER)

function boundedLimit(value: number | undefined): number {
  if (value === undefined) return PUBLIC_LISTING_DEFAULT_LIMIT
  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > PUBLIC_LISTING_MAX_LIMIT
  ) {
    throw new TypeError("Public Listing query limit is invalid")
  }
  return value
}

function assertQueryShape(input: PublicListingQuery): void {
  const record = readPersistenceRecord(
    input,
    ["mode"],
    ["cursor", "limit"],
    "Public Listing query"
  )
  if (record.mode !== "newest") {
    throw new TypeError("Public Listing query mode is invalid")
  }
}

function parseSeek(
  value: PublicListingSeek | undefined
): PublicListingSeek | null {
  if (!value) return null
  const record = readPersistenceRecord(
    value,
    ["publishedAt", "listingId"],
    [],
    "Public Listing cursor"
  )
  return Object.freeze({
    publishedAt: parseDate(
      record.publishedAt,
      "Public Listing cursor publishedAt"
    ),
    listingId: parseLowercaseUuid(
      record.listingId,
      "Public Listing cursor listingId"
    ),
  })
}

export function buildPublicListingQueryPlan(
  input: PublicListingQuery
): PublicListingQueryPlan {
  assertQueryShape(input)
  const limit = boundedLimit(input.limit)
  const cursor = parseSeek(input.cursor)
  const seekFilter = cursor
    ? {
        $or: [
          { publishedAt: { $lt: cursor.publishedAt } },
          {
            publishedAt: cursor.publishedAt,
            _id: { $gt: cursor.listingId },
          },
        ],
      }
    : {}

  return Object.freeze({
    filter: { ...PUBLIC_LISTING_BASE_FILTER, ...seekFilter },
    sort: PUBLIC_LISTING_SORT,
    expectedIndexName: PUBLIC_LISTING_INDEX_NAME,
    limit,
    fetchLimit: limit + 1,
  })
}

function parseLocalizedTitle(value: unknown): ListingLocalizedText {
  const record = readPersistenceRecord(
    value,
    ["en", "ar"],
    [],
    "Public Listing title"
  )
  const parseMember = (locale: "en" | "ar") => {
    const source = record[locale]
    if (typeof source !== "string") {
      throw new TypeError("Public Listing title is invalid")
    }
    const normalized = normalizePlainText(source, "single-line")
    const length = Array.from(normalized).length
    if (normalized !== source || length < 8 || length > 80) {
      throw new TypeError("Public Listing title is invalid")
    }
    return normalized
  }
  return Object.freeze({ en: parseMember("en"), ar: parseMember("ar") })
}

function parseLocalizedDescription(value: unknown): ListingLocalizedText {
  const record = readPersistenceRecord(
    value,
    ["en", "ar"],
    [],
    "Public Listing description"
  )
  const parseMember = (locale: "en" | "ar") => {
    const source = record[locale]
    if (typeof source !== "string") {
      throw new TypeError("Public Listing description is invalid")
    }
    const normalized = normalizePlainText(source, "multiline")
    const length = Array.from(normalized).length
    if (normalized !== source || length < 40 || length > 5_000) {
      throw new TypeError("Public Listing description is invalid")
    }
    return normalized
  }
  return Object.freeze({ en: parseMember("en"), ar: parseMember("ar") })
}

function parseTaxonomyRelease(value: unknown): ListingTaxonomyRelease {
  const record = readPersistenceRecord(
    value,
    ["id", "version", "status"],
    [],
    "Public Listing taxonomy release"
  )
  if (record.status !== "published") {
    throw new TypeError("Public Listing taxonomy release is invalid")
  }
  return Object.freeze({
    id: parseCanonicalToken(record.id, "Public Listing taxonomy release id"),
    version: parseCanonicalToken(
      record.version,
      "Public Listing taxonomy release version"
    ),
    status: "published",
  })
}

export function mapPublicListingScanDocument(
  value: unknown
): PublicListingScanRow {
  const document = readPersistenceRecord(
    value,
    [
      "_id",
      "schemaVersion",
      "ownerUserId",
      "title",
      "price",
      "categoryKey",
      "taxonomyRelease",
      "condition",
      "lifecycleState",
      "moderationState",
      "deletionState",
      "deletedAt",
      "publishedAt",
    ],
    [],
    "Public Listing document"
  )
  parseSchemaVersion(document.schemaVersion, "Public Listing schemaVersion")
  if (!isListingCondition(document.condition)) {
    throw new TypeError("Public Listing condition is invalid")
  }
  const publishedAt = parseDate(
    document.publishedAt,
    "Public Listing publishedAt"
  )
  const taxonomyRelease = parseTaxonomyRelease(document.taxonomyRelease)
  if (
    !isListingPubliclyEligible({
      schemaVersion: document.schemaVersion as number,
      lifecycleState: String(document.lifecycleState),
      moderationState: String(document.moderationState),
      deletionState: String(document.deletionState),
      deletedAt: parseNullableDate(
        document.deletedAt,
        "Public Listing deletedAt"
      ),
      publishedAt,
      taxonomyRelease,
    })
  ) {
    throw new TypeError("Public Listing is not eligible")
  }

  const price = readPersistenceRecord(
    document.price,
    ["amountMinor", "currency"],
    [],
    "Public Listing price"
  )
  const amountValue = price.amountMinor
  if (!Long.isLong(amountValue)) {
    throw new TypeError("Public Listing amount is invalid")
  }
  const amountMinor = amountValue.toBigInt()
  if (
    amountMinor <= BigInt(0) ||
    amountMinor > MAX_SAFE_MINOR ||
    price.currency !== "SAR"
  ) {
    throw new TypeError("Public Listing price is invalid")
  }

  return Object.freeze({
    listingId: parseLowercaseUuid(document._id, "Public Listing id"),
    ownerUserId: parseLowercaseUuid(
      document.ownerUserId,
      "Public Listing owner id"
    ),
    title: parseLocalizedTitle(document.title),
    amountMinor,
    currency: "SAR",
    categoryKey: parseCanonicalToken(
      document.categoryKey,
      "Public Listing category key"
    ),
    taxonomyRelease,
    condition: document.condition,
    publishedAt,
  })
}

export function mapPublicListingDetailDocument(
  value: unknown
): PublicListingDetailRow {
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
      "updatedAt",
      "version",
    ],
    [],
    "Public Listing detail document"
  )
  const scan = mapPublicListingScanDocument({
    _id: document._id,
    schemaVersion: document.schemaVersion,
    ownerUserId: document.ownerUserId,
    title: document.title,
    price: document.price,
    categoryKey: document.categoryKey,
    taxonomyRelease: document.taxonomyRelease,
    condition: document.condition,
    lifecycleState: document.lifecycleState,
    moderationState: document.moderationState,
    deletionState: document.deletionState,
    deletedAt: document.deletedAt,
    publishedAt: document.publishedAt,
  })
  return Object.freeze({
    ...scan,
    description: parseLocalizedDescription(document.description),
    updatedAt: parseDate(document.updatedAt, "Public Listing updatedAt"),
    version: parsePositiveInteger(document.version, "Public Listing version"),
  })
}

function parseEligibleUser(value: unknown): string {
  const record = readPersistenceRecord(value, ["_id"], [], "Eligible user")
  return parseLowercaseUuid(record._id, "Eligible user id")
}

function parseActiveProfile(
  value: unknown
): Readonly<{ userId: string; displayName: string }> {
  const record = readPersistenceRecord(
    value,
    ["userId", "displayName"],
    [],
    "Active public profile"
  )
  if (typeof record.displayName !== "string") {
    throw new TypeError("Active public profile display name is invalid")
  }
  const displayName = normalizePlainText(record.displayName, "single-line")
  const length = Array.from(displayName).length
  if (displayName !== record.displayName || length < 1 || length > 80) {
    throw new TypeError("Active public profile display name is invalid")
  }
  return Object.freeze({
    userId: parseLowercaseUuid(record.userId, "Active public profile user id"),
    displayName,
  })
}

export interface PublicListingReadPort {
  listPublicCandidates(
    context: PublicReadRepositoryContext,
    query: PublicListingQuery
  ): Promise<RepositoryResult<PublicListingCandidatePage>>
}

export interface PublicListingDetailReadPort {
  findPublicDetailByListingId(
    context: PublicReadRepositoryContext,
    listingId: string
  ): Promise<RepositoryResult<PublicListingDetailCandidate | null>>
}

export class PublicListingRepository
  implements PublicListingReadPort, PublicListingDetailReadPort
{
  constructor(
    private readonly deps: Readonly<{
      db: Db
      listingCollectionName?: string
      userCollectionName?: string
      profileCollectionName?: string
    }>
  ) {}

  async listPublicCandidates(
    context: PublicReadRepositoryContext,
    query: PublicListingQuery
  ): Promise<RepositoryResult<PublicListingCandidatePage>> {
    let plan: PublicListingQueryPlan
    try {
      plan = buildPublicListingQueryPlan(query)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Public Listing query is invalid"
      )
    }

    try {
      const documents = await this.deps.db
        .collection<ListingDocument>(
          this.deps.listingCollectionName ?? "listings"
        )
        .find(plan.filter, {
          projection: PUBLIC_LISTING_PROJECTION,
          session: context.session,
          promoteLongs: false,
        })
        .sort(plan.sort)
        .limit(plan.fetchLimit)
        .toArray()

      const hasMore = documents.length > plan.limit
      const scanned = documents
        .slice(0, plan.limit)
        .map(mapPublicListingScanDocument)
      if (scanned.length === 0) {
        return repositorySuccess(
          Object.freeze({
            items: Object.freeze([]),
            nextSeek: null,
            hasMore: false,
          })
        )
      }

      const ownerIds = [...new Set(scanned.map((item) => item.ownerUserId))]
      const userDocuments = await this.deps.db
        .collection<UserDocument>(this.deps.userCollectionName ?? "users")
        .find(
          {
            _id: { $in: ownerIds as InternalUserId[] },
            accountState: "enabled",
            deletedAt: { $exists: false },
          },
          { projection: { _id: 1 }, session: context.session }
        )
        .toArray()
      const eligibleOwners = new Set(userDocuments.map(parseEligibleUser))

      const profileDocuments = eligibleOwners.size
        ? await this.deps.db
            .collection<ProfileDocument>(
              this.deps.profileCollectionName ?? "profiles"
            )
            .find(
              {
                userId: {
                  $in: [...eligibleOwners] as InternalUserId[],
                },
                state: "active",
              },
              {
                projection: { _id: 0, userId: 1, displayName: 1 },
                session: context.session,
              }
            )
            .toArray()
        : []

      const profilesByOwner = new Map<
        string,
        Readonly<{ displayName: string }> | null
      >()
      for (const profileDocument of profileDocuments) {
        const profile = parseActiveProfile(profileDocument)
        profilesByOwner.set(
          profile.userId,
          profilesByOwner.has(profile.userId)
            ? null
            : Object.freeze({ displayName: profile.displayName })
        )
      }

      const items = scanned.flatMap((row): PublicListingCandidate[] => {
        if (!eligibleOwners.has(row.ownerUserId)) return []
        const seller = profilesByOwner.get(row.ownerUserId)
        if (!seller) return []
        return [
          Object.freeze({
            listingId: row.listingId,
            title: row.title,
            amountMinor: row.amountMinor,
            currency: row.currency,
            categoryKey: row.categoryKey,
            taxonomyRelease: row.taxonomyRelease,
            condition: row.condition,
            publishedAt: row.publishedAt,
            seller,
          }),
        ]
      })

      const lastScanned = scanned.at(-1)!
      return repositorySuccess(
        Object.freeze({
          items: Object.freeze(items),
          nextSeek: hasMore
            ? Object.freeze({
                publishedAt: lastScanned.publishedAt,
                listingId: lastScanned.listingId,
              })
            : null,
          hasMore,
        })
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Public Listing read is unavailable"
      )
    }
  }

  async findPublicDetailByListingId(
    context: PublicReadRepositoryContext,
    listingId: string
  ): Promise<RepositoryResult<PublicListingDetailCandidate | null>> {
    let parsedListingId: string
    try {
      parsedListingId = parseLowercaseUuid(listingId, "Public Listing id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Public Listing id is invalid"
      )
    }

    try {
      const document = await this.deps.db
        .collection<ListingDocument>(
          this.deps.listingCollectionName ?? "listings"
        )
        .findOne(
          { ...PUBLIC_LISTING_BASE_FILTER, _id: parsedListingId },
          {
            projection: PUBLIC_LISTING_DETAIL_PROJECTION,
            session: context.session,
            promoteLongs: false,
          }
        )
      if (!document) return repositorySuccess(null)
      const row = mapPublicListingDetailDocument(document)

      const user = await this.deps.db
        .collection<UserDocument>(this.deps.userCollectionName ?? "users")
        .findOne(
          {
            _id: row.ownerUserId as InternalUserId,
            accountState: "enabled",
            deletedAt: { $exists: false },
          },
          { projection: { _id: 1 }, session: context.session }
        )
      if (!user) return repositorySuccess(null)
      parseEligibleUser(user)

      const profiles = await this.deps.db
        .collection<ProfileDocument>(
          this.deps.profileCollectionName ?? "profiles"
        )
        .find(
          { userId: row.ownerUserId as InternalUserId, state: "active" },
          {
            projection: { _id: 0, userId: 1, displayName: 1 },
            session: context.session,
          }
        )
        .limit(2)
        .toArray()
      if (profiles.length !== 1) return repositorySuccess(null)
      const profile = parseActiveProfile(profiles[0])
      if (profile.userId !== row.ownerUserId) return repositorySuccess(null)

      return repositorySuccess(
        Object.freeze({
          listingId: row.listingId,
          title: row.title,
          description: row.description,
          amountMinor: row.amountMinor,
          currency: row.currency,
          categoryKey: row.categoryKey,
          taxonomyRelease: row.taxonomyRelease,
          condition: row.condition,
          publishedAt: row.publishedAt,
          updatedAt: row.updatedAt,
          version: row.version,
          seller: Object.freeze({ displayName: profile.displayName }),
        })
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Public Listing detail read is unavailable"
      )
    }
  }
}
