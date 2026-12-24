import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import type { ProviderAgreementVersionDocument } from "@/lib/db/repositories/provider-agreement-version-document"
import { hashProviderAgreementContent } from "@/lib/domain/providers/provider-agreement"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000101")
const CONTEXT = {
  requestId: "provider-agreement-repository-test",
  correlationId: "provider-agreement-repository-test",
  actorUserId: OWNER,
  securityVersion: 1,
}
const NOW = new Date("2026-08-24T15:30:00.000Z")

function document(
  version: string,
  effectiveAt: Date,
  id = `agreement-${version}`
): ProviderAgreementVersionDocument {
  const contentByLocale = {
    en: `Provider agreement ${version}`,
    ar: `اتفاقية مقدم الخدمة ${version}`,
  }
  return {
    _id: id,
    agreementKey: "PROVIDER_AGREEMENT",
    version,
    publicationState: "PUBLISHED",
    effectiveAt,
    contentByLocale,
    contentHash: hashProviderAgreementContent(contentByLocale),
    createdAt: NOW,
  }
}

function repositoryWith(values: readonly ProviderAgreementVersionDocument[]) {
  const cursor = {
    limit: vi.fn(() => cursor),
    toArray: vi.fn(async () => [...values]),
  }
  const collection = {
    find: vi.fn(() => cursor),
  }
  const db = {
    collection: vi.fn(() => collection),
  } as unknown as Db
  return {
    repository: new ProviderAgreementVersionRepository({ db }),
    collection,
    cursor,
  }
}

describe("ProviderAgreementVersionRepository current resolution", () => {
  it("fails closed when the highest eligible effective time is tied", async () => {
    const result = await repositoryWith([
      document("2.0.0", NOW, "agreement-newer"),
      document("1.0.0", NOW, "agreement-older"),
    ]).repository.findCurrent(CONTEXT, "PROVIDER_AGREEMENT", NOW)

    expect(result).toEqual({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "Provider agreement current authority is ambiguous",
    })
  })

  it("ignores an older tied historical instant below a unique current instant", async () => {
    const current = NOW
    const older = new Date("2026-08-23T15:30:00.000Z")
    const result = await repositoryWith([
      document("2.0.0", current),
      document("1.1.0", older, "agreement-old-a"),
      document("1.0.0", older, "agreement-old-b"),
    ]).repository.findCurrent(CONTEXT, "PROVIDER_AGREEMENT", NOW)

    expect(result).toMatchObject({ ok: true, value: { version: "2.0.0" } })
  })

  it("returns no current version when no eligible document exists", async () => {
    const result = await repositoryWith([]).repository.findCurrent(
      CONTEXT,
      "PROVIDER_AGREEMENT",
      NOW
    )

    expect(result).toEqual({ ok: true, value: null })
  })
})
