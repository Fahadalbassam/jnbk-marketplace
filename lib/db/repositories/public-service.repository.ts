import "server-only"

import type { Db } from "mongodb"

import type { PublicServiceListQueryV1 } from "@/lib/contracts/services/public-service-v1"
import {
  PUBLIC_SERVICE_MAX_LIMIT,
} from "@/lib/contracts/services/public-service-v1"
import type { InternalUserId } from "@/lib/db/object-id"
import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import { PublicProviderProfileRepository } from "@/lib/db/repositories/public-provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { rethrowMongoTransactionControlError } from "@/lib/db/repositories/insert-error"
import {
  createPublicReadRepositoryContext,
  type PublicReadRepositoryContext,
} from "@/lib/db/repositories/public-read-context"
import {
  ServiceGigRepository,
  type ServiceGigPublicCandidate,
  type ServiceGigPublicQuery,
} from "@/lib/db/repositories/service-gig.repository"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import {
  bindActivePublicationForPublicRead,
  mergeLiveAuthorityEligibility,
  type PublicServicePublicationBinding,
} from "@/lib/domain/services/gigs/public-read-eligibility"
import {
  evaluatePublicServiceLiveAuthority,
  type PublicServiceAuthorityScope,
  type PublicServiceLiveAuthorityDependencies,
} from "@/lib/db/repositories/public-service-live-authority"

export const PUBLIC_SERVICE_SCAN_BATCH = 25 as const
export const PUBLIC_SERVICE_MAX_SCAN = 50 as const
export const PUBLIC_SERVICE_AUTHORITY_CONCURRENCY = 4 as const

export type PublicServicePublishedSeek = Readonly<{
  kind: "published"
  activePublishedAt: Date
  serviceId: string
}>

export type PublicServicePriceSeek = Readonly<{
  kind: "price"
  activeStartingPriceMinor: bigint
  serviceId: string
}>

export type PublicServiceSeek =
  | PublicServicePublishedSeek
  | PublicServicePriceSeek

export type PublicServiceEligibleCandidate = Readonly<{
  binding: PublicServicePublicationBinding
  publishedAt: Date
}>

export type PublicServiceCandidatePage = Readonly<{
  items: readonly PublicServiceEligibleCandidate[]
  nextSeek: PublicServiceSeek | null
  hasMore: boolean
}>

export type PublicServiceListInput = Readonly<{
  query:
    | PublicServiceListQueryV1
    | Readonly<{
        locale: PublicServiceListQueryV1["locale"]
        mode: "provider"
        providerProfileId: string
        cursor: string | null
        limit: number
      }>
  cursor?: PublicServiceSeek
}>

function toRepositoryQuery(
  input: PublicServiceListInput
): ServiceGigPublicQuery {
  const limit = input.query.limit
  if (input.query.mode === "newest") {
    return Object.freeze({
      mode: "newest",
      limit,
      cursor:
        input.cursor?.kind === "published"
          ? {
              activePublishedAt: input.cursor.activePublishedAt,
              serviceId: input.cursor.serviceId,
            }
          : undefined,
    })
  }
  if (input.query.mode === "category") {
    return Object.freeze({
      mode: "category-newest",
      categoryKey: input.query.categoryKey,
      limit,
      cursor:
        input.cursor?.kind === "published"
          ? {
              activePublishedAt: input.cursor.activePublishedAt,
              serviceId: input.cursor.serviceId,
            }
          : undefined,
    })
  }
  if (input.query.mode === "skill") {
    return Object.freeze({
      mode: "skill-newest",
      skillId: input.query.skillId,
      limit,
      cursor:
        input.cursor?.kind === "published"
          ? {
              activePublishedAt: input.cursor.activePublishedAt,
              serviceId: input.cursor.serviceId,
            }
          : undefined,
    })
  }
  if (input.query.mode === "provider") {
    if (!("providerProfileId" in input.query)) {
      throw new TypeError("Public Service provider query is unresolved")
    }
    return Object.freeze({
      mode: "provider-newest",
      providerProfileId: input.query.providerProfileId,
      limit,
      cursor:
        input.cursor?.kind === "published"
          ? {
              activePublishedAt: input.cursor.activePublishedAt,
              serviceId: input.cursor.serviceId,
            }
          : undefined,
    })
  }
  return Object.freeze({
    mode: "price",
    currencyCode: input.query.currency,
    direction: input.query.direction,
    minimumMinor: input.query.minPrice ?? undefined,
    maximumMinor: input.query.maxPrice ?? undefined,
    limit,
    cursor:
      input.cursor?.kind === "price"
        ? {
            activeStartingPriceMinor: input.cursor.activeStartingPriceMinor,
            serviceId: input.cursor.serviceId,
          }
        : undefined,
  })
}

function seekFromCandidate(
  candidate: ServiceGigPublicCandidate,
  mode: PublicServiceListQueryV1["mode"]
): PublicServiceSeek {
  if (mode === "price") {
    return Object.freeze({
      kind: "price",
      activeStartingPriceMinor: candidate.activeStartingPriceMinor,
      serviceId: candidate.serviceId,
    })
  }
  return Object.freeze({
    kind: "published",
    activePublishedAt: candidate.activePublishedAt,
    serviceId: candidate.serviceId,
  })
}

function scopeKey(scope: PublicServiceAuthorityScope): string {
  return `${scope.ownerUserId}:${scope.providerProfileId}`
}

export interface PublicServiceReadPort {
  listEligibleCandidates(
    context: PublicReadRepositoryContext,
    input: PublicServiceListInput,
    now: Date
  ): Promise<RepositoryResult<PublicServiceCandidatePage>>
  findEligibleDetailByServiceId(
    context: PublicReadRepositoryContext,
    serviceId: string,
    now: Date
  ): Promise<RepositoryResult<PublicServiceEligibleCandidate | null>>
}

export class PublicServiceRepository implements PublicServiceReadPort {
  private readonly gigs: ServiceGigRepository
  private readonly publications: ServicePublicationRepository
  private readonly authorityDeps: PublicServiceLiveAuthorityDependencies

  constructor(
    private readonly deps: Readonly<{
      db: Db
      serviceCollectionName?: string
      publicationCollectionName?: string
    }>
  ) {
    this.gigs = new ServiceGigRepository({
      db: deps.db,
      collectionName: deps.serviceCollectionName,
    })
    this.publications = new ServicePublicationRepository({
      db: deps.db,
      collectionName: deps.publicationCollectionName,
    })
    this.authorityDeps = {
      users: new UserRepository({ db: deps.db }),
      profiles: new PublicProviderProfileRepository(deps.db),
      restrictions: new ProviderRestrictionRepository({ db: deps.db }),
      grants: new CapabilityGrantRepository({ db: deps.db }),
      phones: new PhoneVerificationEvidenceRepository({ db: deps.db }),
      versions: new ProviderAgreementVersionRepository({ db: deps.db }),
      acceptances: new ProviderAgreementAcceptanceRepository({ db: deps.db }),
    }
  }

  private async evaluateBatch(
    context: PublicReadRepositoryContext,
    candidates: readonly ServiceGigPublicCandidate[],
    now: Date,
    authorityCache: Map<
      string,
      Awaited<ReturnType<typeof evaluatePublicServiceLiveAuthority>>
    >,
    authorityDeps: PublicServiceLiveAuthorityDependencies
  ): Promise<
    | RepositoryResult<readonly PublicServiceEligibleCandidate[]>
    | Readonly<{ authorityUnavailable: true }>
  > {
    const repoContext = createPublicReadRepositoryContext(context)
    const publicationIds = candidates.map(
      (candidate) => candidate.activePublicationId
    )
    const publications = await this.publications.findByPublicationIds(
      repoContext,
      publicationIds
    )
    if (!publications.ok) {
      return repositoryFailure(
        publications.code === "VALIDATION_FAILED"
          ? "VALIDATION_FAILED"
          : "UNAVAILABLE",
        "Publication batch unavailable"
      )
    }

    const boundCandidates: Array<
      Readonly<{
        binding: PublicServicePublicationBinding
        key: string
        publishedAt: Date
        scope: PublicServiceAuthorityScope
      }>
    > = []

    for (const candidate of candidates) {
      const publication = publications.value.get(candidate.activePublicationId)
      const binding = bindActivePublicationForPublicRead(candidate, publication)
      if (!binding) continue

      const scope: PublicServiceAuthorityScope = Object.freeze({
        ownerUserId: binding.ownerUserId as InternalUserId,
        providerProfileId: binding.providerProfileId,
      })
      const key = scopeKey(scope)
      boundCandidates.push(
        Object.freeze({
          binding,
          key,
          publishedAt: candidate.activePublishedAt,
          scope,
        })
      )
    }

    const pendingScopes = new Map<string, PublicServiceAuthorityScope>()
    for (const candidate of boundCandidates) {
      if (!authorityCache.has(candidate.key)) {
        pendingScopes.set(candidate.key, candidate.scope)
      }
    }
    const pending = [...pendingScopes.entries()]
    let nextIndex = 0
    let authorityUnavailable = false
    const worker = async (): Promise<void> => {
      while (!authorityUnavailable) {
        const index = nextIndex
        nextIndex += 1
        const entry = pending[index]
        if (!entry) return
        const [key, scope] = entry
        const authority = await evaluatePublicServiceLiveAuthority(
          repoContext,
          scope,
          now,
          authorityDeps
        )
        authorityCache.set(key, authority)
        if (authority.dependencyUnavailable) authorityUnavailable = true
      }
    }
    await Promise.all(
      Array.from(
        {
          length: Math.min(PUBLIC_SERVICE_AUTHORITY_CONCURRENCY, pending.length),
        },
        worker
      )
    )
    if (authorityUnavailable) {
      return Object.freeze({ authorityUnavailable: true })
    }

    const items: PublicServiceEligibleCandidate[] = []
    for (const candidate of boundCandidates) {
      const authority = authorityCache.get(candidate.key)
      if (!authority) return Object.freeze({ authorityUnavailable: true })
      try {
        if (!mergeLiveAuthorityEligibility(authority)) continue
      } catch {
        return Object.freeze({ authorityUnavailable: true })
      }

      items.push(
        Object.freeze({
          binding: candidate.binding,
          publishedAt: candidate.publishedAt,
        })
      )
    }

    return repositorySuccess(Object.freeze(items))
  }

  private createRequestAuthorityDependencies(): PublicServiceLiveAuthorityDependencies {
    let currentAgreementRead: ReturnType<
      PublicServiceLiveAuthorityDependencies["versions"]["findCurrent"]
    > | null = null
    const versions = this.authorityDeps.versions
    return Object.freeze({
      ...this.authorityDeps,
      versions: Object.freeze({
        findCurrent: (...args: Parameters<typeof versions.findCurrent>) => {
          currentAgreementRead ??= versions.findCurrent(...args)
          return currentAgreementRead
        },
      }),
    })
  }

  async listEligibleCandidates(
    context: PublicReadRepositoryContext,
    input: PublicServiceListInput,
    now: Date
  ): Promise<RepositoryResult<PublicServiceCandidatePage>> {
    const targetLimit = input.query.limit
    if (
      targetLimit < 1 ||
      targetLimit > PUBLIC_SERVICE_MAX_LIMIT ||
      targetLimit !== Math.trunc(targetLimit)
    ) {
      return repositoryFailure("VALIDATION_FAILED", "Public Service limit invalid")
    }

    const output: PublicServiceEligibleCandidate[] = []
    let scanned = 0
    let cursor = input.cursor
    let indexedExhausted = false
    const authorityCache = new Map<
      string,
      Awaited<ReturnType<typeof evaluatePublicServiceLiveAuthority>>
    >()
    const authorityDeps = this.createRequestAuthorityDependencies()

    try {
      while (
        output.length < targetLimit &&
        scanned < PUBLIC_SERVICE_MAX_SCAN
      ) {
        const batchLimit = Math.min(
          PUBLIC_SERVICE_SCAN_BATCH,
          PUBLIC_SERVICE_MAX_SCAN - scanned,
          Math.max(targetLimit - output.length, 10)
        )
        const query = toRepositoryQuery({
          ...input,
          query: Object.freeze({ ...input.query, limit: batchLimit }),
          cursor,
        })
        const batch = await this.gigs.listPublicCandidates(
          createPublicReadRepositoryContext(context),
          query
        )
        if (!batch.ok) {
          return repositoryFailure(
            batch.code === "VALIDATION_FAILED" ? "VALIDATION_FAILED" : "UNAVAILABLE",
            "Public Service candidate query unavailable"
          )
        }
        if (batch.value.length === 0) {
          indexedExhausted = true
          break
        }

        scanned += batch.value.length
        const evaluated = await this.evaluateBatch(
          context,
          batch.value,
          now,
          authorityCache,
          authorityDeps
        )
        if ("authorityUnavailable" in evaluated) {
          return repositoryFailure(
            "UNAVAILABLE",
            "Public Service authority unavailable"
          )
        }
        if (!evaluated.ok) {
          return evaluated
        }

        const eligibleByServiceId = new Map(
          evaluated.value.map((item) => [item.binding.serviceId, item] as const)
        )
        for (const candidate of batch.value) {
          cursor = seekFromCandidate(candidate, input.query.mode)
          const item = eligibleByServiceId.get(candidate.serviceId)
          if (item) output.push(item)
          if (output.length >= targetLimit) break
        }

        if (batch.value.length < batchLimit) {
          indexedExhausted = true
          break
        }
      }

      let hasMore = false
      if (!indexedExhausted && cursor) {
        const probe = await this.gigs.listPublicCandidates(
          createPublicReadRepositoryContext(context),
          toRepositoryQuery({
            ...input,
            query: Object.freeze({ ...input.query, limit: 1 }),
            cursor,
          })
        )
        if (!probe.ok) {
          return repositoryFailure(
            probe.code === "VALIDATION_FAILED" ? "VALIDATION_FAILED" : "UNAVAILABLE",
            "Public Service continuation query unavailable"
          )
        }
        hasMore = probe.value.length > 0
      }

      return repositorySuccess(
        Object.freeze({
          items: Object.freeze(output),
          nextSeek: cursor ?? null,
          hasMore,
        })
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Public Service list unavailable")
    }
  }

  async findEligibleDetailByServiceId(
    context: PublicReadRepositoryContext,
    serviceId: string,
    now: Date
  ): Promise<RepositoryResult<PublicServiceEligibleCandidate | null>> {
    const head = await this.gigs.findPublicHeadCandidateByServiceId(
      createPublicReadRepositoryContext(context),
      serviceId
    )
    if (!head.ok) {
      return head.code === "VALIDATION_FAILED"
        ? repositoryFailure("VALIDATION_FAILED", "Public Service id invalid")
        : repositoryFailure("UNAVAILABLE", "Public Service head unavailable")
    }
    if (!head.value) return repositorySuccess(null)

    const evaluated = await this.evaluateBatch(
      context,
      [head.value],
      now,
      new Map(),
      this.createRequestAuthorityDependencies()
    )
    if ("authorityUnavailable" in evaluated) {
      return repositoryFailure(
        "UNAVAILABLE",
        "Public Service authority unavailable"
      )
    }
    if (!evaluated.ok) return evaluated
    return repositorySuccess(evaluated.value[0] ?? null)
  }
}
