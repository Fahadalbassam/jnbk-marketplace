import { describe, expect, it } from "vitest"

import type { ServiceGigPublicCandidate } from "@/lib/db/repositories/service-gig.repository"
import { bindActivePublicationForPublicRead } from "@/lib/domain/services/gigs/public-read-eligibility"
import {
  projectServicePublicCard,
  projectServicePublicDetail,
} from "@/lib/domain/services/gigs/public-read-projection"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  SERVICE_ID,
  createServiceGigHeadRecord,
  createServicePublicationRecordV2,
} from "@/tests/unit/db/service-gig-test-fixtures"

function activeCandidate(): ServiceGigPublicCandidate {
  const publication = createServicePublicationRecordV2()
  return Object.freeze({
    serviceId: SERVICE_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    activePublicationId: PUBLICATION_ID,
    activeCategoryKey:
      publication.snapshot.snapshot.content.categoryKey ??
      publication.snapshot.snapshot.resolvedSchemaSnapshot.category.key,
    activeSkillIds: publication.snapshot.snapshot.content.selectedSkillIds,
    activeCurrencyCode: publication.snapshot.snapshot.startingPrice.currencyCode,
    activeStartingPriceMinor: BigInt(
      publication.snapshot.snapshot.startingPrice.amountMinor
    ),
    activePublishedAt: FIXED_TIME,
  })
}

describe("public Service immutable v2 projection", () => {
  it("projects only the frozen ACTIVE publication while a differing mutable draft stays private", () => {
    const publication = createServicePublicationRecordV2()
    const candidate = activeCandidate()
    const binding = bindActivePublicationForPublicRead(candidate, publication)
    expect(binding).not.toBeNull()
    if (!binding) return

    const privateHead = createServiceGigHeadRecord({
      content: {
        ...publication.snapshot.snapshot.content,
        title: "MUTABLE PRIVATE DRAFT TITLE",
        description: "MUTABLE PRIVATE DRAFT DESCRIPTION",
      },
    })
    const appOrigin = "http://localhost:3000"
    const card = projectServicePublicCard(binding, FIXED_TIME, "en", appOrigin)
    const detail = projectServicePublicDetail(
      binding,
      FIXED_TIME,
      "ar-SA",
      appOrigin
    )
    const frozen = publication.snapshot.snapshot
    const serialized = JSON.stringify({ card, detail })

    expect(card.title).toBe(frozen.content.title)
    expect(detail.description).toBe(frozen.content.description)
    expect(card.provider).toEqual({
      publicHandle: frozen.providerPublicSnapshot.publicHandle,
      displayName: frozen.providerPublicSnapshot.displayLabel,
      avatarUrl: null,
    })
    expect(detail.skillLabels).toEqual(
      frozen.resolvedSchemaSnapshot.presentation.skills
        .filter((skill) => frozen.content.selectedSkillIds.includes(skill.key))
        .map((skill) => skill.labels.ar)
    )
    expect(card.media).toEqual([])
    expect(detail.media).toEqual([])
    expect(serialized).not.toContain(privateHead.content.title)
    expect(serialized).not.toContain(privateHead.content.description)
    expect(serialized.toLowerCase()).not.toContain("providerprofileid")
    expect(serialized.toLowerCase()).not.toContain("owneruserid")
  })
})
