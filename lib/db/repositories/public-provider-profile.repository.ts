import "server-only"

import type { Db } from "mongodb"

import { parseInternalUserId } from "@/lib/db/object-id"
import {
  PROVIDER_PROFILE_OWNER_PROJECTION,
  PROVIDER_PROFILE_PUBLIC_LOOKUP_PROJECTION,
  type ProviderProfileDocument,
  type ProviderProfileOwnerProjection,
  type ProviderProfilePublicLookupProjection,
} from "@/lib/db/repositories/provider-profile-document"
import {
  repositorySuccess,
  type OwnershipFilter,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { parseProviderPublicHandle } from "@/lib/domain/providers/provider-profile"

/**
 * Read-only provider profile surface used by anonymous service discovery.
 * Keeping it separate prevents owner activation and release-review machinery
 * from entering the public browse value-import closure.
 */
export class PublicProviderProfileRepository {
  constructor(private readonly db: Db) {}

  private collection() {
    return this.db.collection<ProviderProfileDocument>("provider_profiles")
  }

  async findByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter
  ): Promise<RepositoryResult<ProviderProfileOwnerProjection | null>> {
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
}
