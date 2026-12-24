import { beforeAll, describe, expect, it, vi } from "vitest"

import type { ProviderAgreementVersionDocument } from "@/lib/db/repositories/provider-agreement-version-document"
import { repositorySuccess } from "@/lib/db/repositories/repository.types"
import {
  buildProviderAgreementV1Authority,
  canonicalizeProviderAgreementContent,
  canonicalizeProviderAgreementText,
  createProviderAgreementV1Document,
  isProviderAgreementV1RuntimeIndexProven,
  loadProviderAgreementV1Authority,
  P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT,
  P2B_PROVIDER_AGREEMENT_V1_RUNTIME_INDEX_PRECONDITION_NOT_PROVEN,
  P2B_PROVIDER_AGREEMENT_V1_SAME_EFFECTIVE_TIME_CONFLICT,
  PROVIDER_AGREEMENT_V1_EXPECTED_CONTENT_HASH,
  PROVIDER_AGREEMENT_V1_OLD_LEGAL_CONTACT,
  registerProviderAgreementV1,
  type ProviderAgreementV1CanonicalContent,
  type ProviderAgreementV1RegistrationStore,
} from "@/lib/providers/agreement/registration"
import { hashProviderAgreementContent } from "@/lib/domain/providers/provider-agreement"

const UNIQUE_INDEX = {
  name: "uq_provider_agreement_versions_key_version",
  key: { agreementKey: 1, version: 1 },
  unique: true,
} as const

let authority: Awaited<ReturnType<typeof loadProviderAgreementV1Authority>>

beforeAll(async () => {
  authority = await loadProviderAgreementV1Authority()
})

function canonicalAuthorityContent(): ProviderAgreementV1CanonicalContent {
  const { en, ar } = authority.contentByLocale
  if (typeof en !== "string" || typeof ar !== "string") {
    throw new Error("Test authority content is incomplete")
  }
  return { en, ar }
}

function store(
  overrides: Partial<{
    indexes: readonly (typeof UNIQUE_INDEX)[]
    byKeyVersion: readonly ProviderAgreementVersionDocument[]
    byEffectiveAt: readonly ProviderAgreementVersionDocument[]
  }> = {}
): ProviderAgreementV1RegistrationStore & {
  create: ReturnType<typeof vi.fn>
} {
  const create = vi.fn(async (document: ProviderAgreementVersionDocument) =>
    repositorySuccess(document)
  )

  return {
    listVersionIndexes: vi.fn(async () => overrides.indexes ?? [UNIQUE_INDEX]),
    findByAgreementKeyVersion: vi.fn(async () =>
      repositorySuccess(overrides.byKeyVersion ?? [])
    ),
    findByEffectiveAt: vi.fn(async () =>
      repositorySuccess(overrides.byEffectiveAt ?? [])
    ),
    create,
  }
}

function alteredExistingDocument(
  contentByLocale: ProviderAgreementV1CanonicalContent,
  createdAt: Date
) {
  const alteredContent = Object.freeze({
    en: contentByLocale.en.replace(
      "The Provider supplies Services independently.",
      "The Provider supplies Services independently, subject to the Agreement."
    ),
    ar: contentByLocale.ar,
  })

  return createProviderAgreementV1Document(
    Object.freeze({
      agreementKey: authority.agreementKey,
      version: authority.version,
      publicationState: authority.publicationState,
      effectiveAt: authority.effectiveAt,
      contentByLocale: alteredContent,
      contentHash: hashProviderAgreementContent(alteredContent),
    }),
    createdAt
  )
}

describe("P2B Provider Agreement v1 canonical authority", () => {
  it("loads the exact bilingual owner-approved sources and final mailbox override", () => {
    expect(authority.agreementKey).toBe("PROVIDER_AGREEMENT")
    expect(authority.version).toBe("1.0.0")
    expect(authority.publicationState).toBe("PUBLISHED")
    expect(authority.effectiveAt.toISOString()).toBe("2026-08-24T15:30:00.000Z")
    expect(authority.contentByLocale.en).toContain(
      "Operator: Fahad Adeeb albassam"
    )
    expect(authority.contentByLocale.ar).toContain("المشغل: فهد اديب البسام")
    expect(authority.contentByLocale.en).toContain("contact@jnbk.sa")
    expect(authority.contentByLocale.ar).toContain("contact@jnbk.sa")
    expect(authority.contentByLocale.en).toContain("support@jnbk.sa")
    expect(authority.contentByLocale.ar).toContain("support@jnbk.sa")
    expect(authority.contentByLocale.en).not.toContain(
      PROVIDER_AGREEMENT_V1_OLD_LEGAL_CONTACT
    )
    expect(authority.contentByLocale.ar).not.toContain(
      PROVIDER_AGREEMENT_V1_OLD_LEGAL_CONTACT
    )
    expect(hashProviderAgreementContent(authority.contentByLocale)).toBe(
      authority.contentHash
    )
    expect(authority.contentHash).toBe(PROVIDER_AGREEMENT_V1_EXPECTED_CONTENT_HASH)
    expect(authority.contentByLocale.en).toMatch(/46\. Mandatory Rights/u)
    expect(authority.contentByLocale.ar).toMatch(/46\. حفظ الحقوق/u)
  })

  it("canonicalizes one BOM, NFC, CRLF, and lone CR without trimming content", () => {
    expect(
      canonicalizeProviderAgreementText("\uFEFFe\u0301\r\nline\rline\n")
    ).toBe("é\nline\nline\n")
  })

  it("requires both locales and keeps canonical locale keys deterministic", () => {
    expect(() =>
      canonicalizeProviderAgreementContent({ en: "English" })
    ).toThrow("en and ar")
    expect(() =>
      canonicalizeProviderAgreementContent({ ar: "العربية" })
    ).toThrow("en and ar")

    const canonical = canonicalizeProviderAgreementContent({
      ar: "العربية",
      en: "English",
    })
    expect(Object.keys(canonical)).toEqual(["en", "ar"])
  })

  it("changes the backend hash when one canonical byte changes", () => {
    const content = canonicalAuthorityContent()
    const altered = {
      ...content,
      en: content.en.replace(
        "JNBK PROVIDER AGREEMENT",
        "JNBK PROVIDER AGREEMENT!"
      ),
    }
    expect(hashProviderAgreementContent(altered)).not.toBe(
      authority.contentHash
    )
  })

  it("rejects one-byte English drift against the owner-approved content hash", () => {
    const content = canonicalAuthorityContent()
    expect(() =>
      buildProviderAgreementV1Authority({
        en: content.en.replace("46. Mandatory Rights", "46. Mandatory RightX"),
        ar: content.ar,
      })
    ).toThrow("owner-approved authority")
  })

  it("rejects one-byte Arabic drift against the owner-approved content hash", () => {
    const content = canonicalAuthorityContent()
    expect(() =>
      buildProviderAgreementV1Authority({
        en: content.en,
        ar: content.ar.replace("46. حفظ الحقوق", "46. حفظ الحقوX"),
      })
    ).toThrow("owner-approved authority")
  })

  it("proves the manifest unique key/version index or a reviewed equivalent", () => {
    expect(isProviderAgreementV1RuntimeIndexProven([UNIQUE_INDEX])).toBe(true)
    expect(
      isProviderAgreementV1RuntimeIndexProven([
        {
          key: { agreementKey: 1, version: 1 },
          name: "reviewed_equivalent",
          unique: true,
        },
      ])
    ).toBe(true)
    expect(
      isProviderAgreementV1RuntimeIndexProven([
        { key: { agreementKey: 1, version: 1 }, name: "not_unique" },
      ])
    ).toBe(false)
    expect(
      isProviderAgreementV1RuntimeIndexProven([
        {
          key: { version: 1, agreementKey: 1 },
          name: "wrong_key_order",
          unique: true,
        },
      ])
    ).toBe(false)
    expect(
      isProviderAgreementV1RuntimeIndexProven([
        {
          key: { agreementKey: 1, version: 1, publicationState: 1 },
          name: "extra_key",
          unique: true,
        },
      ])
    ).toBe(false)
    expect(
      isProviderAgreementV1RuntimeIndexProven([
        {
          key: { agreementKey: 1, version: 1 },
          name: "partial_unique",
          unique: true,
          partialFilterExpression: { agreementKey: { $type: "string" } },
        },
      ])
    ).toBe(false)
    expect(
      isProviderAgreementV1RuntimeIndexProven([
        {
          key: { agreementKey: 1, version: 1 },
          name: "sparse_unique",
          unique: true,
          sparse: true,
        },
      ])
    ).toBe(false)
    expect(
      isProviderAgreementV1RuntimeIndexProven([
        {
          key: { agreementKey: 1, version: 1 },
          name: "collation_unique",
          unique: true,
          collation: { locale: "en", strength: 2 },
        },
      ])
    ).toBe(false)
  })
})

describe("P2B Provider Agreement v1 guarded registration", () => {
  it("defaults the empty database path to a no-write dry run", async () => {
    const target = store()
    const result = await registerProviderAgreementV1({
      mode: "dry-run",
      authority,
      store: target,
    })

    expect(result).toMatchObject({
      ok: true,
      status: "DRY_RUN",
      agreementKey: "PROVIDER_AGREEMENT",
      version: "1.0.0",
      effectiveAt: "2026-08-24T15:30:00.000Z",
      wouldInsert: true,
      runtimeIndexPreconditionProven: true,
      dbMutationPerformed: false,
    })
    expect(target.create).not.toHaveBeenCalled()
  })

  it("appends once in apply mode with a deterministic identity and server time", async () => {
    const target = store()
    const result = await registerProviderAgreementV1({
      mode: "apply",
      authority,
      store: target,
      now: () => new Date("2026-08-24T15:31:00.000Z"),
    })

    expect(result).toMatchObject({
      ok: true,
      status: "APPLIED",
      dbMutationPerformed: true,
    })
    expect(target.create).toHaveBeenCalledTimes(1)
    expect(target.create.mock.calls[0][0]).toMatchObject({
      _id: `provider-agreement-1.0.0-${authority.contentHash}`,
      createdAt: new Date("2026-08-24T15:31:00.000Z"),
    })
  })

  it("returns a safe already-registered result for an exact replay", async () => {
    const existing = createProviderAgreementV1Document(
      authority,
      new Date("2026-08-24T15:31:00.000Z")
    )
    const target = store({
      byKeyVersion: [existing],
      byEffectiveAt: [existing],
    })
    const result = await registerProviderAgreementV1({
      mode: "apply",
      authority,
      store: target,
    })

    expect(result).toMatchObject({
      ok: true,
      status: "ALREADY_REGISTERED",
      existingState: "EXACT",
      dbMutationPerformed: false,
    })
    expect(target.create).not.toHaveBeenCalled()
  })

  it("fails closed for same key/version content drift", async () => {
    const existing = alteredExistingDocument(
      canonicalAuthorityContent(),
      new Date("2026-08-24T15:31:00.000Z")
    )
    const target = store({ byKeyVersion: [existing] })
    const result = await registerProviderAgreementV1({
      mode: "apply",
      authority,
      store: target,
    })

    expect(result).toMatchObject({
      ok: false,
      status: "REFUSED",
      code: P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT,
      existingState: "CONFLICT",
      dbMutationPerformed: false,
    })
    expect(target.create).not.toHaveBeenCalled()
  })

  it("fails closed when another version occupies the exact effective instant", async () => {
    const conflicting = Object.freeze({
      ...authority,
      version: "2.0.0",
    })
    const otherVersion = createProviderAgreementV1Document(
      conflicting,
      new Date("2026-08-24T15:31:00.000Z")
    )
    const target = store({ byEffectiveAt: [otherVersion] })
    const result = await registerProviderAgreementV1({
      mode: "dry-run",
      authority,
      store: target,
    })

    expect(result).toMatchObject({
      ok: false,
      status: "REFUSED",
      code: P2B_PROVIDER_AGREEMENT_V1_SAME_EFFECTIVE_TIME_CONFLICT,
      existingState: "SAME_EFFECTIVE_TIME_CONFLICT",
    })
    expect(target.create).not.toHaveBeenCalled()
  })

  it("stops before any read or write when runtime uniqueness is not proven", async () => {
    const target = store({ indexes: [] })
    const result = await registerProviderAgreementV1({
      mode: "apply",
      authority,
      store: target,
    })

    expect(result).toMatchObject({
      ok: false,
      status: "REFUSED",
      code: P2B_PROVIDER_AGREEMENT_V1_RUNTIME_INDEX_PRECONDITION_NOT_PROVEN,
      dbMutationPerformed: false,
    })
    expect(target.findByAgreementKeyVersion).not.toHaveBeenCalled()
    expect(target.create).not.toHaveBeenCalled()
  })
})
