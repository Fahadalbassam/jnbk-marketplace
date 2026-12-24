import { describe, expect, it } from "vitest"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import {
  CAPABILITY_GRANT_ACTIVE_SOURCE_INDEX,
  CAPABILITY_GRANT_EFFECTIVE_INDEX,
} from "@/lib/db/repositories/capability-grant.repository"
import {
  PROVIDER_PROFILE_OWNER_LOOKUP_INDEX,
  PROVIDER_PROFILE_PUBLIC_CATEGORY_INDEX,
  PROVIDER_PROFILE_PUBLIC_HANDLE_INDEX,
} from "@/lib/db/repositories/provider-profile.repository"
import {
  ROLE_ASSIGNMENT_ACTIVE_INDEX,
  ROLE_ASSIGNMENT_EFFECTIVE_INDEX,
} from "@/lib/db/repositories/role-assignment.repository"
import {
  PROVIDER_AGREEMENT_ACCEPTANCE_EXACT_LOOKUP_INDEX,
  PROVIDER_AGREEMENT_ACCEPTANCE_ID_INDEX,
  PROVIDER_AGREEMENT_ACCEPTANCE_OWNER_VERSION_INDEX,
} from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import {
  PROVIDER_AGREEMENT_VERSION_CURRENT_INDEX,
  PROVIDER_AGREEMENT_VERSION_KEY_VERSION_INDEX,
} from "@/lib/db/repositories/provider-agreement-version.repository"

const providerIndexNames = [
  PROVIDER_PROFILE_OWNER_LOOKUP_INDEX,
  PROVIDER_PROFILE_PUBLIC_HANDLE_INDEX,
  PROVIDER_PROFILE_PUBLIC_CATEGORY_INDEX,
  CAPABILITY_GRANT_EFFECTIVE_INDEX,
  CAPABILITY_GRANT_ACTIVE_SOURCE_INDEX,
  ROLE_ASSIGNMENT_EFFECTIVE_INDEX,
  ROLE_ASSIGNMENT_ACTIVE_INDEX,
  PROVIDER_AGREEMENT_VERSION_KEY_VERSION_INDEX,
  PROVIDER_AGREEMENT_VERSION_CURRENT_INDEX,
  PROVIDER_AGREEMENT_ACCEPTANCE_ID_INDEX,
  PROVIDER_AGREEMENT_ACCEPTANCE_OWNER_VERSION_INDEX,
  PROVIDER_AGREEMENT_ACCEPTANCE_EXACT_LOOKUP_INDEX,
]

describe("provider index manifest contract", () => {
  it("registers provider profile and grant indexes used by repositories", () => {
    const manifestByName = new Map(
      INDEX_MANIFEST.map((definition) => [definition.name, definition])
    )

    for (const name of providerIndexNames) {
      expect(manifestByName.has(name)).toBe(true)
    }

    expect(manifestByName.get(PROVIDER_PROFILE_OWNER_LOOKUP_INDEX)).toEqual(
      expect.objectContaining({
        collection: "provider_profiles",
        keys: { userId: 1 },
        unique: true,
      })
    )

    expect(manifestByName.get(PROVIDER_PROFILE_PUBLIC_HANDLE_INDEX)).toEqual(
      expect.objectContaining({
        collection: "provider_profiles",
        keys: { publicHandle: 1 },
        unique: true,
        partialFilterExpression: { publicHandle: { $type: "string" } },
      })
    )

    expect(manifestByName.get(PROVIDER_PROFILE_PUBLIC_CATEGORY_INDEX)).toEqual(
      expect.objectContaining({
        collection: "provider_profiles",
        keys: {
          state: 1,
          categoryCodes: 1,
          updatedAt: -1,
          _id: 1,
        },
      })
    )

    expect(
      manifestByName.get(PROVIDER_AGREEMENT_VERSION_KEY_VERSION_INDEX)
    ).toEqual(
      expect.objectContaining({
        collection: "provider_agreement_versions",
        keys: { agreementKey: 1, version: 1 },
        unique: true,
      })
    )

    expect(
      manifestByName.get(PROVIDER_AGREEMENT_VERSION_CURRENT_INDEX)
    ).toEqual(
      expect.objectContaining({
        collection: "provider_agreement_versions",
        keys: {
          agreementKey: 1,
          publicationState: 1,
          effectiveAt: -1,
          version: -1,
          _id: -1,
        },
      })
    )

    expect(manifestByName.get(PROVIDER_AGREEMENT_ACCEPTANCE_ID_INDEX)).toEqual(
      expect.objectContaining({
        collection: "provider_agreement_acceptances",
        keys: { acceptanceId: 1 },
        unique: true,
      })
    )

    expect(
      manifestByName.get(PROVIDER_AGREEMENT_ACCEPTANCE_OWNER_VERSION_INDEX)
    ).toEqual(
      expect.objectContaining({
        collection: "provider_agreement_acceptances",
        keys: {
          ownerUserId: 1,
          providerCandidateId: 1,
          agreementKey: 1,
          agreementVersion: 1,
        },
        unique: true,
      })
    )

    expect(
      manifestByName.get(PROVIDER_AGREEMENT_ACCEPTANCE_EXACT_LOOKUP_INDEX)
    ).toEqual(
      expect.objectContaining({
        collection: "provider_agreement_acceptances",
        keys: {
          ownerUserId: 1,
          providerCandidateId: 1,
          agreementKey: 1,
          agreementVersion: 1,
          agreementContentHash: 1,
        },
      })
    )
  })
})
