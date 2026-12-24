import { readFileSync } from "node:fs"
import path from "node:path"
import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { normalizeProviderProfileContentPatch } from "@/lib/db/repositories/provider-profile-document"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_PROFILE_ID,
} from "@/tests/unit/domain/providers/test-fixtures"
import {
  buildGovernedProviderProfilePatch,
  SUPPORTED_PROVIDER_DELIVERY_MODES,
  SUPPORTED_PROVIDER_TYPES,
  validateProviderLanguages,
  validateProviderSkills,
  validateProviderWorkFocus,
} from "@/lib/providers/governed-input"
import {
  isValidProviderLanguageCode,
  listProviderLanguages,
  PROVIDER_LANGUAGE_RELEASE_ID,
  resolveProviderLanguage,
} from "@/lib/taxonomy/provider-languages"
import {
  isEnabledProviderWorkFocusLeaf,
  isProviderSkillApplicableToWorkFocus,
  isPublishedProviderSkillId,
  listProviderWorkFocusLeaves,
  resolveProviderSkillOption,
} from "@/lib/taxonomy/provider-work-focus"
import { resolveServiceBrowseReleaseSet } from "@/lib/taxonomy/data/service-browse-release-set-resolver"

const REPO_ROOT = process.cwd()

const ENABLED_LEAF = "business.business-plans"
const SECOND_ENABLED_LEAF = "business.market-research"
const COMING_SOON_LEAF = "admin-customer-support.data-entry"
const ROOT_CATEGORY = "admin-customer-support"
const GROUP_CATEGORY = "admin-customer-support.customer-support"

const APPLICABLE_SKILL = "skill.financial-forecasting"
const SECOND_APPLICABLE_SKILL = "skill.swot-analysis"
const UNRELATED_SKILL = "skill.2d-animation"

const EXPECTED_LANGUAGES = [
  { code: "ar", en: "Arabic", ar: "العربية" },
  { code: "en", en: "English", ar: "الإنجليزية" },
  { code: "fa", en: "Persian", ar: "الفارسية" },
  { code: "ur", en: "Urdu", ar: "الأردية" },
  { code: "hi", en: "Hindi", ar: "الهندية" },
  { code: "bn", en: "Bengali", ar: "البنغالية" },
  { code: "id", en: "Indonesian", ar: "الإندونيسية" },
  { code: "fr", en: "French", ar: "الفرنسية" },
  { code: "de", en: "German", ar: "الألمانية" },
  { code: "es", en: "Spanish", ar: "الإسبانية" },
  { code: "it", en: "Italian", ar: "الإيطالية" },
  { code: "tr", en: "Turkish", ar: "التركية" },
  { code: "zh", en: "Chinese", ar: "الصينية" },
  { code: "ja", en: "Japanese", ar: "اليابانية" },
  { code: "ko", en: "Korean", ar: "الكورية" },
] as const

function governedInput(overrides: Record<string, unknown> = {}) {
  return {
    providerType: "individual",
    categoryKeys: [ENABLED_LEAF],
    deliveryMode: "remote",
    skillIds: [APPLICABLE_SKILL],
    languageCodes: ["ar", "en"],
    ...overrides,
  }
}

describe("provider language runtime authority", () => {
  it("publishes exactly the 15 reviewed ISO-639-1 codes without duplicates", () => {
    const options = listProviderLanguages("en")
    expect(options).toHaveLength(15)
    const codes = options.map((option) => option.code)
    expect(new Set(codes).size).toBe(15)
    expect(codes).toEqual(EXPECTED_LANGUAGES.map((entry) => entry.code))
    for (const code of codes) {
      expect(code).toMatch(/^[a-z]{2}$/)
    }
  })

  it.each(EXPECTED_LANGUAGES)(
    "resolves $code with the reviewed English and Arabic labels",
    (entry) => {
      expect(resolveProviderLanguage(entry.code, "en")).toEqual({
        code: entry.code,
        label: entry.en,
      })
      expect(resolveProviderLanguage(entry.code, "ar")).toEqual({
        code: entry.code,
        label: entry.ar,
      })
    }
  )

  it("fails closed on unknown, malformed, and non-string language codes", () => {
    for (const candidate of ["xx", "EN", "en-US", "", " ar", "arabic"]) {
      expect(isValidProviderLanguageCode(candidate)).toBe(false)
      expect(() => resolveProviderLanguage(candidate, "en")).toThrow(TypeError)
    }
    for (const candidate of [null, undefined, 7, {}, ["en"]]) {
      expect(isValidProviderLanguageCode(candidate)).toBe(false)
      expect(() => resolveProviderLanguage(candidate, "en")).toThrow(TypeError)
    }
  })

  it("serves a published release and never imports a candidate artifact at runtime", () => {
    expect(PROVIDER_LANGUAGE_RELEASE_ID).toBe(
      "service-provider-languages-published-2026-08-18"
    )
    const source = readFileSync(
      path.join(REPO_ROOT, "lib/taxonomy/provider-languages.ts"),
      "utf8"
    )
    expect(source).not.toMatch(/candidate/i)
    expect(source).toContain(
      "service-provider-languages-published-2026-08-18.json"
    )
  })

  it("returns frozen option objects that callers cannot mutate", () => {
    const [first] = listProviderLanguages("en")
    expect(Object.isFrozen(first)).toBe(true)
    expect(() => {
      ;(first as { label: string }).label = "forged"
    }).toThrow(TypeError)
  })
})

describe("provider work focus authority", () => {
  it("exposes exactly the 35 published ENABLED launch leaves", () => {
    const leaves = listProviderWorkFocusLeaves("en")
    expect(leaves).toHaveLength(35)
    expect(new Set(leaves.map((leaf) => leaf.categoryKey)).size).toBe(35)
    for (const leaf of leaves) {
      expect(leaf.label.trim().length).toBeGreaterThan(0)
      expect(leaf.label).not.toBe(leaf.categoryKey)
    }
  })

  it("only admits leaves the published availability overlay marks ENABLED", () => {
    const releaseSet = resolveServiceBrowseReleaseSet("published-only")
    const enabledKeys = new Set(
      releaseSet.availability.entries
        .filter(
          (entry) => entry.proposedState === "ENABLED" && entry.selectableUnderState
        )
        .map((entry) => entry.categoryKey)
    )
    const authorityKeys = new Set(
      listProviderWorkFocusLeaves("en").map((leaf) => leaf.categoryKey)
    )
    expect(authorityKeys).toEqual(enabledKeys)

    const comingSoonKeys = releaseSet.availability.entries
      .filter((entry) => entry.proposedState === "COMING_SOON")
      .map((entry) => entry.categoryKey)
    expect(comingSoonKeys).toHaveLength(101)
    for (const key of comingSoonKeys) {
      expect(isEnabledProviderWorkFocusLeaf(key)).toBe(false)
    }
  })

  it("rejects root, group, unknown, and non-string work focus keys", () => {
    expect(isEnabledProviderWorkFocusLeaf(ENABLED_LEAF)).toBe(true)
    expect(isEnabledProviderWorkFocusLeaf(COMING_SOON_LEAF)).toBe(false)
    expect(isEnabledProviderWorkFocusLeaf(ROOT_CATEGORY)).toBe(false)
    expect(isEnabledProviderWorkFocusLeaf(GROUP_CATEGORY)).toBe(false)
    expect(isEnabledProviderWorkFocusLeaf("business.does-not-exist")).toBe(false)
    expect(isEnabledProviderWorkFocusLeaf(null)).toBe(false)
    expect(isEnabledProviderWorkFocusLeaf(42)).toBe(false)
  })
})

describe("provider skill authority", () => {
  it("resolves only active published taxonomy skills", () => {
    const releaseSet = resolveServiceBrowseReleaseSet("published-only")
    const expected = new Set(
      releaseSet.taxonomy.skills
        .filter((skill) => skill.isActive && skill.status === "published")
        .map((skill) => skill.id)
    )
    expect(expected.size).toBe(278)
    for (const skill of releaseSet.taxonomy.skills) {
      expect(isPublishedProviderSkillId(skill.id)).toBe(expected.has(skill.id))
    }
  })

  it("resolves a localized label instead of exposing the raw canonical id", () => {
    const option = resolveProviderSkillOption(APPLICABLE_SKILL, "en")
    expect(option.skillId).toBe(APPLICABLE_SKILL)
    expect(option.label).not.toBe(APPLICABLE_SKILL)
    expect(option.label.trim().length).toBeGreaterThan(0)
    expect(resolveProviderSkillOption(APPLICABLE_SKILL, "ar").label).not.toBe(
      option.label
    )
  })

  it("fails closed on unknown, free-text, and non-string skill ids", () => {
    for (const candidate of [
      "skill.not-published",
      "Financial Forecasting",
      "financial-forecasting",
      "",
      null,
      undefined,
      { skillId: APPLICABLE_SKILL },
    ]) {
      expect(isPublishedProviderSkillId(candidate)).toBe(false)
      expect(() => resolveProviderSkillOption(candidate, "en")).toThrow(TypeError)
    }
  })

  it("scopes skill applicability to the selected work focus", () => {
    expect(
      isProviderSkillApplicableToWorkFocus(APPLICABLE_SKILL, [ENABLED_LEAF])
    ).toBe(true)
    expect(
      isProviderSkillApplicableToWorkFocus(UNRELATED_SKILL, [ENABLED_LEAF])
    ).toBe(false)
    expect(isProviderSkillApplicableToWorkFocus(APPLICABLE_SKILL, [])).toBe(false)
    expect(
      isProviderSkillApplicableToWorkFocus("skill.not-published", [ENABLED_LEAF])
    ).toBe(false)
  })
})

describe("governed provider work focus validation", () => {
  it("accepts a published ENABLED leaf with remote delivery", () => {
    const result = validateProviderWorkFocus({
      providerType: "individual",
      categoryKeys: [ENABLED_LEAF, SECOND_ENABLED_LEAF],
      deliveryMode: "remote",
    })
    expect(result).toEqual({
      ok: true,
      value: {
        providerType: "individual",
        categoryCodes: [ENABLED_LEAF, SECOND_ENABLED_LEAF],
        deliveryMode: "remote",
      },
    })
  })

  it.each([COMING_SOON_LEAF, ROOT_CATEGORY, GROUP_CATEGORY, "business.unknown", 5])(
    "rejects non-enabled work focus key %s",
    (candidate) => {
      const result = validateProviderWorkFocus({
        providerType: "individual",
        categoryKeys: [candidate],
        deliveryMode: "remote",
      })
      expect(result).toEqual({ ok: false, rejection: "WORK_FOCUS_NOT_ENABLED" })
    }
  )

  it("keeps provider v1 remote-first", () => {
    expect(SUPPORTED_PROVIDER_DELIVERY_MODES).toEqual(["remote"])
    for (const deliveryMode of ["on_site", "hybrid", "onsite", "", null]) {
      expect(
        validateProviderWorkFocus({
          providerType: "individual",
          categoryKeys: [ENABLED_LEAF],
          deliveryMode,
        })
      ).toEqual({ ok: false, rejection: "DELIVERY_MODE_NOT_SUPPORTED" })
    }
  })

  it("accepts only the individual and business provider types", () => {
    expect(SUPPORTED_PROVIDER_TYPES).toEqual(["individual", "business"])
    for (const providerType of SUPPORTED_PROVIDER_TYPES) {
      expect(
        validateProviderWorkFocus({
          providerType,
          categoryKeys: [ENABLED_LEAF],
          deliveryMode: "remote",
        }).ok
      ).toBe(true)
    }
    for (const providerType of ["agency", "admin", "", null, { providerType: "individual" }]) {
      expect(
        validateProviderWorkFocus({
          providerType,
          categoryKeys: [ENABLED_LEAF],
          deliveryMode: "remote",
        })
      ).toEqual({ ok: false, rejection: "PROVIDER_TYPE_INVALID" })
    }
  })

  it("requires at least one leaf, bounds the count, and rejects duplicates", () => {
    expect(
      validateProviderWorkFocus({
        providerType: "individual",
        categoryKeys: [],
        deliveryMode: "remote",
      })
    ).toEqual({ ok: false, rejection: "WORK_FOCUS_REQUIRED" })
    expect(
      validateProviderWorkFocus({
        providerType: "individual",
        categoryKeys: new Array(6).fill(ENABLED_LEAF),
        deliveryMode: "remote",
      })
    ).toEqual({ ok: false, rejection: "WORK_FOCUS_TOO_MANY" })
    expect(
      validateProviderWorkFocus({
        providerType: "individual",
        categoryKeys: [ENABLED_LEAF, ENABLED_LEAF],
        deliveryMode: "remote",
      })
    ).toEqual({ ok: false, rejection: "WORK_FOCUS_DUPLICATE" })
  })
})

describe("governed provider skill validation", () => {
  it("accepts canonical published skills applicable to the work focus", () => {
    const result = validateProviderSkills({
      skillIds: [APPLICABLE_SKILL, SECOND_APPLICABLE_SKILL],
      workFocusCategoryKeys: [ENABLED_LEAF],
    })
    expect(result).toEqual({
      ok: true,
      value: [{ skillId: APPLICABLE_SKILL }, { skillId: SECOND_APPLICABLE_SKILL }],
    })
  })

  it.each([
    ["skill.not-published", "SKILL_UNKNOWN"],
    ["Financial Forecasting", "SKILL_UNKNOWN"],
    ["financial forecasting", "SKILL_UNKNOWN"],
    [` ${APPLICABLE_SKILL} `, "SKILL_UNKNOWN"],
    [UNRELATED_SKILL, "SKILL_NOT_APPLICABLE"],
  ])("rejects %s", (candidate, rejection) => {
    expect(
      validateProviderSkills({
        skillIds: [candidate],
        workFocusCategoryKeys: [ENABLED_LEAF],
      })
    ).toEqual({ ok: false, rejection })
  })

  it("rejects duplicates, empty selections, and oversized selections", () => {
    expect(
      validateProviderSkills({
        skillIds: [APPLICABLE_SKILL, APPLICABLE_SKILL],
        workFocusCategoryKeys: [ENABLED_LEAF],
      })
    ).toEqual({ ok: false, rejection: "SKILL_DUPLICATE" })
    expect(
      validateProviderSkills({ skillIds: [], workFocusCategoryKeys: [ENABLED_LEAF] })
    ).toEqual({ ok: false, rejection: "SKILL_REQUIRED" })
    expect(
      validateProviderSkills({
        skillIds: new Array(21).fill(APPLICABLE_SKILL),
        workFocusCategoryKeys: [ENABLED_LEAF],
      })
    ).toEqual({ ok: false, rejection: "SKILL_TOO_MANY" })
  })

  it("never accepts a browser-supplied skill label object", () => {
    expect(
      validateProviderSkills({
        skillIds: [{ skillId: APPLICABLE_SKILL, label: "Forged" }],
        workFocusCategoryKeys: [ENABLED_LEAF],
      })
    ).toEqual({ ok: false, rejection: "SKILL_UNKNOWN" })
  })
})

describe("governed provider language validation", () => {
  it("accepts published language codes", () => {
    expect(validateProviderLanguages(["ar", "en"])).toEqual({
      ok: true,
      value: [{ code: "ar" }, { code: "en" }],
    })
  })

  it.each([
    [["xx"], "LANGUAGE_UNKNOWN"],
    [["Arabic"], "LANGUAGE_UNKNOWN"],
    [["EN"], "LANGUAGE_UNKNOWN"],
    [[" ar"], "LANGUAGE_UNKNOWN"],
    [[null], "LANGUAGE_UNKNOWN"],
    [["ar", "ar"], "LANGUAGE_DUPLICATE"],
    [[], "LANGUAGE_REQUIRED"],
  ])("rejects %j", (codes, rejection) => {
    expect(validateProviderLanguages(codes)).toEqual({ ok: false, rejection })
  })

  it("bounds the language count", () => {
    expect(
      validateProviderLanguages(EXPECTED_LANGUAGES.map((entry) => entry.code))
    ).toEqual({ ok: false, rejection: "LANGUAGE_TOO_MANY" })
  })
})

describe("governed provider profile patch", () => {
  it("emits only governed content fields", () => {
    const result = buildGovernedProviderProfilePatch(governedInput())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.keys(result.value).sort()).toEqual([
      "categoryCodes",
      "deliveryMode",
      "languages",
      "providerType",
      "skills",
    ])
    expect(result.value.skills).toEqual([{ skillId: APPLICABLE_SKILL }])
    expect(result.value.languages).toEqual([{ code: "ar" }, { code: "en" }])
  })

  it("cannot reach state, publicVisibility, ownership, or verification tier", () => {
    const result = buildGovernedProviderProfilePatch({
      ...governedInput(),
      state: "active",
      publicVisibility: true,
      ownerUserId: "11111111-1111-4111-8111-111111111111",
      providerProfileId: "33333333-3333-4333-8333-333333333333",
      verificationTier: "jnbk_verified_active",
      capabilityGrants: ["service.publish"],
      version: 99,
    } as never)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const serialized = JSON.stringify(result.value)
    for (const forbidden of [
      "state",
      "publicHandle",
      "publicVisibility",
      "ownerUserId",
      "providerProfileId",
      "verificationTier",
      "capabilityGrants",
      "version",
    ]) {
      expect(result.value).not.toHaveProperty(forbidden)
      expect(serialized).not.toContain(forbidden)
    }
  })

  it("stops at the first governed rejection before producing a patch", () => {
    expect(
      buildGovernedProviderProfilePatch(
        governedInput({ categoryKeys: [COMING_SOON_LEAF] })
      )
    ).toEqual({ ok: false, rejection: "WORK_FOCUS_NOT_ENABLED" })
    expect(
      buildGovernedProviderProfilePatch(governedInput({ deliveryMode: "on_site" }))
    ).toEqual({ ok: false, rejection: "DELIVERY_MODE_NOT_SUPPORTED" })
    expect(
      buildGovernedProviderProfilePatch(governedInput({ skillIds: [UNRELATED_SKILL] }))
    ).toEqual({ ok: false, rejection: "SKILL_NOT_APPLICABLE" })
    expect(
      buildGovernedProviderProfilePatch(governedInput({ languageCodes: ["xx"] }))
    ).toEqual({ ok: false, rejection: "LANGUAGE_UNKNOWN" })
  })

  it("produces a patch the persistence layer accepts unchanged", () => {
    const result = buildGovernedProviderProfilePatch(governedInput())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const normalized = normalizeProviderProfileContentPatch(result.value)
    expect(normalized.skills).toEqual([{ skillId: APPLICABLE_SKILL }])
    expect(normalized.languages).toEqual([{ code: "ar" }, { code: "en" }])
    expect(normalized.categoryCodes).toEqual([ENABLED_LEAF])
    expect(normalized.deliveryMode).toBe("remote")
  })

  it("rejects publicHandle and publicVisibility at the content patch boundary", () => {
    for (const patch of [
      { publicHandle: "designer-1" },
      { publicVisibility: true },
    ]) {
      expect(() => normalizeProviderProfileContentPatch(patch as never)).toThrow(
        /Unexpected provider profile patch field/
      )
    }
  })
})

describe("governed provider input persistence", () => {
  const context: RepositoryContext = Object.freeze({
    requestId: "request-governed",
    correlationId: "correlation-governed",
    actorUserId: OWNER_ID,
    securityVersion: 1,
  })

  function fakeDb(collection: object): Db {
    return { collection: () => collection } as unknown as Db
  }

  it("persists canonical skill ids under the owner-scoped CAS filter", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      version: 2,
    })
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const patch = buildGovernedProviderProfilePatch(governedInput())
    expect(patch.ok).toBe(true)
    if (!patch.ok) return

    const result = await repository.updateByOwner(
      context,
      { ownerUserId: OWNER_ID },
      1,
      patch.value
    )
    expect(result.ok).toBe(true)

    const [filter, update] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toEqual({
      userId: OWNER_ID,
      version: 1,
      state: { $ne: "archived" },
    })
    expect(update.$set.version).toBe(2)
    expect(update.$set.skills).toEqual([{ skillId: APPLICABLE_SKILL }])
    expect(update.$set.languages).toEqual([{ code: "ar" }, { code: "en" }])
    expect(update.$set).not.toHaveProperty("state")
    expect(update.$set).not.toHaveProperty("publicHandle")
    expect(update.$set).not.toHaveProperty("publicVisibility")
    expect(update.$set).not.toHaveProperty("userId")
    expect(update.$set).not.toHaveProperty("_id")
  })

  it("reports a version conflict instead of a blind write", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const patch = buildGovernedProviderProfilePatch(governedInput())
    expect(patch.ok).toBe(true)
    if (!patch.ok) return

    const result = await repository.updateByOwner(
      context,
      { ownerUserId: OWNER_ID },
      1,
      patch.value
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe("VERSION_CONFLICT")
  })

  it("refuses free-text skill labels and non-canonical ids at the document boundary", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({
        skills: [{ label: "Financial Forecasting" }],
      } as never)
    ).toThrow(/Unexpected skill field: label/)
    expect(() =>
      normalizeProviderProfileContentPatch({
        skills: [{ skillId: "Financial Forecasting" }],
      })
    ).toThrow(/skill\.skillId is invalid/)
  })

  it("refuses free-text language values at the document boundary", () => {
    expect(() =>
      normalizeProviderProfileContentPatch({ languages: [{ code: "Arabic" }] })
    ).toThrow()
    expect(
      normalizeProviderProfileContentPatch({ languages: [{ code: "AR" }] }).languages
    ).toEqual([{ code: "ar" }])
  })
})
