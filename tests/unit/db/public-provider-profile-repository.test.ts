// @vitest-environment node

import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  PROVIDER_PROFILE_OWNER_PROJECTION,
  PROVIDER_PROFILE_PUBLIC_LOOKUP_PROJECTION,
} from "@/lib/db/repositories/provider-profile-document"
import { PublicProviderProfileRepository } from "@/lib/db/repositories/public-provider-profile.repository"
import { createPublicReadRepositoryContext } from "@/lib/db/repositories/public-read-context"
import { OWNER_ID } from "@/tests/unit/domain/providers/test-fixtures"

const context = createPublicReadRepositoryContext({
  requestId: "public-provider-profile-test",
  correlationId: "public-provider-profile-test",
})

function repositoryWith(findOne: ReturnType<typeof vi.fn>) {
  const collection = vi.fn(() => ({ findOne }))
  const db = { collection } as unknown as Db
  return {
    collection,
    repository: new PublicProviderProfileRepository(db),
  }
}

describe("public provider profile repository", () => {
  it("reads an exact owner projection without viewer authorization", async () => {
    const findOne = vi.fn().mockResolvedValue(null)
    const { collection, repository } = repositoryWith(findOne)

    await repository.findByOwner(context, { ownerUserId: OWNER_ID })

    expect(collection).toHaveBeenCalledWith("provider_profiles")
    expect(findOne).toHaveBeenCalledWith(
      { userId: OWNER_ID },
      { projection: PROVIDER_PROFILE_OWNER_PROJECTION, session: undefined }
    )
  })

  it("normalizes handles and requires active public visibility", async () => {
    const findOne = vi.fn().mockResolvedValue(null)
    const { repository } = repositoryWith(findOne)

    await repository.findActivePublicByHandle(context, "Designer-1")

    expect(findOne).toHaveBeenCalledWith(
      {
        publicHandle: "designer-1",
        state: "active",
        publicVisibility: true,
      },
      {
        projection: PROVIDER_PROFILE_PUBLIC_LOOKUP_PROJECTION,
        session: undefined,
      }
    )
  })
})
