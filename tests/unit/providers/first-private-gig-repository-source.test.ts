import { describe, expect, it, vi } from "vitest"

import { createFirstPrivateGigRepositorySource } from "@/lib/account/marketplace-workspace-policy-sources"
import { parseInternalUserId } from "@/lib/db/object-id"
import { repositorySuccess } from "@/lib/db/repositories/repository.types"
import { createEmptyProviderProfileContent } from "@/lib/domain/providers/provider-profile"
import type {
  OwnedProviderProfile,
  ProviderProfileId,
} from "@/lib/domain/providers/types"
import { createServiceGigHeadRecord } from "@/tests/unit/db/service-gig-test-fixtures"

const OWNER = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const FOREIGN_OWNER = parseInternalUserId(
  "22222222-2222-4222-8222-222222222222"
)
const PROFILE_ID =
  "33333333-3333-4333-8333-333333333333" as ProviderProfileId
const EVALUATED_AT = new Date("2026-08-20T08:00:00.000Z")

const profile: OwnedProviderProfile = Object.freeze({
  providerProfileId: PROFILE_ID,
  ownerUserId: OWNER,
  state: "draft",
  publicHandle: null,
  publicVisibility: false,
  content: createEmptyProviderProfileContent(),
  version: 1,
})

function sourceInput() {
  return Object.freeze({
    principal: Object.freeze({ userId: OWNER }),
    repositoryContext: Object.freeze({
      requestId: "request-first-private-gig",
      correlationId: "correlation-first-private-gig",
      actorUserId: OWNER,
      securityVersion: 1,
    }),
    evaluatedAt: EVALUATED_AT,
    profile,
  })
}

describe("createFirstPrivateGigRepositorySource", () => {
  it("reports no first Service when the exact owner/profile DRAFT query is empty", async () => {
    const listOwnedHeads = vi.fn().mockResolvedValue(repositorySuccess([]))
    const result = await createFirstPrivateGigRepositorySource({
      listOwnedHeads,
    }).readCurrent(sourceInput())

    expect(result).toEqual({ status: "AVAILABLE", value: { present: false } })
    expect(listOwnedHeads).toHaveBeenCalledWith(
      sourceInput().repositoryContext,
      {
        scope: { ownerUserId: OWNER, providerProfileId: PROFILE_ID },
        draftState: "DRAFT",
        limit: 1,
      }
    )
  })

  it("derives FIRST_SERVICE presence from a real qualifying DRAFT record", async () => {
    const draft = createServiceGigHeadRecord({
      ownerUserId: OWNER,
      providerProfileId: PROFILE_ID,
      draftState: "DRAFT",
    })
    const result = await createFirstPrivateGigRepositorySource({
      listOwnedHeads: vi.fn().mockResolvedValue(repositorySuccess([draft])),
    }).readCurrent(sourceInput())

    expect(result).toEqual({ status: "AVAILABLE", value: { present: true } })
    expect(draft).not.toHaveProperty("firstPrivateGigDraftPresent")
  })

  it("fails closed if a repository ever returns another owner's Service", async () => {
    const foreign = createServiceGigHeadRecord({
      ownerUserId: FOREIGN_OWNER,
      providerProfileId: PROFILE_ID,
      draftState: "DRAFT",
    })
    const result = await createFirstPrivateGigRepositorySource({
      listOwnedHeads: vi.fn().mockResolvedValue(repositorySuccess([foreign])),
    }).readCurrent(sourceInput())

    expect(result).toEqual({ status: "INVALID" })
  })

  it("fails closed if a repository ever returns another provider profile", async () => {
    const foreignProfile = createServiceGigHeadRecord({
      ownerUserId: OWNER,
      providerProfileId: "44444444-4444-4444-8444-444444444444",
      draftState: "DRAFT",
    })
    const result = await createFirstPrivateGigRepositorySource({
      listOwnedHeads: vi
        .fn()
        .mockResolvedValue(repositorySuccess([foreignProfile])),
    }).readCurrent(sourceInput())

    expect(result).toEqual({ status: "INVALID" })
  })

  it("keeps archived and other non-DRAFT Services outside the canonical predicate", async () => {
    const listOwnedHeads = vi.fn().mockResolvedValue(repositorySuccess([]))
    const result = await createFirstPrivateGigRepositorySource({
      listOwnedHeads,
    }).readCurrent(sourceInput())

    expect(result).toEqual({ status: "AVAILABLE", value: { present: false } })
    expect(listOwnedHeads.mock.calls[0]?.[1]).toMatchObject({
      draftState: "DRAFT",
    })
  })
})
