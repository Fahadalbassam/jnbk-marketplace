import { describe, expect, it } from "vitest"

import {
  assertServicePublicCardDtoPrivacy,
  assertServicePublicDetailDtoPrivacy,
  type ServicePublicCardV1,
  type ServicePublicDetailV1,
} from "@/lib/contracts/services/public-service-v1"

const baseCard = Object.freeze({
  serviceId: "11111111-1111-4111-8111-111111111111",
  publicationRevision: 1,
  title: "Logo design",
  summary: "Professional logo design",
  categoryKey: "graphics-design",
  skillLabels: Object.freeze(["logo-design"]),
  packageMode: "packages" as const,
  startingPrice: Object.freeze({ amount: "100.00", currency: "SAR" }),
  currency: "SAR",
  publishedAt: "2026-08-03T08:00:00.000Z",
  provider: Object.freeze({
    publicHandle: "designer-one",
    displayName: "Designer One",
    avatarUrl: null,
  }),
  media: [] as const,
  publishedRevision: 1,
}) satisfies ServicePublicCardV1

describe("public Service DTO privacy", () => {
  it("accepts a minimal safe card DTO", () => {
    expect(() => assertServicePublicCardDtoPrivacy(baseCard)).not.toThrow()
  })

  it("rejects forbidden root keys on card DTO", () => {
    const leaked = {
      ...baseCard,
      ownerUserId: "secret",
    } as ServicePublicCardV1
    expect(() => assertServicePublicCardDtoPrivacy(leaked)).toThrow(
      /ownerUserId/
    )
  })

  it("accepts governed public media descriptors and rejects internal ids", () => {
    const safeMedia = Object.freeze({
      kind: "image" as const,
      altText: "Service preview",
      deliveryUrl:
        "/api/v1/services/11111111-1111-4111-8111-111111111111/media/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA?variant=thumbnail",
    })
    expect(() =>
      assertServicePublicCardDtoPrivacy({
        ...baseCard,
        media: [safeMedia],
      })
    ).not.toThrow()

    const leaked = {
      ...baseCard,
      media: [{ kind: "image", altText: null, deliveryUrl: "/x", uploadId: "x" }],
    } as unknown as ServicePublicCardV1
    expect(() => assertServicePublicCardDtoPrivacy(leaked)).toThrow(/uploadId/)
  })

  it("accepts detail DTO extensions and rejects forbidden provider keys", () => {
    const detail = Object.freeze({
      ...baseCard,
      description: "Full description",
      packages: Object.freeze([]),
      extras: Object.freeze([]),
      metadata: Object.freeze({}),
      serviceType: null,
      deliveryMode: null,
      buyerRequirementTemplate: null,
    }) satisfies ServicePublicDetailV1
    expect(() => assertServicePublicDetailDtoPrivacy(detail)).not.toThrow()

    const leaked = {
      ...detail,
      provider: {
        ...detail.provider,
        providerProfileId: "secret",
      },
    } as unknown as ServicePublicDetailV1
    expect(() => assertServicePublicDetailDtoPrivacy(leaked)).toThrow(
      /providerProfileId/
    )
  })

  it("rejects forbidden keys nested anywhere in the public detail", () => {
    const leaked = {
      ...baseCard,
      description: "Full description",
      packages: [],
      extras: [],
      metadata: { safe: { evidence: "secret" } },
      serviceType: null,
      deliveryMode: null,
      buyerRequirementTemplate: null,
    } as unknown as ServicePublicDetailV1

    expect(() => assertServicePublicDetailDtoPrivacy(leaked)).toThrow(
      /metadata\.safe\.evidence/
    )
  })
})
