// @vitest-environment node

import type { Db } from "mongodb"
import { describe, expect, it } from "vitest"

import { createPublicReadRepositoryContext } from "@/lib/db/repositories/public-read-context"
import { PublicServiceRepository } from "@/lib/db/repositories/public-service.repository"
import { mapServiceGigHeadToDocument } from "@/lib/db/repositories/service-gig-document"
import { mapServicePublicationV2ToDocument } from "@/lib/db/repositories/service-publication-document"
import { hashProviderAgreementContent } from "@/lib/domain/providers/provider-agreement"
import { createCompleteProviderContent } from "@/tests/unit/domain/providers/test-fixtures"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  SERVICE_ID,
  createServiceGigHeadRecord,
  createServicePublicationRecordV2,
} from "@/tests/unit/db/service-gig-test-fixtures"

const NOW = new Date("2026-09-09T12:00:00.000Z")
const agreementContent = Object.freeze({
  en: "Synthetic provider agreement",
  ar: "اتفاقية مزود تجريبية",
})
const agreementContentHash = hashProviderAgreementContent(agreementContent)

class StaticCursor {
  private limitValue: number | null = null

  constructor(private readonly values: readonly unknown[]) {}

  sort() {
    return this
  }

  hint() {
    return this
  }

  limit(value: number) {
    this.limitValue = value
    return this
  }

  async toArray() {
    return this.limitValue === null
      ? [...this.values]
      : this.values.slice(0, this.limitValue)
  }
}

function applyProjection(
  value: unknown,
  projection: Readonly<Record<string, unknown>> | undefined
): unknown {
  if (!projection || typeof value !== "object" || value === null) return value
  const source = value as Readonly<Record<string, unknown>>
  const included = Object.entries(projection)
    .filter(([, flag]) => flag === 1)
    .map(([key]) => key)
  if (included.length === 0) return value
  return Object.fromEntries(
    included.flatMap((key) =>
      Object.hasOwn(source, key) ? [[key, source[key]]] : []
    )
  )
}

function createRegressionDb(): Db {
  const publication = createServicePublicationRecordV2()
  const snapshot = publication.snapshot.snapshot
  const service = mapServiceGigHeadToDocument(
    createServiceGigHeadRecord({
      activePublicationId: PUBLICATION_ID,
      activeCategoryKey:
        snapshot.content.categoryKey ??
        snapshot.resolvedSchemaSnapshot.category.key,
      activeSkillIds: [...snapshot.content.selectedSkillIds],
      activeCurrencyCode: snapshot.startingPrice.currencyCode,
      activeStartingPriceMinor: BigInt(snapshot.startingPrice.amountMinor),
      activePublishedAt: FIXED_TIME,
      visibilityState: "ACTIVE",
      lastPublicationRevision: 1,
    })
  )
  const profile = {
    _id: PROVIDER_ID,
    userId: OWNER_ID,
    state: "active",
    publicHandle: "synthetic-studio",
    publicVisibility: true,
    ...createCompleteProviderContent(),
    categoryCodes: [...createCompleteProviderContent().categoryCodes],
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 3,
  }
  const values = new Map<string, readonly unknown[]>([
    ["services", [service]],
    ["service_publications", [mapServicePublicationV2ToDocument(publication)]],
    [
      "users",
      [
        {
          _id: OWNER_ID,
          accountState: "enabled",
          onboardingState: "completed",
          defaultLocale: "en",
          securityVersion: 1,
          version: 1,
        },
      ],
    ],
    ["provider_profiles", [profile]],
    [
      "provider_restrictions",
      [
        {
          _id: "00000000-0000-4000-8000-000000000201",
          ownerUserId: OWNER_ID,
          providerProfileId: PROVIDER_ID,
          providerActivityBlocked: false,
          publicationBlocked: false,
          publicProfileBlocked: false,
          version: 1,
        },
      ],
    ],
    [
      "capability_grants",
      ["services.provider", "service.publish"].map((capabilityCode, index) => ({
        _id: `00000000-0000-4000-8000-00000000021${index}`,
        userId: OWNER_ID,
        capabilityCode,
        scopeType: "account",
        scopeId: null,
        status: "active",
        sourceType: "test",
        sourceId: "test",
        effectiveFrom: FIXED_TIME,
        effectiveUntil: null,
        version: 1,
      })),
    ],
    [
      "phone_verification_evidence",
      [
        {
          evidenceId: "phone-evidence",
          challengeId: "phone-challenge",
          ownerUserId: OWNER_ID,
          purpose: "ACCOUNT_PRIMARY_PHONE",
          canonicalPhoneDigest: "a".repeat(64),
          phoneDigestVersion: 1,
          maskedPhone: "+9665****4567",
          source: "authentica",
          credentialBinding: {
            type: "WEB_SESSION",
            referenceDigest: "b".repeat(64),
          },
          status: "CURRENT",
          verifiedAt: FIXED_TIME,
          evidenceVersion: 1,
          version: 1,
        },
      ],
    ],
    [
      "provider_agreement_versions",
      [
        {
          _id: "provider-agreement-test-v1",
          agreementKey: "PROVIDER_AGREEMENT",
          version: "provider-agreement-test-v1",
          publicationState: "PUBLISHED",
          effectiveAt: FIXED_TIME,
          contentByLocale: agreementContent,
          contentHash: agreementContentHash,
          createdAt: FIXED_TIME,
        },
      ],
    ],
    [
      "provider_agreement_acceptances",
      [
        {
          _id: "00000000-0000-4000-8000-000000000301",
          acceptanceId: "00000000-0000-4000-8000-000000000301",
          schemaVersion: 1,
          ownerUserId: OWNER_ID,
          providerCandidateId: PROVIDER_ID,
          agreementKey: "PROVIDER_AGREEMENT",
          agreementVersion: "provider-agreement-test-v1",
          agreementContentHash,
          acceptedAt: FIXED_TIME,
          localePresented: "en",
          requestId: "regression-fixture",
          correlationId: "regression-fixture",
          networkDigest: null,
          createdAt: FIXED_TIME,
        },
      ],
    ],
  ])

  return {
    collection(name: string) {
      const documents = values.get(name) ?? []
      return {
        async findOne(
          _filter: unknown,
          options?: { projection?: Readonly<Record<string, unknown>> }
        ) {
          const document = documents[0]
          return document === undefined
            ? null
            : applyProjection(document, options?.projection)
        },
        find(
          _filter: unknown,
          options?: { projection?: Readonly<Record<string, unknown>> }
        ) {
          return new StaticCursor(
            documents.map((document) =>
              applyProjection(document, options?.projection)
            )
          )
        },
      }
    },
  } as unknown as Db
}

describe("public Service Agreement eligibility regression", () => {
  it("returns list and detail through the real repository with an anonymous public context", async () => {
    const publicInput = Object.freeze({
      requestId: "public-agreement-regression",
      correlationId: "public-agreement-regression",
    })
    const anonymous = createPublicReadRepositoryContext(publicInput)
    expect(anonymous.actorUserId).not.toBe(OWNER_ID)

    const repository = new PublicServiceRepository({ db: createRegressionDb() })
    const list = await repository.listEligibleCandidates(
      publicInput,
      {
        query: {
          locale: "en",
          mode: "newest",
          cursor: null,
          limit: 1,
        },
      },
      NOW
    )
    const detail = await repository.findEligibleDetailByServiceId(
      publicInput,
      SERVICE_ID,
      NOW
    )

    expect(list).toMatchObject({
      ok: true,
      value: { items: [{ binding: { serviceId: SERVICE_ID } }] },
    })
    expect(detail).toMatchObject({
      ok: true,
      value: { binding: { serviceId: SERVICE_ID } },
    })
  })
})
