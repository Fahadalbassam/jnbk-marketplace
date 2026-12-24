import { describe, expect, it } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import type { ServiceGigPublicCandidate } from "@/lib/db/repositories/service-gig.repository"
import type { PersistedServicePublicationRecord } from "@/lib/db/repositories/service-publication-document"
import { bindActivePublicationForPublicRead } from "@/lib/domain/services/gigs/public-read-eligibility"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  SERVICE_ID,
  createServicePublicationRecordV2,
} from "@/tests/unit/db/service-gig-test-fixtures"

const OTHER_ID = "99999999-9999-4999-8999-999999999999"

const candidate: ServiceGigPublicCandidate = Object.freeze({
  serviceId: SERVICE_ID,
  ownerUserId: OWNER_ID,
  providerProfileId: PROVIDER_ID,
  activePublicationId: PUBLICATION_ID,
  activeCategoryKey: "programming-tech.website-development",
  activeSkillIds: Object.freeze(["web-development"]),
  activeCurrencyCode: "SAR",
  activeStartingPriceMinor: BigInt(10_000),
  activePublishedAt: FIXED_TIME,
})

function publicationStub(
  overrides: Partial<PersistedServicePublicationRecord> = {}
): PersistedServicePublicationRecord {
  return {
    ...createServicePublicationRecordV2(),
    ...overrides,
  } as PersistedServicePublicationRecord
}

describe("bindActivePublicationForPublicRead", () => {
  it("binds an exact valid immutable v2 ACTIVE publication", () => {
    expect(
      bindActivePublicationForPublicRead(candidate, publicationStub())
    ).toMatchObject({
      publicationId: PUBLICATION_ID,
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      dispositionState: "ACTIVE",
    })
  })

  it("returns null when the active publication is missing", () => {
    expect(bindActivePublicationForPublicRead(candidate, null)).toBeNull()
  })

  it.each([
    ["pointer mismatch", { publicationId: OTHER_ID }],
    ["service identity mismatch", { serviceId: OTHER_ID }],
    ["provider identity mismatch", { providerProfileId: OTHER_ID }],
    ["owner identity mismatch", { ownerUserId: parseInternalUserId(OTHER_ID) }],
  ] satisfies ReadonlyArray<
    readonly [string, Partial<PersistedServicePublicationRecord>]
  >)("returns null for %s", (_reason, overrides) => {
    expect(
      bindActivePublicationForPublicRead(candidate, publicationStub(overrides))
    ).toBeNull()
  })

  it("returns null when the immutable snapshot identity mismatches the envelope", () => {
    expect(
      bindActivePublicationForPublicRead(
        { ...candidate, serviceId: OTHER_ID },
        publicationStub({ serviceId: OTHER_ID })
      )
    ).toBeNull()
  })

  it("returns null when the head owner does not match the publication owner", () => {
    expect(
      bindActivePublicationForPublicRead(
        { ...candidate, ownerUserId: parseInternalUserId(OTHER_ID) },
        publicationStub()
      )
    ).toBeNull()
  })

  it.each([
    [
      "non-ACTIVE disposition",
      {
        disposition: {
          ...createServicePublicationRecordV2().disposition,
          dispositionState: "SUPERSEDED" as const,
        },
      },
    ],
    [
      "missing activation timestamp",
      {
        disposition: {
          ...createServicePublicationRecordV2().disposition,
          activatedAt: null,
        },
      },
    ],
    [
      "deleted publication retention",
      {
        retention: {
          ...createServicePublicationRecordV2().retention,
          deletionState: "deleted" as const,
          deletedAt: FIXED_TIME,
        },
      },
    ],
  ] satisfies ReadonlyArray<
    readonly [string, Partial<PersistedServicePublicationRecord>]
  >)("returns null for %s", (_reason, overrides) => {
    expect(
      bindActivePublicationForPublicRead(candidate, publicationStub(overrides))
    ).toBeNull()
  })

  it("returns null for an invalid, noncanonical, or corrupt v2 snapshot", () => {
    const publication = createServicePublicationRecordV2()
    expect(
      bindActivePublicationForPublicRead(
        candidate,
        publicationStub({
          snapshot: {
            ...publication.snapshot,
            publicationSnapshotHash: `sha256:${"0".repeat(64)}`,
          },
        })
      )
    ).toBeNull()
    expect(
      bindActivePublicationForPublicRead(
        candidate,
        publicationStub({ snapshot: {} as typeof publication.snapshot })
      )
    ).toBeNull()
  })
})
