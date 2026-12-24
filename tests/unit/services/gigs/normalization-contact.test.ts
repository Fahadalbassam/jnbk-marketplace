import { describe, expect, it } from "vitest"

import {
  createContactContentPolicy,
  findServiceContactContentPolicy,
  SERVICE_CONTACT_CONTENT_POLICIES,
  validateContactContent,
  type ContactContentPolicy,
} from "@/lib/domain/services/gigs/contact-policy"
import { collectProviderAuthoredText } from "@/lib/domain/services/gigs/content-text"
import { analyzeServiceGigContent } from "@/lib/domain/services/gigs/content-validation"
import {
  normalizeCanonicalIdArray,
  normalizePlainText,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"
import {
  createTestContactPolicy,
  createTestPricingPolicy,
  createTestValidationContext,
  createValidDraftContent,
} from "@/tests/unit/services/gigs/test-fixtures"

const policy: ContactContentPolicy = Object.freeze({
  version: "contact-test-v1",
  approval: "test-only",
  maximumScannedCodePoints: 10_000,
  blockPhone: true,
  blockEmail: true,
  blockUrls: true,
  blockSocialHandles: true,
  blockMessagingHandles: true,
  blockPaymentRedirects: true,
})

const a1Policy: ContactContentPolicy = Object.freeze({
  ...policy,
  maximumScannedCodePoints: 100_000,
})

function validateSingle(
  code: ServiceGigValidationIssueCode,
  value: string,
  activePolicy: ContactContentPolicy = policy
): void {
  const result = validateContactContent(
    [{ path: "description", value }],
    activePolicy,
    "test"
  )
  expect(result.map((entry) => entry.code)).toContain(code)
  expect(JSON.stringify(result)).not.toContain(value)
}

type ServiceGigValidationIssueCode =
  | "CONTACT_PHONE"
  | "CONTACT_EMAIL"
  | "CONTACT_URL"
  | "CONTACT_SOCIAL_HANDLE"
  | "CONTACT_MESSAGING_HANDLE"
  | "CONTACT_PAYMENT_REDIRECT"

function policyWithSwitch(
  key: keyof Pick<
    ContactContentPolicy,
    | "blockPhone"
    | "blockEmail"
    | "blockUrls"
    | "blockSocialHandles"
    | "blockMessagingHandles"
    | "blockPaymentRedirects"
  >
): ContactContentPolicy {
  return {
    ...policy,
    blockPhone: false,
    blockEmail: false,
    blockUrls: false,
    blockSocialHandles: false,
    blockMessagingHandles: false,
    blockPaymentRedirects: false,
    [key]: true,
  }
}

describe("Service Gig deterministic text normalization", () => {
  it("normalizes NFKC and line endings while preserving Arabic and mixed direction text", () => {
    expect(normalizePlainText("  Ｗｅｂ\r\n\tStudio  ", "single-line")).toBe(
      "Web Studio"
    )
    expect(
      normalizePlainText("  تصميم عربي\r\nواجهة واضحة  ", "multiline")
    ).toBe("تصميم عربي\nواجهة واضحة")
    expect(
      normalizePlainText("JNBK — تصميم واجهة accessible", "single-line")
    ).toBe("JNBK — تصميم واجهة accessible")
  })

  it("sorts/deduplicates non-semantic canonical IDs without locale sorting", () => {
    expect(
      normalizeCanonicalIdArray(["skill-z", "skill-a", "skill-z"])
    ).toEqual(["skill-a", "skill-z"])
    expect(() =>
      normalizeCanonicalIdArray(["skill-a", "skill-a"], {
        rejectDuplicates: true,
      })
    ).toThrow(/duplicate/i)
  })

  it("rejects control and bidi override/isolate abuse", () => {
    expect(() => normalizePlainText("safe\u202Eunsafe", "single-line")).toThrow(
      /control/i
    )
    expect(() => normalizePlainText("safe\u0000unsafe", "single-line")).toThrow(
      /control/i
    )
    expect(() =>
      normalizePlainText("<script>alert(1)</script>", "multiline")
    ).toThrow(/unsafe/i)
    expect(() =>
      normalizePlainText("javascript:alert(1)", "single-line")
    ).toThrow(/unsafe/i)
  })
})

describe("versioned contact-bearing content policy", () => {
  it("keeps production authority unregistered while preserving test-only policies", () => {
    const created = createContactContentPolicy({ ...policy })
    expect(created).toEqual(policy)
    expect(created).not.toBe(policy)
    expect(Object.isFrozen(created)).toBe(true)
    expect(Object.isFrozen(SERVICE_CONTACT_CONTENT_POLICIES)).toBe(true)
    expect(SERVICE_CONTACT_CONTENT_POLICIES).toEqual([])
    expect(findServiceContactContentPolicy(policy.version)).toBeNull()
  })

  it.each([
    ["Instagram campaign management"],
    ["PayPal integration"],
    ["Discord bot development"],
    ["WhatsApp Business integration"],
    ["LinkedIn profile optimization"],
    ["Next.js development"],
    ["Node.js API integration"],
    ["Bitcoin integration"],
    ["Cryptocurrency API integration"],
    ["PayPal at checkout"],
    ["I work at Acme dot Studio"],
    ["إدارة حملات انستقرام"],
    ["تكامل واتساب للأعمال"],
    ["تحسين ملف لينكدإن"],
    ["تطوير بوت ديسكورد"],
    ["تكامل PayPal"],
    [
      "I work at a studio specializing in Instagram campaign management with clear deliverables.",
    ],
  ] as const)("accepts legitimate descriptive tool reference: %s", (value) => {
    const result = validateContactContent(
      [{ path: "description", value }],
      a1Policy,
      "test"
    )
    expect(result).toEqual([])
  })

  it.each([
    ["CONTACT_PHONE", "Call +966 55 123 4567"],
    ["CONTACT_PHONE", "واتساب ٠٥٥ ١٢٣ ٤٥٦٧"],
    ["CONTACT_EMAIL", "name@example.com"],
    ["CONTACT_EMAIL", "name [at] example [dot] com"],
    ["CONTACT_URL", "visit example.com"],
    ["CONTACT_URL", "https://example.com/contact"],
    ["CONTACT_URL", "visit next.js.org/contact"],
    ["CONTACT_URL", "visit example [dot] com"],
    ["CONTACT_SOCIAL_HANDLE", "follow @provider_name"],
    ["CONTACT_SOCIAL_HANDLE", "follow @x"],
    ["CONTACT_SOCIAL_HANDLE", "تابع @مقدم_الخدمة"],
    ["CONTACT_MESSAGING_HANDLE", "message me on Telegram"],
    ["CONTACT_MESSAGING_HANDLE", "contact me on WhatsApp at provider_handle"],
    ["CONTACT_MESSAGING_HANDLE", "تواصل معي على واتساب"],
    ["CONTACT_MESSAGING_HANDLE", "واتساب: مقدم_الخدمة"],
    ["CONTACT_PAYMENT_REDIRECT", "pay me by bank transfer"],
    ["CONTACT_PAYMENT_REDIRECT", "pay me through PayPal"],
    ["CONTACT_PAYMENT_REDIRECT", "pay me through PayPal at user@example.com"],
    ["CONTACT_PAYMENT_REDIRECT", "send payment directly to my account"],
    ["CONTACT_PAYMENT_REDIRECT", "transfer funds to IBAN SA1234567890123456789012"],
    ["CONTACT_PAYMENT_REDIRECT", "pay me in Bitcoin"],
    ["CONTACT_PAYMENT_REDIRECT", "ادفع لي عبر تحويل بنكي"],
  ] as const)("returns %s without echoing rejected text", (code, value) => {
    validateSingle(code, value)
  })

  it.each([
    ["blockPhone", "CONTACT_PHONE", "Call +966 55 123 4567"],
    ["blockEmail", "CONTACT_EMAIL", "name@example.com"],
    ["blockUrls", "CONTACT_URL", "visit example.com"],
    ["blockSocialHandles", "CONTACT_SOCIAL_HANDLE", "follow @provider_name"],
    [
      "blockMessagingHandles",
      "CONTACT_MESSAGING_HANDLE",
      "message me on Telegram",
    ],
    [
      "blockPaymentRedirects",
      "CONTACT_PAYMENT_REDIRECT",
      "pay me by bank transfer",
    ],
  ] as const)(
    "exercises %s independently",
    (switchKey, code, value) => {
      const activePolicy = policyWithSwitch(switchKey)
      const result = validateContactContent(
        [{ path: "description", value }],
        activePolicy,
        "test"
      )
      expect(result.map((entry) => entry.code)).toContain(code)
    }
  )

  it("fails closed when policy is missing or test-only in production", () => {
    expect(validateContactContent([], null, "test")).toEqual([
      { code: "CONTACT_POLICY_UNAVAILABLE", path: "$content" },
    ])
    expect(validateContactContent([], policy, "production")[0]?.code).toBe(
      "CONTACT_POLICY_UNAVAILABLE"
    )
    expect(
      validateContactContent([], policy, "test", "contact-test-v2")[0]?.code
    ).toBe("CONTACT_POLICY_UNAVAILABLE")

    const malformed = { ...policy }
    Reflect.deleteProperty(malformed, "blockEmail")
    expect(validateContactContent([], malformed, "test")[0]?.code).toBe(
      "CONTACT_POLICY_UNAVAILABLE"
    )
  })

  it("fails closed on scan truncation and zero-width contact obfuscation", () => {
    const overBudget = validateContactContent(
      [{ path: "description", value: "0123456789 attacker@example.com" }],
      { ...policy, maximumScannedCodePoints: 10 },
      "test"
    )
    expect(overBudget.map((entry) => entry.code)).toContain(
      "CONTACT_POLICY_UNAVAILABLE"
    )
    const cumulativeOverBudget = validateContactContent(
      [
        { path: "title", value: "123456" },
        { path: "description", value: "abcdef" },
      ],
      { ...policy, maximumScannedCodePoints: 10 },
      "test"
    )
    expect(cumulativeOverBudget.map((entry) => entry.code)).toContain(
      "CONTACT_POLICY_UNAVAILABLE"
    )
    expect(
      validateContactContent(
        [{ path: "description", value: "Call ٠٥\u200B٥ ١٢٣ ٤٥٦٧" }],
        policy,
        "test"
      ).map((entry) => entry.code)
    ).toContain("CONTACT_PHONE")
  })

  it("counts Unicode code points for aggregate budget enforcement", () => {
    const supplementary = "\u{1F600}"
    expect(unicodeCodePointLength(supplementary)).toBe(1)
    const withinBudget = supplementary.repeat(100_000)
    expect(unicodeCodePointLength(withinBudget)).toBe(100_000)
    expect(
      validateContactContent(
        [{ path: "description", value: withinBudget }],
        a1Policy,
        "test"
      )
    ).toEqual([])
    const overBudget = withinBudget + supplementary
    expect(
      validateContactContent(
        [{ path: "description", value: overBudget }],
        a1Policy,
        "test"
      ).map((entry) => entry.code)
    ).toContain("CONTACT_POLICY_UNAVAILABLE")
  })

  it("aggregates multiple fields toward the 100,000 code-point ceiling", () => {
    const half = "z".repeat(50_000)
    expect(
      validateContactContent(
        [
          { path: "title", value: half },
          { path: "description", value: half },
        ],
        a1Policy,
        "test"
      )
    ).toEqual([])
    expect(
      validateContactContent(
        [
          { path: "title", value: half },
          { path: "description", value: half + "!" },
        ],
        a1Policy,
        "test"
      ).map((entry) => entry.code)
    ).toContain("CONTACT_POLICY_UNAVAILABLE")
  })

  it("returns safe paths across metadata, packages, requirements, extras, and media descriptors", () => {
    const fields = [
      { path: "metadataValues.bio.value", value: "mail me at a@b.com" },
      { path: "packages.0.description", value: "WhatsApp 0551234567" },
      { path: "extras.0.description", value: "pay through paypal" },
      { path: "buyerRequirementTemplate.0.label", value: "message me on Telegram" },
      { path: "governedMediaReferences.0.caption", value: "example.com" },
    ]
    const issues = validateContactContent(fields, policy, "test")
    expect(new Set(issues.map((entry) => entry.path))).toEqual(
      new Set(fields.map((field) => field.path))
    )
  })

  it("does not leak rejected contact values in issue metadata", () => {
    const sensitive = "+966551234567"
    const issues = validateContactContent(
      [{ path: "description", value: `Call ${sensitive} today` }],
      policy,
      "test"
    )
    const serialized = JSON.stringify(issues)
    expect(serialized).not.toContain(sensitive)
    expect(serialized).not.toContain("966551234567")
    for (const entry of issues) {
      expect(entry.code).toBe("CONTACT_PHONE")
      expect(entry.path).toBe("description")
      expect(entry.policyVersion).toBe(policy.version)
      expect(Object.keys(entry)).toEqual(["code", "path", "policyVersion"])
    }
  })

  it("collects provider-authored public fields into the contact scan chain", () => {
    const context = createTestValidationContext({
      metadataDefinitions: [
        ...createTestValidationContext().metadataDefinitions,
        {
          key: "tags",
          type: "string-list",
          required: false,
          clientWritable: true,
          options: [],
          constraints: { maxSelections: 3 },
        },
      ],
    })
    const content = createValidDraftContent({
      metadataValues: {
        summary: { kind: "text", value: "Modern accessible web delivery" },
        "experience-years": { kind: "integer", value: "8" },
        industry: {
          kind: "single",
          optionKey: "other",
          otherText: "custom industry label",
        },
        tools: { kind: "multi", optionKeys: ["react", "nextjs"] },
        tags: { kind: "multi", optionKeys: ["seo", "accessibility"] },
      },
      packages: [
        {
          packageId: "package-basic",
          tierKey: "basic",
          title: "Starter website",
          description: "A focused responsive website implementation.",
          price: { amount: "1250", currency: "SAR" },
          deliveryDays: 7,
          revisions: { kind: "count", count: 2 },
          featureValues: {
            "source-files": { kind: "boolean", value: true },
            pages: { kind: "integer", value: "5" },
          },
        },
      ],
    })
    const mediaReferences = Object.freeze([
      Object.freeze({
        uploadId: "media-upload-1",
        intendedPurpose: "service_media" as const,
        displayOrder: 0,
        caption: "Portfolio preview caption",
        altText: "Accessible alt text",
      }),
    ])
    const providerRequirementText = Object.freeze([
      Object.freeze({
        path: "providerRequirements.0.prompt",
        value: "Share brand guidelines before kickoff.",
      }),
    ])

    const collected = collectProviderAuthoredText(
      content,
      mediaReferences,
      providerRequirementText,
      context.metadataDefinitions
    )
    expect(collected.map((field) => field.path)).toEqual([
      "title",
      "description",
      "metadataValues.summary.value",
      "metadataValues.industry.otherText",
      "metadataValues.tags.optionKeys.0",
      "metadataValues.tags.optionKeys.1",
      "packages.0.title",
      "packages.0.description",
      "governedMediaReferences.0.caption",
      "governedMediaReferences.0.altText",
      "providerRequirements.0.prompt",
    ])

    const analysis = analyzeServiceGigContent(content, context, {
      pricingPolicy: createTestPricingPolicy(),
      contactPolicy: createTestContactPolicy(),
      governedMediaReferences: mediaReferences,
      providerRequirementText,
    })
    expect(analysis.result.ok).toBe(true)
    expect(
      validateContactContent(collected, createTestContactPolicy(), "test")
    ).toEqual([])
  })

  it("forwards every collected public field family to contact validation without leakage", () => {
    const context = createTestValidationContext({
      metadataDefinitions: [
        ...createTestValidationContext().metadataDefinitions,
        {
          key: "tags",
          type: "string-list",
          required: false,
          clientWritable: true,
          options: [],
          constraints: { maxSelections: 3 },
        },
      ],
    })
    const leakedEmail = "hidden-leak@example.com"
    const content = createValidDraftContent({
      title: `Expert ${leakedEmail}`,
      description: `${createValidDraftContent().description} ${leakedEmail}`,
      metadataValues: {
        summary: { kind: "text", value: leakedEmail },
        "experience-years": { kind: "integer", value: "8" },
        industry: {
          kind: "single",
          optionKey: "other",
          otherText: leakedEmail,
        },
        tools: { kind: "multi", optionKeys: ["react", "nextjs"] },
        tags: { kind: "multi", optionKeys: ["example.com"] },
      },
      packages: [
        {
          packageId: "package-basic",
          tierKey: "basic",
          title: `Visit ${leakedEmail}`,
          description: `Package details with ${leakedEmail} embedded.`,
          price: { amount: "1250", currency: "SAR" },
          deliveryDays: 7,
          revisions: { kind: "count", count: 2 },
          featureValues: {
            "source-files": { kind: "boolean", value: true },
            pages: { kind: "integer", value: "5" },
          },
        },
      ],
    })
    const governedMediaReferences = Object.freeze([
      Object.freeze({
        uploadId: "media-upload-1",
        intendedPurpose: "service_media" as const,
        displayOrder: 0,
        caption: leakedEmail,
        altText: leakedEmail,
      }),
    ])
    const providerRequirementText = Object.freeze([
      Object.freeze({
        path: "providerRequirements.0.prompt",
        value: leakedEmail,
      }),
    ])
    const analysis = analyzeServiceGigContent(content, context, {
      pricingPolicy: createTestPricingPolicy(),
      contactPolicy: createTestContactPolicy(),
      governedMediaReferences,
      providerRequirementText,
    })
    expect(analysis.result.ok).toBe(false)
    const serialized = JSON.stringify(analysis.result)
    expect(serialized).not.toContain(leakedEmail)
    expect(serialized).not.toContain("hidden-leak")
    const contactIssues =
      analysis.result.ok === false
        ? analysis.result.issues.filter((issue) =>
            issue.code.startsWith("CONTACT_")
          )
        : []
    expect(new Set(contactIssues.map((issue) => issue.path))).toEqual(
      new Set([
        "title",
        "description",
        "metadataValues.summary.value",
        "metadataValues.industry.otherText",
        "metadataValues.tags.optionKeys.0",
        "packages.0.title",
        "packages.0.description",
        "governedMediaReferences.0.caption",
        "governedMediaReferences.0.altText",
        "providerRequirements.0.prompt",
      ])
    )
  })
})
