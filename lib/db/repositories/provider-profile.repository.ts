import "server-only"

import type { Db, Filter } from "mongodb"

import {
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  parseLowercaseUuid,
  parsePositiveInteger,
  readPersistenceRecord,
} from "@/lib/db/repositories/service-persistence"
import {
  mapProviderProfileOwnerProjectionToDomain,
  normalizeProviderProfileContentPatch,
  PROVIDER_PROFILE_OWNER_PROJECTION,
  PROVIDER_PROFILE_PUBLIC_LOOKUP_PROJECTION,
  type ProviderProfileContentPatch,
  type CreateProviderProfileInput,
  type ProviderProfileDocument,
  type ProviderProfileOwnerProjection,
  type ProviderProfilePublicLookupProjection,
  type ProviderProfileStateTransition,
  type ProviderProfileTransitionResult,
} from "@/lib/db/repositories/provider-profile-document"
import {
  assertStrictUpdateShape,
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type OwnershipFilter,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  canTransitionProviderProfileState,
  parseProviderProfileId,
  parseProviderPublicHandle,
} from "@/lib/domain/providers/provider-profile"
import { isTrustedProviderActivationReadinessProof } from "@/lib/domain/providers/provider-readiness"
import {
  PROVIDER_READINESS_EVALUATOR_VERSION,
  type ProviderProfileId,
} from "@/lib/domain/providers/types"

export type ProviderProfileRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
  now?: () => Date
}>

export type ProviderPublicationTier = Readonly<
  Pick<
    ProviderProfileDocument,
    "_id" | "userId" | "verificationTier" | "version"
  >
>

const PROVIDER_PUBLICATION_TIER_PROJECTION = Object.freeze({
  _id: 1,
  userId: 1,
  verificationTier: 1,
  version: 1,
} as const)

export class ProviderProfileRepository {
  private readonly collectionName: string
  private readonly now: () => Date

  constructor(private readonly deps: ProviderProfileRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "provider_profiles"
    this.now = deps.now ?? (() => new Date())
  }

  private collection() {
    return this.deps.db.collection<ProviderProfileDocument>(this.collectionName)
  }

  /** Internal publication authority; never part of an owner/public DTO. */
  async findPublicationTierByOwner(
    ctx: TransactionalRepositoryContext,
    input: OwnershipFilter & Readonly<{ providerProfileId: string }>
  ): Promise<RepositoryResult<ProviderPublicationTier | null>> {
    assertTransactionalRepositoryContext(ctx)
    let providerProfileId: string
    try {
      parseInternalUserId(input.ownerUserId)
      providerProfileId = parseLowercaseUuid(
        input.providerProfileId,
        "Publication providerProfileId"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Publication tier scope is invalid"
      )
    }
    try {
      const raw = await this.collection().findOne(
        { _id: providerProfileId, userId: input.ownerUserId },
        {
          projection: PROVIDER_PUBLICATION_TIER_PROJECTION,
          session: ctx.session,
        }
      )
      if (raw === null) return repositorySuccess(null)
      const record = readPersistenceRecord(
        raw,
        Object.keys(PROVIDER_PUBLICATION_TIER_PROJECTION),
        [],
        "Publication tier authority"
      )
      if (
        record._id !== providerProfileId ||
        record.userId !== input.ownerUserId ||
        (record.verificationTier !== "standard" &&
          record.verificationTier !== "jnbk_verified_active")
      ) {
        return repositoryFailure(
          "UNAVAILABLE",
          "Publication tier authority is invalid"
        )
      }
      return repositorySuccess(
        Object.freeze({
          _id: providerProfileId,
          userId: input.ownerUserId,
          verificationTier: record.verificationTier,
          version: parsePositiveInteger(
            record.version,
            "Publication provider version"
          ),
        })
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication tier authority unavailable"
      )
    }
  }

  async findByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter
  ): Promise<RepositoryResult<ProviderProfileOwnerProjection | null>> {
    void ctx
    parseInternalUserId(owner.ownerUserId)

    const doc = await this.collection().findOne(
      { userId: owner.ownerUserId },
      {
        projection: PROVIDER_PROFILE_OWNER_PROJECTION,
        session: ctx.session,
      }
    )

    return repositorySuccess(doc)
  }

  async findActivePublicByHandle(
    ctx: RepositoryContext,
    publicHandle: string
  ): Promise<RepositoryResult<ProviderProfilePublicLookupProjection | null>> {
    void ctx

    const normalizedHandle = parseProviderPublicHandle(publicHandle)

    const doc = await this.collection().findOne(
      {
        publicHandle: normalizedHandle,
        state: "active",
        publicVisibility: true,
      },
      {
        projection: PROVIDER_PROFILE_PUBLIC_LOOKUP_PROJECTION,
        session: ctx.session,
      }
    )

    return repositorySuccess(doc)
  }

  async createDraftProfile(
    ctx: RepositoryContext,
    input: CreateProviderProfileInput
  ): Promise<RepositoryResult<ProviderProfileOwnerProjection>> {
    const providerProfileId = parseProviderProfileId(input.providerProfileId)
    parseInternalUserId(input.userId)
    const now = this.now()
    const document: ProviderProfileDocument = {
      _id: providerProfileId,
      userId: input.userId,
      state: "draft",
      publicHandle: null,
      publicVisibility: false,
      providerType: null,
      categoryCodes: [],
      serviceTypeScopes: [],
      deliveryMode: null,
      regionCode: null,
      city: null,
      serviceAreaSummary: null,
      publicTitle: null,
      publicSummary: null,
      skills: [],
      languages: [],
      workExperience: [],
      education: [],
      credentials: [],
      portfolio: [],
      availabilitySummary: null,
      reviewPriority: 0,
      submittedAt: null,
      verificationTier: "standard",
      createdAt: now,
      updatedAt: now,
      version: 1,
    }

    try {
      await this.collection().insertOne(document, { session: ctx.session })
      return repositorySuccess({
        _id: document._id,
        userId: document.userId,
        state: document.state,
        publicHandle: document.publicHandle,
        publicVisibility: document.publicVisibility,
        providerType: document.providerType,
        categoryCodes: document.categoryCodes,
        serviceTypeScopes: document.serviceTypeScopes,
        deliveryMode: document.deliveryMode,
        regionCode: document.regionCode,
        city: document.city,
        serviceAreaSummary: document.serviceAreaSummary,
        publicTitle: document.publicTitle,
        publicSummary: document.publicSummary,
        skills: document.skills,
        languages: document.languages,
        workExperience: document.workExperience,
        education: document.education,
        credentials: document.credentials,
        portfolio: document.portfolio,
        availabilitySummary: document.availabilitySummary,
        createdAt: document.createdAt,
        updatedAt: document.updatedAt,
        version: document.version,
      })
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        const existing = await this.findByOwner(ctx, {
          ownerUserId: input.userId,
        })
        if (existing.ok && existing.value) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Provider profile already exists for owner"
          )
        }
        return repositoryFailure(
          "STATE_CONFLICT",
          "Provider public handle already exists"
        )
      }
      return repositoryFailure("STATE_CONFLICT", "Provider profile create failed")
    }
  }

  async updateByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    expectedVersion: number,
    patch: ProviderProfileContentPatch
  ): Promise<RepositoryResult<ProviderProfileOwnerProjection>> {
    assertStrictUpdateShape<ProviderProfileContentPatch>(patch)
    parseInternalUserId(owner.ownerUserId)
    const normalized = normalizeProviderProfileContentPatch(patch)

    const filter: Filter<ProviderProfileDocument> = {
      userId: owner.ownerUserId,
      version: expectedVersion,
      state: { $ne: "archived" },
    }

    /**
     * Retiring the pre-scope field happens inside the same CAS write that
     * establishes the replacement, so no second cleanup write and no
     * intermediate document carrying both authorities can be observed.
     */
    const update =
      "serviceTypeScopes" in normalized
        ? {
            $set: {
              ...normalized,
              updatedAt: this.now(),
              version: expectedVersion + 1,
            },
            $unset: { serviceTypeCodes: "" as const },
          }
        : {
            $set: {
              ...normalized,
              updatedAt: this.now(),
              version: expectedVersion + 1,
            },
          }

    try {
      const result = await this.collection().findOneAndUpdate(filter, update, {
        projection: PROVIDER_PROFILE_OWNER_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      })

      if (!result) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Provider profile version conflict"
        )
      }

      return repositorySuccess(result)
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Provider public handle already exists"
        )
      }
      throw error
    }
  }

  /**
   * Internal CAS primitive for provider profile state transitions.
   * Full readiness recheck and immutable audit persistence remain
   * application-service responsibilities for T2B3.
   */
  async transitionStateByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    expectedVersion: number,
    transition: ProviderProfileStateTransition
  ): Promise<RepositoryResult<ProviderProfileTransitionResult>> {
    parseInternalUserId(owner.ownerUserId)

    const current = await this.findByOwner(ctx, owner)
    if (!current.ok) return current
    if (!current.value) {
      return repositoryFailure("NOT_FOUND", "Provider profile not found")
    }

    if (
      !canTransitionProviderProfileState(current.value.state, transition.nextState)
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Provider profile state transition is not allowed"
      )
    }

    if (
      current.value.state === "draft" &&
      transition.nextState === "active"
    ) {
      const proof = transition.activationProof
      if (!isTrustedProviderActivationReadinessProof(proof)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Activation requires trusted readiness proof"
        )
      }
      if (proof.providerProfileId !== current.value._id) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Activation proof profile binding mismatch"
        )
      }
      if (proof.ownerUserId !== owner.ownerUserId) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Activation proof owner binding mismatch"
        )
      }
      if (proof.expectedProfileVersion !== expectedVersion) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Activation proof version binding mismatch"
        )
      }
      if (proof.evaluatorVersion !== PROVIDER_READINESS_EVALUATOR_VERSION) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Activation proof evaluator version mismatch"
        )
      }
    }

    const transitionTimestamp = this.now()

    const filter: Filter<ProviderProfileDocument> = {
      userId: owner.ownerUserId,
      version: expectedVersion,
      state: current.value.state,
    }

    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          state: transition.nextState,
          updatedAt: transitionTimestamp,
          version: expectedVersion + 1,
        },
      },
      {
        projection: PROVIDER_PROFILE_OWNER_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Provider profile state transition conflict"
      )
    }

    const auditIntent = Object.freeze({
      actorPrincipalId: ctx.actorUserId,
      targetOwnerUserId: owner.ownerUserId,
      providerProfileId: current.value._id as ProviderProfileId,
      priorState: current.value.state,
      nextState: transition.nextState,
      priorVersion: expectedVersion,
      resultVersion: expectedVersion + 1,
      reasonCode: transition.reasonCode,
      evaluatorVersion: transition.activationProof?.evaluatorVersion ?? null,
      requestId: ctx.requestId,
      correlationId: ctx.correlationId,
      timestamp: transitionTimestamp,
    })

    return repositorySuccess({
      profile: result,
      auditIntent,
    })
  }

  mapOwnerProjectionToDomain(projection: ProviderProfileOwnerProjection) {
    return mapProviderProfileOwnerProjectionToDomain(projection)
  }
}

export const PROVIDER_PROFILE_OWNER_LOOKUP_INDEX = "uq_provider_profiles_user"
export const PROVIDER_PROFILE_PUBLIC_HANDLE_INDEX =
  "uq_provider_profiles_public_handle"
export const PROVIDER_PROFILE_PUBLIC_CATEGORY_INDEX =
  "ix_provider_profiles_public_category"
