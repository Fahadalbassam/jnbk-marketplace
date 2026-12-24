import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { providerWorkFocusUpdateSchema } from "@/lib/contracts/provider-onboarding-schemas"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import {
  assertPublicProjectionAllowlist,
  projectProviderPublicProfile,
} from "@/lib/domain/providers/public-projection"
import { MAX_PROVIDER_SERVICE_TYPE_SCOPES } from "@/lib/taxonomy/provider-service-types"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_PROFILE_ID,
  createCompleteProviderContent,
  createOwnedProviderProfile,
} from "@/tests/unit/domain/providers/test-fixtures"

const REQUIRED_CATEGORY = "graphics-design.ui-ux-design"
const REQUIRED_GROUP = "dev-scope"

function scope(valueKeys: readonly string[] = ["web-app"]) {
  return {
    categoryKey: REQUIRED_CATEGORY,
    groupKey: REQUIRED_GROUP,
    valueKeys: [...valueKeys],
  }
}

function body(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 1,
    providerType: "individual",
    categoryKeys: [REQUIRED_CATEGORY],
    deliveryMode: "remote",
    serviceTypeScopes: [scope()],
    ...overrides,
  }
}

function parse(overrides: Record<string, unknown> = {}) {
  return providerWorkFocusUpdateSchema.safeParse(body(overrides))
}

describe("H. work-focus request contract", () => {
  it("81. accepts a well-formed scoped payload", () => {
    const parsed = parse()

    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.serviceTypeScopes).toEqual([scope()])
    expect(parsed.data.confirmIncompatibleSkillRemoval).toBeUndefined()
    expect(parsed.data.confirmIncompatibleServiceTypeRemoval).toBeUndefined()
  })

  it("82. requires the serviceTypeScopes array to be present", () => {
    const parsed = providerWorkFocusUpdateSchema.safeParse({
      expectedVersion: 1,
      providerType: "individual",
      categoryKeys: [REQUIRED_CATEGORY],
      deliveryMode: "remote",
    })

    expect(parsed.success).toBe(false)
  })

  it.each([
    ["null", null],
    ["a string", "web-app"],
    ["an object", { categoryKey: REQUIRED_CATEGORY }],
    ["a number", 1],
  ])("83. rejects %s as the scope collection", (_name, serviceTypeScopes) => {
    expect(parse({ serviceTypeScopes }).success).toBe(false)
  })

  it.each([
    ["a missing categoryKey", { groupKey: REQUIRED_GROUP, valueKeys: ["web-app"] }],
    ["a missing groupKey", { categoryKey: REQUIRED_CATEGORY, valueKeys: ["web-app"] }],
    ["a missing valueKeys", { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP }],
    [
      "an empty valueKeys",
      { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: [] },
    ],
    [
      "a blank categoryKey",
      { categoryKey: "   ", groupKey: REQUIRED_GROUP, valueKeys: ["web-app"] },
    ],
    [
      "a blank value",
      { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: ["  "] },
    ],
    [
      "a numeric value",
      { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: [1] },
    ],
    [
      "a nested unknown field",
      {
        categoryKey: REQUIRED_CATEGORY,
        groupKey: REQUIRED_GROUP,
        valueKeys: ["web-app"],
        valueLabel: "Web application",
      },
    ],
    [
      "a nested release identity",
      {
        categoryKey: REQUIRED_CATEGORY,
        groupKey: REQUIRED_GROUP,
        valueKeys: ["web-app"],
        releaseId: "release",
      },
    ],
  ])("84. rejects a scope with %s", (_name, entry) => {
    expect(parse({ serviceTypeScopes: [entry] }).success).toBe(false)
  })

  it("85. bounds the transport payload without becoming the semantic authority", () => {
    const overLimit = Array.from(
      { length: MAX_PROVIDER_SERVICE_TYPE_SCOPES + 1 },
      (_unused, index) => ({
        categoryKey: `category.${index}`,
        groupKey: REQUIRED_GROUP,
        valueKeys: ["web-app"],
      })
    )
    const atLimit = overLimit.slice(0, MAX_PROVIDER_SERVICE_TYPE_SCOPES)

    expect(parse({ serviceTypeScopes: overLimit }).success).toBe(false)
    // Structurally acceptable, yet still semantically rejected server-side.
    expect(parse({ serviceTypeScopes: atLimit }).success).toBe(true)
    expect(
      parse({
        serviceTypeScopes: [
          {
            categoryKey: REQUIRED_CATEGORY,
            groupKey: REQUIRED_GROUP,
            valueKeys: Array.from({ length: 21 }, (_unused, i) => `value-${i}`),
          },
        ],
      }).success
    ).toBe(false)
  })

  it.each([
    ["the string true", "true"],
    ["the number 1", 1],
    ["null", null],
    ["an object", {}],
    ["an array", []],
  ])("86. never coerces %s into a removal confirmation", (_name, value) => {
    expect(parse({ confirmIncompatibleServiceTypeRemoval: value }).success).toBe(
      false
    )
    expect(parse({ confirmIncompatibleSkillRemoval: value }).success).toBe(false)
  })

  it("87. keeps the two confirmations independent and optional", () => {
    const both = parse({
      confirmIncompatibleSkillRemoval: true,
      confirmIncompatibleServiceTypeRemoval: false,
    })

    expect(both.success).toBe(true)
    if (!both.success) return
    expect(both.data.confirmIncompatibleSkillRemoval).toBe(true)
    expect(both.data.confirmIncompatibleServiceTypeRemoval).toBe(false)
  })

  it.each([
    "userId",
    "ownerUserId",
    "providerProfileId",
    "state",
    "publicVisibility",
    "publicHandle",
    "capability",
    "role",
    "verification",
    "verificationTier",
    "labels",
    "groupLabel",
    "valueLabel",
    "releaseId",
    "releaseVersion",
    "releaseHash",
    "serviceTypeCodes",
    "skills",
    "removeSkillIds",
    "removeServiceTypeIds",
    "compatibleScopes",
    "survivingScopes",
  ])("88. rejects the unknown root field %s", (field) => {
    expect(parse({ [field]: "anything" }).success).toBe(false)
  })

  it("89. accepts an empty scope list for an optional-only work focus", () => {
    const parsed = parse({
      categoryKeys: ["business.business-plans"],
      serviceTypeScopes: [],
    })

    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.serviceTypeScopes).toEqual([])
  })

  it("90. forwards the parsed contract without the route holding taxonomy authority", () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        "app/api/v1/providers/onboarding/work-focus/route.ts"
      ),
      "utf8"
    )

    expect(source).toContain("providerWorkFocusUpdateSchema")
    expect(source).toContain("serviceTypeScopes: parsed.data.serviceTypeScopes")
    expect(source).toContain(
      "confirmIncompatibleServiceTypeRemoval:\n          parsed.data.confirmIncompatibleServiceTypeRemoval"
    )
    // The route must never resolve, parse, or carry taxonomy release authority.
    expect(source).not.toContain("JSON.parse")
    expect(source).not.toContain("readFile")
    expect(source).not.toMatch(/from "@\/lib\/taxonomy\//)
    expect(source).not.toMatch(/\.json"/)
    expect(source).not.toContain("candidate")
    expect(source).not.toContain("releaseId")
  })
})

describe("I. governed-boundary regressions", () => {
  const productionSources = [
    "lib/domain/providers/types.ts",
    "lib/domain/providers/provider-profile.ts",
    "lib/domain/providers/provider-readiness.ts",
    "lib/providers/onboarding/core-mutations.ts",
    "lib/providers/onboarding/private-projection.ts",
    "lib/providers/onboarding/application.ts",
    "lib/providers/governed-input.ts",
    "lib/contracts/provider-onboarding-schemas.ts",
    "lib/account/marketplace-workspace-policy-sources.ts",
    "app/api/v1/providers/onboarding/work-focus/route.ts",
    "app/api/v1/providers/onboarding/route.ts",
  ] as const

  function read(relativePath: string): string {
    return readFileSync(resolve(process.cwd(), relativePath), "utf8")
  }

  it.each(productionSources)(
    "91. keeps the legacy serviceTypeCodes key out of %s",
    (relativePath) => {
      expect(read(relativePath)).not.toContain("serviceTypeCodes")
    }
  )

  it("92. confines the legacy key to the persistence compatibility boundary", () => {
    const documentSource = read(
      "lib/db/repositories/provider-profile-document.ts"
    )
    const repositorySource = read(
      "lib/db/repositories/provider-profile.repository.ts"
    )

    expect(documentSource).toContain("serviceTypeCodes")
    expect(documentSource).toContain(
      "resolvePersistedProviderServiceTypeScopes"
    )
    expect(repositorySource).toContain("$unset")
  })

  it("93. never lets the published authority reach candidate-review mode", () => {
    const source = read("lib/taxonomy/provider-service-types.ts")

    expect(source).toContain("published-only")
    expect(source).not.toContain("include-candidate")
    expect(source).not.toContain("candidate-review")
    expect(source).not.toContain("JSON.parse")
    expect(source).not.toContain("readFile")
  })

  it("94. keeps the account workspace policy source on the live content key", () => {
    const source = read("lib/account/marketplace-workspace-policy-sources.ts")

    expect(source).toContain("serviceTypeScopes")
    expect(source).not.toContain("serviceTypeCodes")
  })

  it("95. resolves the completeness predicate in exactly one module", () => {
    const readinessSource = read("lib/domain/providers/provider-readiness.ts")

    expect(readinessSource).toContain("collectMandatoryContentSteps")
    expect(readinessSource).toContain("isProfileContentCompleteForActivation")
    expect(
      readinessSource.match(/areProviderServiceTypeScopesComplete\(/g)?.length
    ).toBe(2)
    expect(readinessSource).not.toContain("serviceTypeScopes.length")
  })

  it("96. keeps taxonomy authority out of the governed public provider page closure", () => {
    // Runtime imports in these two modules reach the public provider page, whose
    // static closure may not carry the published Gig release registry.
    expect(read("lib/domain/providers/provider-profile.ts")).not.toMatch(
      /from "@\/lib\/taxonomy\//
    )

    const publicProjectionSource = read(
      "lib/domain/providers/public-projection.ts"
    )
    expect(publicProjectionSource).not.toMatch(/from "@\/lib\/taxonomy\//)
    expect(publicProjectionSource).not.toMatch(
      /^import \{[\s\S]*?\} from "@\/lib\/domain\/providers\/provider-readiness"/m
    )
    expect(publicProjectionSource).toContain(
      'import type { evaluateProviderReadiness } from "@/lib/domain/providers/provider-readiness"'
    )
  })

  const SCOPED_CONTENT = {
    ...createCompleteProviderContent(),
    categoryCodes: ["graphics-design.ui-ux-design"],
    serviceTypeScopes: [
      {
        categoryKey: "graphics-design.ui-ux-design",
        groupKey: "dev-scope",
        valueKeys: ["web-app", "landing-site"],
      },
    ],
  }

  function publicProfile() {
    return projectProviderPublicProfile({
      accountState: "enabled",
      profile: createOwnedProviderProfile({
        state: "active",
        publicVisibility: true,
        content: SCOPED_CONTENT,
      }),
      display: { displayName: "Designer", avatarUrl: null },
      verificationTier: { tier: "standard" },
      restrictions: {
        providerActivityBlocked: false,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
    })
  }

  it("97. keeps the public projection flat and unwidened by the scope model", () => {
    const projection = publicProfile()

    expect(projection).not.toBeNull()
    assertPublicProjectionAllowlist(
      projection as unknown as Record<string, unknown>
    )
    // Group ownership stays private; only canonical value keys are published.
    expect(projection?.serviceTypeCodes).toEqual(["landing-site", "web-app"])
    expect(projection).not.toHaveProperty("serviceTypeScopes")
    expect(JSON.stringify(projection)).not.toContain("dev-scope")
  })

  it("98. keeps the renderer input contract on a flat string list", () => {
    const codes = publicProfile()?.serviceTypeCodes ?? []

    expect(Array.isArray(codes)).toBe(true)
    expect(codes.every((code) => typeof code === "string")).toBe(true)
    expect(new Set(codes).size).toBe(codes.length)
    expect([...codes]).toEqual([...codes].sort())
  })

  it("99. round-trips scopes through the owner-projection mapper", () => {
    const mapped = mapProviderProfileOwnerProjectionToDomain({
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      state: "draft",
      publicHandle: null,
      publicVisibility: false,
      providerType: "individual",
      categoryCodes: ["graphics-design.ui-ux-design"],
      serviceTypeScopes: [
        {
          categoryKey: "graphics-design.ui-ux-design",
          groupKey: "dev-scope",
          valueKeys: ["web-app", "landing-site"],
        },
      ],
      deliveryMode: "remote",
      regionCode: null,
      city: null,
      serviceAreaSummary: null,
      publicTitle: null,
      publicSummary: null,
      skills: [],
      languages: [],
      workExperience: [],
      education: [],
      credentials: [],
      portfolio: [],
      availabilitySummary: null,
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    })

    expect(mapped.content.serviceTypeScopes).toEqual([
      {
        categoryKey: "graphics-design.ui-ux-design",
        groupKey: "dev-scope",
        valueKeys: ["landing-site", "web-app"],
      },
    ])
  })

  it("100. leaves no blanket serviceTypeCodes length rule anywhere", () => {
    for (const relativePath of [
      ...productionSources,
      "lib/domain/providers/public-projection.ts",
      "tests/unit/domain/providers/provider-readiness.test.ts",
      "tests/unit/domain/providers/service-type-readiness.test.ts",
    ]) {
      expect(read(relativePath)).not.toMatch(/serviceTypeCodes\s*\.\s*length/)
    }

    const readinessTests = read(
      "tests/unit/domain/providers/provider-readiness.test.ts"
    )
    expect(readinessTests).toContain("serviceTypeScopes")
  })
})
