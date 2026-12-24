import "server-only"

import {
  type Db,
  type Filter,
  Long,
  type Sort,
  type UpdateFilter,
} from "mongodb"

import type {
  ServiceGigDraftState,
  ServiceGigReadinessState,
  ServiceGigVisibilityState,
} from "@/lib/domain/services/gigs/lifecycle"
import type { ServiceGigDraftContent } from "@/lib/domain/services/gigs/types"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  mapServiceGigHeadDocumentToRecord,
  mapServiceGigHeadToDocument,
  parseServiceGigStoredReadiness,
  SERVICE_GIG_HEAD_PROJECTION,
  type ServiceGigHeadDocument,
  type ServiceGigHeadRecord,
  type ServiceGigStoredReadiness,
} from "@/lib/db/repositories/service-gig-document"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertServiceControlCaseAuthority,
  assertServicePublicationReviewAuthority,
  type ServiceControlCaseAuthority,
  type ServicePublicationReviewAuthority,
} from "@/lib/db/repositories/service-gig-governance.repository"
import {
  fromBsonInt64,
  parseCanonicalInt64String,
  parseCanonicalToken,
  parseDate,
  parseInternalOwnerId,
  parseLowercaseUuid,
  parsePositiveInteger,
  parseSchemaVersion,
  parseServiceGigReleaseRefs,
  readPersistenceRecord,
  toBsonInt64,
  type ServiceGigReleaseRefs,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"
import {
  mapServicePublicationToDocument,
  mapServicePublicationV2ToDocument,
  type PersistedServicePublicationDocument,
  type PersistedServicePublicationRecord,
  type ServicePublicationRecord,
  type ServicePublicationRecordV2,
} from "@/lib/db/repositories/service-publication-document"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export type ServiceGigOwnerScope = Readonly<{
  ownerUserId: InternalUserId
  providerProfileId: string
}>

export type CreateServiceGigHeadInput = Omit<
  ServiceGigHeadRecord,
  "createdAt" | "updatedAt" | "version"
>

export type ServiceGigOwnerListInput = Readonly<{
  scope: ServiceGigOwnerScope
  draftState: ServiceGigDraftState
  cursor?: Readonly<{ updatedAt: Date; serviceId: string }>
  limit?: number
}>

export type ServiceGigPublicCandidate = Readonly<{
  serviceId: string
  ownerUserId: InternalUserId
  providerProfileId: string
  activePublicationId: string
  activeCategoryKey: string
  activeSkillIds: readonly string[]
  activeCurrencyCode: string
  activeStartingPriceMinor: bigint
  activePublishedAt: Date
}>

type PublishedCursor = Readonly<{
  activePublishedAt: Date
  serviceId: string
}>

type PriceCursor = Readonly<{
  activeStartingPriceMinor: bigint
  serviceId: string
}>

export type ServiceGigPublicQuery =
  | Readonly<{
      mode: "newest"
      cursor?: PublishedCursor
      limit?: number
    }>
  | Readonly<{
      mode: "category-newest"
      categoryKey: string
      cursor?: PublishedCursor
      limit?: number
    }>
  | Readonly<{
      mode: "skill-newest"
      skillId: string
      cursor?: PublishedCursor
      limit?: number
    }>
  | Readonly<{
      mode: "provider-newest"
      providerProfileId: string
      cursor?: PublishedCursor
      limit?: number
    }>
  | Readonly<{
      mode: "price"
      currencyCode: string
      direction: "asc" | "desc"
      minimumMinor?: bigint
      maximumMinor?: bigint
      cursor?: PriceCursor
      limit?: number
    }>

export type ServiceGigPublicQueryPlan = Readonly<{
  filter: Filter<ServiceGigHeadDocument>
  sort: Sort
  hint: string
  limit: number
}>

const PUBLIC_HEAD_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  ownerUserId: 1,
  providerProfileId: 1,
  activePublicationId: 1,
  activeCategoryKey: 1,
  activeSkillIds: 1,
  activeCurrencyCode: 1,
  activeStartingPriceMinor: 1,
  activePublishedAt: 1,
} as const

export function mapServiceGigPublicCandidateDocument(
  value: unknown
): ServiceGigPublicCandidate {
  const document = readPersistenceRecord(
    value,
    [
      "_id",
      "schemaVersion",
      "ownerUserId",
      "providerProfileId",
      "activePublicationId",
      "activeCategoryKey",
      "activeSkillIds",
      "activeCurrencyCode",
      "activeStartingPriceMinor",
      "activePublishedAt",
    ],
    [],
    "Service Gig public candidate"
  )
  parseSchemaVersion(
    document.schemaVersion,
    "Service Gig public candidate schemaVersion"
  )
  if (!Array.isArray(document.activeSkillIds)) {
    throw new TypeError("Service Gig public candidate skills are invalid")
  }
  const activeSkillIds = Object.freeze(
    document.activeSkillIds.map((skillId, index) =>
      parseCanonicalToken(
        skillId,
        `Service Gig public candidate skill[${index}]`
      )
    )
  )
  if (
    activeSkillIds.length < 1 ||
    new Set(activeSkillIds).size !== activeSkillIds.length
  ) {
    throw new TypeError("Service Gig public candidate skills are invalid")
  }
  if (
    typeof document.activeCurrencyCode !== "string" ||
    !/^[A-Z]{3}$/u.test(document.activeCurrencyCode)
  ) {
    throw new TypeError("Service Gig public candidate currency is invalid")
  }
  return Object.freeze({
    serviceId: parseLowercaseUuid(
      document._id,
      "Service Gig public candidate serviceId"
    ),
    ownerUserId: parseInternalOwnerId(
      document.ownerUserId,
      "Service Gig public candidate ownerUserId"
    ),
    providerProfileId: parseLowercaseUuid(
      document.providerProfileId,
      "Service Gig public candidate providerProfileId"
    ),
    activePublicationId: parseLowercaseUuid(
      document.activePublicationId,
      "Service Gig public candidate activePublicationId"
    ),
    activeCategoryKey: parseCanonicalToken(
      document.activeCategoryKey,
      "Service Gig public candidate activeCategoryKey"
    ),
    activeSkillIds,
    activeCurrencyCode: document.activeCurrencyCode,
    activeStartingPriceMinor: fromBsonInt64(document.activeStartingPriceMinor),
    activePublishedAt: parseDate(
      document.activePublishedAt,
      "Service Gig public candidate activePublishedAt"
    ),
  })
}

const PUBLIC_BASE_FILTER: Filter<ServiceGigHeadDocument> = {
  visibilityState: "ACTIVE",
  adminSuppressionState: "NONE",
  activePublicationId: { $type: "string" },
  deletionState: "active",
  deletedAt: null,
}

const PUBLISHED_SORT: Sort = { activePublishedAt: -1, _id: 1 }

function boundedLimit(value: number | undefined, maximum: number): number {
  if (value === undefined) return Math.min(20, maximum)
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new TypeError("Service Gig query limit is invalid")
  }
  return value
}

function publishedCursorFilter(cursor: PublishedCursor | undefined) {
  if (!cursor) return {}
  const record = readPersistenceRecord(
    cursor,
    ["activePublishedAt", "serviceId"],
    [],
    "Service Gig cursor"
  )
  const serviceId = parseLowercaseUuid(record.serviceId, "Service Gig cursor")
  const activePublishedAt = parseDate(
    record.activePublishedAt,
    "Service Gig cursor"
  )
  return {
    $or: [
      { activePublishedAt: { $lt: activePublishedAt } },
      { activePublishedAt, _id: { $gt: serviceId } },
    ],
  }
}

function assertPublicQueryShape(input: ServiceGigPublicQuery): void {
  const root = readPersistenceRecord(
    input,
    ["mode"],
    [
      "categoryKey",
      "skillId",
      "providerProfileId",
      "currencyCode",
      "direction",
      "minimumMinor",
      "maximumMinor",
      "cursor",
      "limit",
    ],
    "Service Gig public query"
  )
  const mode = root.mode
  const optionalByMode: Readonly<Record<string, readonly string[]>> = {
    newest: ["cursor", "limit"],
    "category-newest": ["categoryKey", "cursor", "limit"],
    "skill-newest": ["skillId", "cursor", "limit"],
    "provider-newest": ["providerProfileId", "cursor", "limit"],
    price: [
      "currencyCode",
      "direction",
      "minimumMinor",
      "maximumMinor",
      "cursor",
      "limit",
    ],
  }
  if (typeof mode !== "string" || !(mode in optionalByMode)) {
    throw new TypeError("Service Gig public query mode is invalid")
  }
  const allowed = new Set(["mode", ...optionalByMode[mode]!])
  if (Object.keys(root).some((key) => !allowed.has(key))) {
    throw new TypeError("Service Gig public query shape is invalid")
  }
  if (
    (mode === "category-newest" && !("categoryKey" in root)) ||
    (mode === "skill-newest" && !("skillId" in root)) ||
    (mode === "provider-newest" && !("providerProfileId" in root)) ||
    (mode === "price" && (!("currencyCode" in root) || !("direction" in root)))
  ) {
    throw new TypeError("Service Gig public query shape is invalid")
  }
}

export function buildServiceGigPublicQueryPlan(
  input: ServiceGigPublicQuery
): ServiceGigPublicQueryPlan {
  assertPublicQueryShape(input)
  const limit = boundedLimit(input.limit, 50)
  if (input.mode === "newest") {
    return Object.freeze({
      filter: { ...PUBLIC_BASE_FILTER, ...publishedCursorFilter(input.cursor) },
      sort: PUBLISHED_SORT,
      hint: "ix_services_public_published",
      limit,
    })
  }
  if (input.mode === "category-newest") {
    return Object.freeze({
      filter: {
        ...PUBLIC_BASE_FILTER,
        activeCategoryKey: parseCanonicalToken(
          input.categoryKey,
          "Service Gig category filter"
        ),
        ...publishedCursorFilter(input.cursor),
      },
      sort: PUBLISHED_SORT,
      hint: "ix_services_public_category_published",
      limit,
    })
  }
  if (input.mode === "skill-newest") {
    return Object.freeze({
      filter: {
        ...PUBLIC_BASE_FILTER,
        activeSkillIds: parseCanonicalToken(
          input.skillId,
          "Service Gig skill filter"
        ),
        ...publishedCursorFilter(input.cursor),
      },
      sort: PUBLISHED_SORT,
      hint: "ix_services_public_skill_published",
      limit,
    })
  }
  if (input.mode === "provider-newest") {
    return Object.freeze({
      filter: {
        ...PUBLIC_BASE_FILTER,
        providerProfileId: parseLowercaseUuid(
          input.providerProfileId,
          "Service Gig provider filter"
        ),
        ...publishedCursorFilter(input.cursor),
      },
      sort: PUBLISHED_SORT,
      hint: "ix_services_public_provider_published",
      limit,
    })
  }
  if (input.mode === "price") {
    if (
      !/^[A-Z]{3}$/u.test(input.currencyCode) ||
      (input.direction !== "asc" && input.direction !== "desc")
    ) {
      throw new TypeError("Service Gig currency filter is invalid")
    }
    const range: {
      $gte: Long
      $lte: Long
    } = {
      $gte: Long.MIN_VALUE,
      $lte: Long.MAX_VALUE,
    }
    if (input.minimumMinor !== undefined) {
      range.$gte = toBsonInt64(input.minimumMinor)
    }
    if (input.maximumMinor !== undefined) {
      range.$lte = toBsonInt64(input.maximumMinor)
    }
    if (
      input.minimumMinor !== undefined &&
      input.maximumMinor !== undefined &&
      input.minimumMinor > input.maximumMinor
    ) {
      throw new TypeError("Service Gig price range is invalid")
    }
    const direction: 1 | -1 = input.direction === "asc" ? 1 : -1
    const cursor = input.cursor
    if (cursor) {
      readPersistenceRecord(
        cursor,
        ["activeStartingPriceMinor", "serviceId"],
        [],
        "Service Gig price cursor"
      )
    }
    const cursorFilter = cursor
      ? {
          $or: [
            {
              activeStartingPriceMinor:
                direction === 1
                  ? { $gt: toBsonInt64(cursor.activeStartingPriceMinor) }
                  : { $lt: toBsonInt64(cursor.activeStartingPriceMinor) },
            },
            {
              activeStartingPriceMinor: toBsonInt64(
                cursor.activeStartingPriceMinor
              ),
              _id:
                direction === 1
                  ? {
                      $gt: parseLowercaseUuid(
                        cursor.serviceId,
                        "Service Gig price cursor"
                      ),
                    }
                  : {
                      $lt: parseLowercaseUuid(
                        cursor.serviceId,
                        "Service Gig price cursor"
                      ),
                    },
            },
          ],
        }
      : {}
    return Object.freeze({
      filter: {
        ...PUBLIC_BASE_FILTER,
        activeCurrencyCode: input.currencyCode,
        activeStartingPriceMinor: range,
        ...cursorFilter,
      },
      sort: {
        activeStartingPriceMinor: direction,
        _id: direction,
      } satisfies Sort,
      hint: "ix_services_public_currency_price",
      limit,
    })
  }
  throw new TypeError("Service Gig public query mode is invalid")
}

export type ServiceGigRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
  now?: () => Date
}>

export class ServiceGigRepository {
  private readonly collectionName: string
  private readonly now: () => Date

  constructor(private readonly deps: ServiceGigRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "services"
    this.now = deps.now ?? (() => new Date())
  }

  private collection() {
    return this.deps.db.collection<ServiceGigHeadDocument>(this.collectionName)
  }

  private async updateHead(
    context: TransactionalRepositoryContext,
    filter: Filter<ServiceGigHeadDocument>,
    update: UpdateFilter<ServiceGigHeadDocument>
  ): Promise<RepositoryResult<ServiceGigHeadRecord | null>> {
    try {
      const document = await this.collection().findOneAndUpdate(
        filter,
        update,
        {
          projection: SERVICE_GIG_HEAD_PROJECTION,
          returnDocument: "after",
          session: context.session,
          promoteLongs: false,
        }
      )
      return repositorySuccess(
        document ? mapServiceGigHeadDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service Gig mutation conflict"
        )
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Service Gig mutation is invalid"
        )
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Service Gig mutation unavailable"
      )
    }
  }

  private validateScope(scope: ServiceGigOwnerScope): void {
    parseInternalOwnerId(scope.ownerUserId, "Service Gig owner scope")
    parseLowercaseUuid(
      scope.providerProfileId,
      "Service Gig provider profile scope"
    )
  }

  private async classifyOwnedMutationMiss(
    context: RepositoryContext,
    scope: ServiceGigOwnerScope,
    serviceId: string,
    expectedVersion: number
  ): Promise<RepositoryResult<never>> {
    try {
      const existing = await this.collection().findOne(
        {
          _id: serviceId,
          ownerUserId: scope.ownerUserId,
          providerProfileId: scope.providerProfileId,
          deletionState: "active",
          deletedAt: null,
        },
        { projection: { _id: 1, version: 1 }, session: context.session }
      )
      if (!existing) {
        return repositoryFailure("NOT_FOUND", "Service Gig was not found")
      }
      return existing.version !== expectedVersion
        ? repositoryFailure("VERSION_CONFLICT", "Service Gig version conflict")
        : repositoryFailure("STATE_CONFLICT", "Service Gig state conflict")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service Gig mutation classification unavailable"
      )
    }
  }

  async insertDraft(
    context: TransactionalRepositoryContext,
    input: CreateServiceGigHeadInput
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    const now = this.now()
    let document: ServiceGigHeadDocument
    try {
      document = mapServiceGigHeadToDocument({
        ...input,
        createdAt: now,
        updatedAt: now,
        version: 1,
      })
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Service Gig is invalid")
    }
    if (
      document.draftState !== "DRAFT" ||
      document.readinessState !== "INCOMPLETE" ||
      document.moderationState !== "NOT_SUBMITTED" ||
      document.visibilityState !== "UNPUBLISHED" ||
      document.adminSuppressionState !== "NONE" ||
      document.activePublicationId !== null ||
      document.pendingPublicationId !== null ||
      document.lastPublicationRevision !== 0 ||
      document.deletionState !== "active" ||
      document.deletedAt !== null
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig initial state is invalid"
      )
    }
    try {
      const result = await this.collection().insertOne(document, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Service Gig creation outcome is uncertain"
        )
      }
      return repositorySuccess(mapServiceGigHeadDocumentToRecord(document))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Service Gig already exists")
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure("VALIDATION_FAILED", "Service Gig is invalid")
      }
      return repositoryFailure("UNAVAILABLE", "Service Gig create unavailable")
    }
  }

  async findOwnedHead(
    context: RepositoryContext,
    scope: ServiceGigOwnerScope,
    serviceId: string
  ): Promise<RepositoryResult<ServiceGigHeadRecord | null>> {
    this.validateScope(scope)
    parseLowercaseUuid(serviceId, "Service Gig serviceId")
    try {
      const document = await this.collection().findOne(
        {
          _id: serviceId,
          ownerUserId: scope.ownerUserId,
          providerProfileId: scope.providerProfileId,
          deletionState: "active",
          deletedAt: null,
        },
        {
          projection: SERVICE_GIG_HEAD_PROJECTION,
          session: context.session,
          promoteLongs: false,
        }
      )
      return repositorySuccess(
        document ? mapServiceGigHeadDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Service Gig read unavailable")
    }
  }

  /** Evidence lookup deliberately includes archived/deleted heads. */
  async findPublicationHeadEvidence(
    context: TransactionalRepositoryContext,
    scope: ServiceGigOwnerScope,
    serviceId: string
  ): Promise<RepositoryResult<ServiceGigHeadRecord | null>> {
    assertTransactionalRepositoryContext(context)
    try {
      this.validateScope(scope)
      const row = await this.collection().findOne(
        {
          _id: parseLowercaseUuid(serviceId, "Publication head identity"),
          ownerUserId: scope.ownerUserId,
          providerProfileId: scope.providerProfileId,
        },
        {
          projection: SERVICE_GIG_HEAD_PROJECTION,
          session: context.session,
          promoteLongs: false,
        }
      )
      if (row === null) return repositorySuccess(null)
      const head = mapServiceGigHeadDocumentToRecord(row)
      return head.serviceId === serviceId &&
        head.ownerUserId === scope.ownerUserId &&
        head.providerProfileId === scope.providerProfileId
        ? repositorySuccess(head)
        : repositoryFailure("UNAVAILABLE", "Publication head identity mismatch")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication head evidence unavailable"
      )
    }
  }

  /** Caller must advance the provider fence before invoking this transaction read. */
  async countActivePublicationHeads(
    context: TransactionalRepositoryContext,
    scope: ServiceGigOwnerScope
  ): Promise<RepositoryResult<number>> {
    assertTransactionalRepositoryContext(context)
    try {
      this.validateScope(scope)
      const count = await this.collection().countDocuments(
        {
          ownerUserId: scope.ownerUserId,
          providerProfileId: scope.providerProfileId,
          deletionState: "active",
          deletedAt: null,
          draftState: { $ne: "ARCHIVED" },
          activePublicationId: { $ne: null },
          visibilityState: { $in: ["ACTIVE", "PAUSED"] },
        },
        { session: context.session }
      )
      if (!Number.isSafeInteger(count) || count < 0) throw new TypeError()
      return repositorySuccess(count)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication capacity unavailable"
      )
    }
  }

  /** Automatic publication has its own CAS; it never impersonates moderation authority. */
  async activateAutomaticPublicationCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      baseline: ServiceGigHeadRecord
      publication: ServicePublicationRecordV2
      activatedAt: Date
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    try {
      const before = mapServiceGigHeadToDocument(input.baseline)
      const publication = mapServicePublicationV2ToDocument(input.publication)
      const replacement = before.activePublicationId !== null
      if (
        !Number.isSafeInteger(before.version + 1) ||
        !["DRAFT", "REJECTED"].includes(before.draftState) ||
        before.readinessState !== "READY" ||
        before.pendingPublicationId !== null ||
        before.pendingModerationCaseId !== null ||
        before.adminSuppressionState !== "NONE" ||
        before.deletionState !== "active" ||
        before.deletedAt !== null ||
        (replacement
          ? !["ACTIVE", "PAUSED"].includes(before.visibilityState)
          : before.visibilityState !== "UNPUBLISHED") ||
        publication.serviceId !== before._id ||
        publication.ownerUserId !== before.ownerUserId ||
        publication.providerProfileId !== before.providerProfileId ||
        publication.sourceDraftVersion !== before.version ||
        publication.revision !== before.lastPublicationRevision + 1 ||
        publication.dispositionState !== "ACTIVE" ||
        publication.dispositionVersion !== 1 ||
        publication.createdAt.getTime() !== input.activatedAt.getTime()
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Automatic publication state is invalid"
        )
      }
      const snapshot = publication.snapshot.snapshot
      const next = mapServiceGigHeadToDocument({
        ...input.baseline,
        draftState: "SUBMITTED",
        moderationState: "NOT_REQUIRED",
        visibilityState: replacement
          ? input.baseline.visibilityState
          : "ACTIVE",
        activePublicationId: publication._id,
        pendingPublicationId: null,
        pendingModerationCaseId: null,
        moderationSubmittedAt: null,
        lastPublicationRevision: publication.revision,
        activeCategoryKey: snapshot.content.categoryKey,
        activeSkillIds: snapshot.content.selectedSkillIds,
        activeCurrencyCode: snapshot.startingPrice.currencyCode,
        activeStartingPriceMinor: BigInt(snapshot.startingPrice.amountMinor),
        activePublishedAt: input.activatedAt,
        updatedAt: input.activatedAt,
        version: before.version + 1,
      })
      const { _id: ignoredId, ...changes } = next
      void ignoredId
      // The entire strict persisted baseline is the CAS, including authored content and retention.
      const result = await this.updateHead(
        context,
        before as Filter<ServiceGigHeadDocument>,
        { $set: changes }
      )
      if (!result.ok) return result
      return result.value
        ? repositorySuccess(result.value)
        : repositoryFailure("STATE_CONFLICT", "Publication head changed")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Automatic publication activation unavailable"
      )
    }
  }

  async findOwnedHeadForUploadParent(
    context: RepositoryContext,
    ownerUserId: InternalUserId,
    serviceId: string
  ): Promise<RepositoryResult<ServiceGigHeadRecord | null>> {
    parseLowercaseUuid(serviceId, "Service Gig serviceId")
    try {
      const document = await this.collection().findOne(
        {
          _id: serviceId,
          ownerUserId,
          deletionState: "active",
          deletedAt: null,
        },
        {
          projection: SERVICE_GIG_HEAD_PROJECTION,
          session: context.session,
          promoteLongs: false,
        }
      )
      return repositorySuccess(
        document ? mapServiceGigHeadDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Service Gig read unavailable")
    }
  }

  async listOwnedHeads(
    context: RepositoryContext,
    input: ServiceGigOwnerListInput
  ): Promise<RepositoryResult<readonly ServiceGigHeadRecord[]>> {
    this.validateScope(input.scope)
    const limit = boundedLimit(input.limit, 50)
    if (
      input.draftState !== "DRAFT" &&
      input.draftState !== "SUBMITTED" &&
      input.draftState !== "REJECTED" &&
      input.draftState !== "ARCHIVED"
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig draft-state filter is invalid"
      )
    }
    if (input.cursor) {
      parseLowercaseUuid(input.cursor.serviceId, "Service Gig owner cursor")
      if (
        !(input.cursor.updatedAt instanceof Date) ||
        !Number.isFinite(input.cursor.updatedAt.getTime())
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Service Gig owner cursor is invalid"
        )
      }
    }
    const filter: Filter<ServiceGigHeadDocument> = {
      ownerUserId: input.scope.ownerUserId,
      providerProfileId: input.scope.providerProfileId,
      deletionState: "active",
      deletedAt: null,
      draftState: input.draftState,
      ...(input.cursor
        ? {
            $or: [
              { updatedAt: { $lt: input.cursor.updatedAt } },
              {
                updatedAt: input.cursor.updatedAt,
                _id: { $gt: input.cursor.serviceId },
              },
            ],
          }
        : {}),
    }
    try {
      const documents = await this.collection()
        .find(filter, {
          projection: SERVICE_GIG_HEAD_PROJECTION,
          session: context.session,
          promoteLongs: false,
        })
        .sort({ updatedAt: -1, _id: 1 })
        .hint("ix_services_owner_draft_updated")
        .limit(limit)
        .toArray()
      return repositorySuccess(
        Object.freeze(documents.map(mapServiceGigHeadDocumentToRecord))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Service Gig list unavailable")
    }
  }

  async replaceOwnedContentCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      scope: ServiceGigOwnerScope
      serviceId: string
      expectedVersion: number
      allowedDraftStates: readonly ("DRAFT" | "REJECTED")[]
      nextReadinessState: "INCOMPLETE" | "STALE"
      content: ServiceGigDraftContent
      retention: ServiceRetentionEnvelope
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    this.validateScope(input.scope)
    parseLowercaseUuid(input.serviceId, "Service Gig serviceId")
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    if (input.allowedDraftStates.length < 1) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig allowed states are required"
      )
    }
    const current = await this.findOwnedHead(
      context,
      input.scope,
      input.serviceId
    )
    if (!current.ok || !current.value) {
      return current.ok
        ? repositoryFailure("NOT_FOUND", "Service Gig was not found")
        : current
    }
    let normalizedDocument: ServiceGigHeadDocument
    try {
      normalizedDocument = mapServiceGigHeadToDocument({
        ...current.value,
        content: input.content,
        retention: input.retention,
      })
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig content is invalid"
      )
    }
    const result = await this.updateHead(
      context,
      {
        _id: input.serviceId,
        ownerUserId: input.scope.ownerUserId,
        providerProfileId: input.scope.providerProfileId,
        draftState: { $in: [...new Set(input.allowedDraftStates)] },
        version: expectedVersion,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          content: normalizedDocument.content,
          draftState: "DRAFT",
          readinessState: input.nextReadinessState,
          moderationState: "NOT_SUBMITTED",
          readiness: null,
          deletionState: normalizedDocument.deletionState,
          deletedAt: normalizedDocument.deletedAt,
          retentionClass: normalizedDocument.retentionClass,
          retentionPolicyVersion: normalizedDocument.retentionPolicyVersion,
          legalHold: normalizedDocument.legalHold,
          purgeAfter: normalizedDocument.purgeAfter,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : this.classifyOwnedMutationMiss(
          context,
          input.scope,
          input.serviceId,
          expectedVersion
        )
  }

  async recordReadinessCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      scope: ServiceGigOwnerScope
      serviceId: string
      expectedVersion: number
      allowedDraftStates: readonly ("DRAFT" | "REJECTED")[]
      readinessState: Extract<ServiceGigReadinessState, "READY" | "INCOMPLETE">
      readiness: ServiceGigStoredReadiness
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    this.validateScope(input.scope)
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    if (input.allowedDraftStates.length < 1) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig allowed states are required"
      )
    }
    let readiness: ServiceGigStoredReadiness
    try {
      const parsed = parseServiceGigStoredReadiness(
        input.readiness,
        "Service Gig readiness"
      )
      if (
        parsed === null ||
        parsed.sourceDraftVersion !== expectedVersion ||
        (input.readinessState === "READY" && parsed.issues.length > 0)
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Service Gig readiness is invalid"
        )
      }
      readiness = parsed
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig readiness is invalid"
      )
    }
    const result = await this.updateHead(
      context,
      {
        _id: parseLowercaseUuid(input.serviceId, "Service Gig serviceId"),
        ownerUserId: input.scope.ownerUserId,
        providerProfileId: input.scope.providerProfileId,
        draftState: { $in: [...new Set(input.allowedDraftStates)] },
        version: expectedVersion,
        pendingPublicationId: null,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          readinessState: input.readinessState,
          readiness,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : this.classifyOwnedMutationMiss(
          context,
          input.scope,
          input.serviceId,
          expectedVersion
        )
  }

  async migrateReleaseRefsCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      scope: ServiceGigOwnerScope
      serviceId: string
      expectedVersion: number
      allowedDraftStates: readonly ("DRAFT" | "REJECTED")[]
      releaseRefs: ServiceGigReleaseRefs
      content: ServiceGigDraftContent
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    this.validateScope(input.scope)
    parseLowercaseUuid(input.serviceId, "Service Gig serviceId")
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    const current = await this.findOwnedHead(
      context,
      input.scope,
      input.serviceId
    )
    if (!current.ok || !current.value) {
      return current.ok
        ? repositoryFailure("NOT_FOUND", "Service Gig was not found")
        : current
    }
    let normalized: ServiceGigHeadDocument
    try {
      normalized = mapServiceGigHeadToDocument({
        ...current.value,
        content: input.content,
        releaseRefs: input.releaseRefs,
      })
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig migration values are invalid"
      )
    }
    const result = await this.updateHead(
      context,
      {
        _id: input.serviceId,
        ownerUserId: input.scope.ownerUserId,
        providerProfileId: input.scope.providerProfileId,
        draftState: { $in: [...new Set(input.allowedDraftStates)] },
        version: expectedVersion,
        pendingPublicationId: null,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          content: normalized.content,
          releaseRefs: normalized.releaseRefs,
          readiness: null,
          readinessState: "STALE",
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : this.classifyOwnedMutationMiss(
          context,
          input.scope,
          input.serviceId,
          expectedVersion
        )
  }

  async setPendingPublicationCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      scope: ServiceGigOwnerScope
      serviceId: string
      expectedVersion: number
      publicationId: string
      moderationCaseId: string
      revision: number
      submittedAt: Date
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    this.validateScope(input.scope)
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    let revision: number
    let submittedAt: Date
    try {
      revision = parsePositiveInteger(
        input.revision,
        "Service Gig publication revision"
      )
      submittedAt = new Date(input.submittedAt.getTime())
      if (!Number.isFinite(submittedAt.getTime())) throw new TypeError()
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig pending publication is invalid"
      )
    }
    const result = await this.updateHead(
      context,
      {
        _id: parseLowercaseUuid(input.serviceId, "Service Gig serviceId"),
        ownerUserId: input.scope.ownerUserId,
        providerProfileId: input.scope.providerProfileId,
        draftState: { $in: ["DRAFT", "REJECTED"] },
        readinessState: "READY",
        pendingPublicationId: null,
        lastPublicationRevision: revision - 1,
        version: expectedVersion,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          draftState: "SUBMITTED",
          moderationState: "PENDING",
          pendingPublicationId: parseLowercaseUuid(
            input.publicationId,
            "Service Gig publicationId"
          ),
          pendingModerationCaseId: parseLowercaseUuid(
            input.moderationCaseId,
            "Service Gig moderationCaseId"
          ),
          lastPublicationRevision: revision,
          moderationSubmittedAt: submittedAt,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : this.classifyOwnedMutationMiss(
          context,
          input.scope,
          input.serviceId,
          expectedVersion
        )
  }

  async activatePublicationCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      serviceId: string
      expectedVersion: number
      expectedActivePublicationId: string | null
      publication: ServicePublicationRecord
      activatedAt: Date
      expectedVisibilityState: Extract<
        ServiceGigVisibilityState,
        "UNPUBLISHED" | "ACTIVE" | "PAUSED"
      >
      coordination: Readonly<{
        mode: "moderated"
        authority: ServicePublicationReviewAuthority
      }>
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    let publication: ReturnType<typeof mapServicePublicationToDocument>
    let expectedActivePublicationId: string | null
    let activatedAt: Date
    let activeStartingPriceMinor: bigint
    let activeCurrencyCode: string
    let expectedVersion: number
    try {
      publication = mapServicePublicationToDocument(input.publication)
      expectedVersion = parsePositiveInteger(
        input.expectedVersion,
        "Service Gig expectedVersion"
      )
      expectedActivePublicationId =
        input.expectedActivePublicationId === null
          ? null
          : parseLowercaseUuid(
              input.expectedActivePublicationId,
              "Service Gig active publicationId"
            )
      if (
        publication.serviceId !== input.serviceId ||
        publication.dispositionState !== "PENDING_MODERATION" ||
        publication.dispositionVersion !== 1 ||
        publication.snapshot.snapshot.content.categoryKey === null ||
        publication.snapshot.snapshot.content.selectedSkillIds.length < 1 ||
        publication.snapshot.snapshot.content.packages.length < 1
      ) {
        throw new TypeError()
      }
      if (input.coordination.mode !== "moderated") {
        throw new TypeError()
      }
      assertServicePublicationReviewAuthority(
        context,
        input.coordination.authority,
        {
          publicationId: publication._id,
          serviceId: publication.serviceId,
          decision: "APPROVE",
        }
      )
      if (
        input.expectedVisibilityState !== "UNPUBLISHED" &&
        input.expectedVisibilityState !== "ACTIVE" &&
        input.expectedVisibilityState !== "PAUSED"
      ) {
        throw new TypeError()
      }
      const packageMoney = publication.snapshot.snapshot.normalizedMoney.slice(
        0,
        publication.snapshot.snapshot.content.packages.length
      )
      if (
        packageMoney.length < 1 ||
        new Set(packageMoney.map((money) => money.currencyCode)).size !== 1
      ) {
        throw new TypeError()
      }
      activeCurrencyCode = packageMoney[0]!.currencyCode
      activeStartingPriceMinor = packageMoney.reduce((minimum, money) => {
        const amount = BigInt(
          parseCanonicalInt64String(
            money.amountMinor,
            "Service Gig publication starting price"
          )
        )
        return amount < minimum ? amount : minimum
      }, BigInt(packageMoney[0]!.amountMinor))
      activatedAt = new Date(input.activatedAt.getTime())
      if (!Number.isFinite(activatedAt.getTime())) throw new TypeError()
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig activation is invalid"
      )
    }
    const snapshot = publication.snapshot.snapshot
    const result = await this.updateHead(
      context,
      {
        _id: parseLowercaseUuid(input.serviceId, "Service Gig serviceId"),
        ownerUserId: publication.ownerUserId,
        providerProfileId: publication.providerProfileId,
        version: expectedVersion,
        draftState: "SUBMITTED",
        readinessState: "READY",
        moderationState: "PENDING",
        pendingPublicationId: publication._id,
        pendingModerationCaseId: input.coordination.authority.caseId,
        lastPublicationRevision: publication.revision,
        activePublicationId: expectedActivePublicationId,
        visibilityState: input.expectedVisibilityState,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          draftState: "SUBMITTED",
          moderationState: "APPROVED",
          visibilityState:
            input.expectedVisibilityState === "PAUSED" ? "PAUSED" : "ACTIVE",
          activePublicationId: publication._id,
          pendingPublicationId: null,
          pendingModerationCaseId: null,
          moderationSubmittedAt: null,
          lastPublicationRevision: publication.revision,
          activeCategoryKey: snapshot.content.categoryKey,
          activeSkillIds: snapshot.content.selectedSkillIds,
          activeCurrencyCode,
          activeStartingPriceMinor: toBsonInt64(activeStartingPriceMinor),
          activePublishedAt: activatedAt,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : repositoryFailure("STATE_CONFLICT", "Service Gig activation conflict")
  }

  async withdrawPendingPublicationByOwnerCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      scope: ServiceGigOwnerScope
      serviceId: string
      expectedVersion: number
      publicationId: string
      moderationCaseId: string
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    this.validateScope(input.scope)
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    const result = await this.updateHead(
      context,
      {
        _id: parseLowercaseUuid(input.serviceId, "Service Gig serviceId"),
        ownerUserId: input.scope.ownerUserId,
        providerProfileId: input.scope.providerProfileId,
        version: expectedVersion,
        pendingPublicationId: parseLowercaseUuid(
          input.publicationId,
          "Service Gig publicationId"
        ),
        pendingModerationCaseId: parseLowercaseUuid(
          input.moderationCaseId,
          "Service Gig moderationCaseId"
        ),
        moderationState: "PENDING",
        draftState: "SUBMITTED",
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          draftState: "DRAFT",
          readinessState: "STALE",
          moderationState: "NOT_SUBMITTED",
          pendingPublicationId: null,
          pendingModerationCaseId: null,
          moderationSubmittedAt: null,
          readiness: null,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : repositoryFailure(
          "STATE_CONFLICT",
          "Service Gig pending-publication withdrawal conflict"
        )
  }

  async rejectPendingPublicationCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      authority: ServicePublicationReviewAuthority
      serviceId: string
      expectedVersion: number
      publicationId: string
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    try {
      assertServicePublicationReviewAuthority(context, input.authority, {
        serviceId: input.serviceId,
        publicationId: input.publicationId,
        decision: "REJECT",
      })
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig review authority does not match the publication"
      )
    }
    const result = await this.updateHead(
      context,
      {
        _id: parseLowercaseUuid(input.serviceId, "Service Gig serviceId"),
        version: expectedVersion,
        pendingPublicationId: parseLowercaseUuid(
          input.publicationId,
          "Service Gig publicationId"
        ),
        pendingModerationCaseId: input.authority.caseId,
        moderationState: "PENDING",
        draftState: "SUBMITTED",
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          draftState: "REJECTED",
          readinessState: "STALE",
          moderationState: "REJECTED",
          pendingPublicationId: null,
          pendingModerationCaseId: null,
          moderationSubmittedAt: null,
          readiness: null,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : repositoryFailure(
          "STATE_CONFLICT",
          "Service Gig pending-publication rejection conflict"
        )
  }

  async transitionVisibilityByOwnerCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      scope: ServiceGigOwnerScope
      serviceId: string
      expectedVersion: number
      from: Extract<ServiceGigVisibilityState, "ACTIVE" | "PAUSED">
      to: Extract<ServiceGigVisibilityState, "ACTIVE" | "PAUSED">
      expectedActivePublicationId: string
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    this.validateScope(input.scope)
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    const expectedActivePublicationId = parseLowercaseUuid(
      input.expectedActivePublicationId,
      "Service Gig active publicationId"
    )
    if (!(
      (input.from === "ACTIVE" && input.to === "PAUSED") ||
      (input.from === "PAUSED" && input.to === "ACTIVE")
    )) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig visibility transition is invalid"
      )
    }
    const result = await this.updateHead(
      context,
      {
        _id: parseLowercaseUuid(input.serviceId, "Service Gig serviceId"),
        ownerUserId: input.scope.ownerUserId,
        providerProfileId: input.scope.providerProfileId,
        visibilityState: input.from,
        activePublicationId: expectedActivePublicationId,
        version: expectedVersion,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: { visibilityState: input.to, updatedAt: this.now() },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : this.classifyOwnedMutationMiss(
          context,
          input.scope,
          input.serviceId,
          expectedVersion
        )
  }

  async archiveByOwnerCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      scope: ServiceGigOwnerScope
      serviceId: string
      expectedVersion: number
      expectedDraftState: Extract<
        ServiceGigDraftState,
        "DRAFT" | "REJECTED" | "SUBMITTED"
      >
      expectedVisibilityState: Extract<
        ServiceGigVisibilityState,
        "UNPUBLISHED" | "ACTIVE" | "PAUSED"
      >
      expectedModerationState:
        "NOT_SUBMITTED" | "NOT_REQUIRED" | "APPROVED" | "REJECTED"
      reasonCode: string
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    this.validateScope(input.scope)
    const serviceId = parseLowercaseUuid(
      input.serviceId,
      "Service Gig serviceId"
    )
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    try {
      parseCanonicalToken(input.reasonCode, "Service Gig archive reasonCode")
      if (
        !["DRAFT", "REJECTED", "SUBMITTED"].includes(
          input.expectedDraftState
        ) ||
        !["UNPUBLISHED", "ACTIVE", "PAUSED"].includes(
          input.expectedVisibilityState
        ) ||
        !["NOT_SUBMITTED", "NOT_REQUIRED", "APPROVED", "REJECTED"].includes(
          input.expectedModerationState
        )
      ) {
        throw new TypeError()
      }
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig archive is invalid"
      )
    }
    const result = await this.updateHead(
      context,
      {
        _id: serviceId,
        ownerUserId: input.scope.ownerUserId,
        providerProfileId: input.scope.providerProfileId,
        draftState: input.expectedDraftState,
        visibilityState: input.expectedVisibilityState,
        moderationState: input.expectedModerationState,
        pendingPublicationId: null,
        pendingModerationCaseId: null,
        version: expectedVersion,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          draftState: "ARCHIVED",
          visibilityState: "ARCHIVED",
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : this.classifyOwnedMutationMiss(
          context,
          input.scope,
          serviceId,
          expectedVersion
        )
  }

  async startReplacementByOwnerCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      scope: ServiceGigOwnerScope
      serviceId: string
      expectedVersion: number
      sourcePublication: PersistedServicePublicationRecord
    }> &
      (
        | Readonly<{
            expectedDraftState: "SUBMITTED"
            expectedVisibilityState: "ACTIVE" | "PAUSED"
            expectedActivePublicationId: string
          }>
        | Readonly<{
            expectedDraftState: "REJECTED"
            expectedVisibilityState: "UNPUBLISHED"
            expectedActivePublicationId: null
          }>
        | Readonly<{
            expectedDraftState: "REJECTED"
            expectedVisibilityState: "ACTIVE" | "PAUSED"
            expectedActivePublicationId: string
          }>
      )
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    this.validateScope(input.scope)
    const serviceId = parseLowercaseUuid(
      input.serviceId,
      "Service Gig serviceId"
    )
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service Gig expectedVersion"
    )
    let sourcePublication: PersistedServicePublicationDocument
    let expectedActivePublicationId: string | null
    try {
      sourcePublication =
        "schemaVersion" in input.sourcePublication.snapshot
          ? mapServicePublicationV2ToDocument(
              input.sourcePublication as ServicePublicationRecordV2
            )
          : mapServicePublicationToDocument(
              input.sourcePublication as ServicePublicationRecord
            )
      expectedActivePublicationId =
        input.expectedActivePublicationId === null
          ? null
          : parseLowercaseUuid(
              input.expectedActivePublicationId,
              "Service Gig active publicationId"
            )
      const isPublishedSource =
        input.expectedDraftState === "SUBMITTED" &&
        (input.expectedVisibilityState === "ACTIVE" ||
          input.expectedVisibilityState === "PAUSED") &&
        expectedActivePublicationId === sourcePublication._id &&
        sourcePublication.dispositionState === "ACTIVE"
      const isRejectedSource =
        input.expectedDraftState === "REJECTED" &&
        ((input.expectedVisibilityState === "UNPUBLISHED" &&
          expectedActivePublicationId === null &&
          sourcePublication.dispositionState === "REJECTED") ||
          ((input.expectedVisibilityState === "ACTIVE" ||
            input.expectedVisibilityState === "PAUSED") &&
            expectedActivePublicationId === sourcePublication._id &&
            sourcePublication.dispositionState === "ACTIVE"))
      if (
        (!isPublishedSource && !isRejectedSource) ||
        sourcePublication.serviceId !== serviceId ||
        sourcePublication.ownerUserId !== input.scope.ownerUserId ||
        sourcePublication.providerProfileId !== input.scope.providerProfileId
      ) {
        throw new TypeError()
      }
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig replacement source is invalid"
      )
    }
    const snapshot = sourcePublication.snapshot.snapshot
    const releaseRefs =
      sourcePublication.schemaVersion === 2
        ? parseServiceGigReleaseRefs(
            {
              taxonomy: {
                kind: "service-taxonomy",
                ...sourcePublication.snapshot.snapshot.releaseAuthority
                  .taxonomy,
              },
              gigSchema: {
                kind: "service-gig-schema",
                ...sourcePublication.snapshot.snapshot.releaseAuthority
                  .gigSchema,
              },
              briefSchema: {
                kind: "service-brief-schema",
                ...sourcePublication.snapshot.snapshot.releaseAuthority
                  .briefSchema,
              },
            },
            "Service Gig replacement publication releases"
          )
        : sourcePublication.snapshot.snapshot.releaseRefs
    const result = await this.updateHead(
      context,
      {
        _id: serviceId,
        ownerUserId: input.scope.ownerUserId,
        providerProfileId: input.scope.providerProfileId,
        draftState: input.expectedDraftState,
        visibilityState: input.expectedVisibilityState,
        activePublicationId: expectedActivePublicationId,
        pendingPublicationId: null,
        pendingModerationCaseId: null,
        lastPublicationRevision: sourcePublication.revision,
        version: expectedVersion,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          content: snapshot.content,
          releaseRefs,
          draftState: "DRAFT",
          readinessState: "STALE",
          moderationState: "NOT_SUBMITTED",
          readiness: null,
          moderationSubmittedAt: null,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : this.classifyOwnedMutationMiss(
          context,
          input.scope,
          serviceId,
          expectedVersion
        )
  }

  async transitionAdminSuppressionCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      authority: ServiceControlCaseAuthority
      serviceId: string
      expectedOwnerUserId: InternalUserId
      expectedProviderProfileId: string
      expectedVersion: number
      from: "NONE" | "DISABLED"
      to: "NONE" | "DISABLED"
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    const action = input.to === "DISABLED" ? "DISABLE" : "RESTORE"
    if (!(
      (input.from === "NONE" && input.to === "DISABLED") ||
      (input.from === "DISABLED" && input.to === "NONE")
    )) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig admin suppression transition is invalid"
      )
    }
    let serviceId: string
    let ownerUserId: InternalUserId
    let providerProfileId: string
    let expectedVersion: number
    try {
      serviceId = parseLowercaseUuid(input.serviceId, "Service Gig serviceId")
      ownerUserId = parseInternalOwnerId(
        input.expectedOwnerUserId,
        "Service Gig ownerUserId"
      )
      providerProfileId = parseLowercaseUuid(
        input.expectedProviderProfileId,
        "Service Gig providerProfileId"
      )
      expectedVersion = parsePositiveInteger(
        input.expectedVersion,
        "Service Gig expectedVersion"
      )
      assertServiceControlCaseAuthority(context, input.authority, {
        targetType: "service_gig",
        targetId: serviceId,
        serviceId,
        purpose: "service_suppression",
        action,
      })
      if (input.authority.reviewerUserId === ownerUserId) {
        throw new TypeError()
      }
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig admin suppression authority is invalid"
      )
    }
    const result = await this.updateHead(
      context,
      {
        _id: serviceId,
        ownerUserId,
        providerProfileId,
        adminSuppressionState: input.from,
        version: expectedVersion,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          adminSuppressionState: input.to,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : repositoryFailure(
          "STATE_CONFLICT",
          "Service Gig admin suppression conflict"
        )
  }

  async rollbackActivePublicationPointerCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      authority: ServiceControlCaseAuthority
      serviceId: string
      expectedVersion: number
      expectedVisibilityState: "ACTIVE" | "PAUSED"
      currentPublication: ServicePublicationRecord
      targetPublication: ServicePublicationRecord
      rolledBackAt: Date
    }>
  ): Promise<RepositoryResult<ServiceGigHeadRecord>> {
    assertTransactionalRepositoryContext(context)
    let serviceId: string
    let expectedVersion: number
    let currentPublication: ReturnType<typeof mapServicePublicationToDocument>
    let targetPublication: ReturnType<typeof mapServicePublicationToDocument>
    let rolledBackAt: Date
    let activeCurrencyCode: string
    let activeStartingPriceMinor: bigint
    try {
      serviceId = parseLowercaseUuid(input.serviceId, "Service Gig serviceId")
      expectedVersion = parsePositiveInteger(
        input.expectedVersion,
        "Service Gig expectedVersion"
      )
      currentPublication = mapServicePublicationToDocument(
        input.currentPublication
      )
      targetPublication = mapServicePublicationToDocument(
        input.targetPublication
      )
      rolledBackAt = parseDate(input.rolledBackAt, "Service Gig rollback time")
      if (
        (input.expectedVisibilityState !== "ACTIVE" &&
          input.expectedVisibilityState !== "PAUSED") ||
        currentPublication._id === targetPublication._id ||
        currentPublication.serviceId !== serviceId ||
        targetPublication.serviceId !== serviceId ||
        currentPublication.ownerUserId !== targetPublication.ownerUserId ||
        currentPublication.providerProfileId !==
          targetPublication.providerProfileId ||
        currentPublication.dispositionState !== "ACTIVE" ||
        targetPublication.dispositionState !== "SUPERSEDED" ||
        targetPublication.activatedAt === null ||
        targetPublication.lastActivatedAt === null ||
        targetPublication.snapshot.snapshot.content.categoryKey === null ||
        targetPublication.snapshot.snapshot.content.selectedSkillIds.length <
          1 ||
        targetPublication.snapshot.snapshot.content.packages.length < 1
      ) {
        throw new TypeError()
      }
      assertServiceControlCaseAuthority(context, input.authority, {
        targetType: "service_publication",
        targetId: targetPublication._id,
        serviceId,
        purpose: "emergency_publication_rollback",
        action: "ROLLBACK",
      })
      if (input.authority.reviewerUserId === targetPublication.ownerUserId) {
        throw new TypeError()
      }
      const packageMoney =
        targetPublication.snapshot.snapshot.normalizedMoney.slice(
          0,
          targetPublication.snapshot.snapshot.content.packages.length
        )
      if (
        packageMoney.length < 1 ||
        new Set(packageMoney.map((money) => money.currencyCode)).size !== 1
      ) {
        throw new TypeError()
      }
      activeCurrencyCode = packageMoney[0]!.currencyCode
      activeStartingPriceMinor = packageMoney.reduce((minimum, money) => {
        const amount = BigInt(
          parseCanonicalInt64String(
            money.amountMinor,
            "Service Gig rollback starting price"
          )
        )
        return amount < minimum ? amount : minimum
      }, BigInt(packageMoney[0]!.amountMinor))
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig rollback authority or target is invalid"
      )
    }
    const snapshot = targetPublication.snapshot.snapshot
    const result = await this.updateHead(
      context,
      {
        _id: serviceId,
        ownerUserId: targetPublication.ownerUserId,
        providerProfileId: targetPublication.providerProfileId,
        activePublicationId: currentPublication._id,
        pendingPublicationId: null,
        pendingModerationCaseId: null,
        visibilityState: input.expectedVisibilityState,
        version: expectedVersion,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          activePublicationId: targetPublication._id,
          activeCategoryKey: snapshot.content.categoryKey,
          activeSkillIds: snapshot.content.selectedSkillIds,
          activeCurrencyCode,
          activeStartingPriceMinor: toBsonInt64(activeStartingPriceMinor),
          activePublishedAt: rolledBackAt,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      }
    )
    if (!result.ok) return result
    return result.value
      ? repositorySuccess(result.value)
      : repositoryFailure(
          "STATE_CONFLICT",
          "Service Gig rollback pointer conflict"
        )
  }

  async listPublicCandidates(
    context: RepositoryContext,
    input: ServiceGigPublicQuery
  ): Promise<RepositoryResult<readonly ServiceGigPublicCandidate[]>> {
    let plan: ServiceGigPublicQueryPlan
    try {
      plan = buildServiceGigPublicQueryPlan(input)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service Gig public query is invalid"
      )
    }
    try {
      const documents = await this.collection()
        .find(plan.filter, {
          projection: PUBLIC_HEAD_PROJECTION,
          session: context.session,
          promoteLongs: false,
        })
        .sort(plan.sort)
        .hint(plan.hint)
        .limit(plan.limit)
        .toArray()
      const candidates = documents.map(mapServiceGigPublicCandidateDocument)
      return repositorySuccess(Object.freeze(candidates))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service Gig public candidate query unavailable"
      )
    }
  }

  async findPublicHeadCandidateByServiceId(
    context: RepositoryContext,
    serviceId: string
  ): Promise<RepositoryResult<ServiceGigPublicCandidate | null>> {
    let parsedServiceId: string
    try {
      parsedServiceId = parseLowercaseUuid(serviceId, "Public Service id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Public Service id is invalid"
      )
    }
    try {
      const document = await this.collection().findOne(
        { ...PUBLIC_BASE_FILTER, _id: parsedServiceId },
        {
          projection: PUBLIC_HEAD_PROJECTION,
          session: context.session,
          promoteLongs: false,
        }
      )
      if (document === null) return repositorySuccess(null)
      return repositorySuccess(mapServiceGigPublicCandidateDocument(document))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Public Service head unavailable")
    }
  }
}
