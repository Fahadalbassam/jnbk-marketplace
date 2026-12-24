import { describe, expect, it } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import {
  deriveServiceMediaParentAuthority,
  deriveServiceMediaParentAuthorityDigest,
  resolveServiceMediaParent,
  SERVICE_MEDIA_PARENT_GENERATION,
  serviceMediaParentAuthorityMatches,
} from "@/lib/uploads/service-media-parent-authority"
import {
  OWNER_ID,
  PROVIDER_ID,
  SERVICE_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"

const CREATE_DIGEST = "a".repeat(64)
const OTHER_CREATE_DIGEST = "b".repeat(64)

function authorityInput(
  overrides: Partial<{
    serviceId: string
    ownerUserId: typeof OWNER_ID
    providerProfileId: string
    createIdempotencyKeyDigest: string
  }> = {}
) {
  return Object.freeze({
    serviceId: SERVICE_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    createIdempotencyKeyDigest: CREATE_DIGEST,
    ...overrides,
  })
}

describe("service media stable parent authority", () => {
  it("derives generation-1 authority from immutable Service creation identity", () => {
    const authority = deriveServiceMediaParentAuthority(authorityInput())
    expect(authority.parentVersion).toBe(SERVICE_MEDIA_PARENT_GENERATION)
    expect(authority.authorityDigest).toMatch(/^[0-9a-f]{64}$/u)
    expect(deriveServiceMediaParentAuthorityDigest(authorityInput())).toBe(
      authority.authorityDigest
    )
  })

  it("keeps the same parent authority across ordinary Service head edits", () => {
    const baseline = deriveServiceMediaParentAuthority(authorityInput())
    const afterOrdinaryEdit = deriveServiceMediaParentAuthority(
      authorityInput({ providerProfileId: PROVIDER_ID })
    )
    expect(afterOrdinaryEdit).toEqual(baseline)
    expect(
      serviceMediaParentAuthorityMatches(baseline, {
        parentVersion: SERVICE_MEDIA_PARENT_GENERATION,
        parentAuthorityDigest: baseline.authorityDigest,
      })
    ).toBe(true)
  })

  it("invalidates parent authority when immutable creation identity changes", () => {
    const baseline = deriveServiceMediaParentAuthority(authorityInput())
    const changedDigest = deriveServiceMediaParentAuthority(
      authorityInput({ createIdempotencyKeyDigest: OTHER_CREATE_DIGEST })
    )
    const otherOwner = deriveServiceMediaParentAuthority(
      authorityInput({
        ownerUserId: parseInternalUserId(
          "99999999-9999-4999-8999-999999999999"
        ),
      })
    )
    expect(changedDigest.authorityDigest).not.toBe(baseline.authorityDigest)
    expect(otherOwner.authorityDigest).not.toBe(baseline.authorityDigest)
    expect(
      serviceMediaParentAuthorityMatches(baseline, {
        parentVersion: changedDigest.parentVersion,
        parentAuthorityDigest: changedDigest.authorityDigest,
      })
    ).toBe(false)
  })

  it("resolves an owner-bound service_gig parent without using Service.version", () => {
    const resolved = resolveServiceMediaParent({
      ...authorityInput(),
      actorUserId: OWNER_ID,
    })
    expect(resolved).toMatchObject({
      purpose: "service_media",
      parentType: "service_gig",
      parentId: SERVICE_ID,
      parentVersion: SERVICE_MEDIA_PARENT_GENERATION,
      relationship: "OWNER",
      ownerUserId: OWNER_ID,
      actorUserId: OWNER_ID,
    })
    expect(resolved.authorityDigest).toBe(
      deriveServiceMediaParentAuthority(authorityInput()).authorityDigest
    )
  })

  it("rejects malformed stable identity inputs", () => {
    expect(() =>
      deriveServiceMediaParentAuthorityDigest(
        authorityInput({ serviceId: "not-a-uuid" })
      )
    ).toThrow(/invalid/u)
    expect(() =>
      deriveServiceMediaParentAuthorityDigest(
        authorityInput({ createIdempotencyKeyDigest: "short" })
      )
    ).toThrow(/invalid/u)
  })
})
