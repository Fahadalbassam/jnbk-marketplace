import { describe, expect, it } from "vitest"
import {
  checkoutPublication,
  checkoutSelection,
  checkoutRequest,
  syntheticCheckoutPolicy,
} from "@/tests/helpers/general-checkout-fixtures"
import {
  preparePublicationTerms,
  publicationSourceToken,
  CheckoutSelectionError,
} from "@/lib/domain/services/checkout/publication-selection"
import {
  createCheckoutRequestSchema,
  publicationSelectionSchema,
} from "@/lib/contracts/services/managed-checkout-v2"
import {
  isPublicationCheckoutPolicyUsable,
  publicationCheckoutPolicySchema,
} from "@/lib/domain/services/checkout/policy"
import { projectServicePublicDetail } from "@/lib/domain/services/gigs/public-read-projection"
import { parseServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/snapshot"
type Mutable<T> = T extends string | number | boolean | null | undefined
  ? T
  : { -readonly [K in keyof T]: Mutable<T[K]> }
const mutableCopy = <T>(value: T): Mutable<T> =>
  structuredClone(value) as Mutable<T>

describe("P5E exact immutable publication selection", () => {
  const fixed = checkoutPublication().snapshot
  const policy = syntheticCheckoutPolicy(fixed)
  const prepare = (
    selection = checkoutSelection(fixed),
    p = policy,
    source = fixed
  ) => preparePublicationTerms(source, selection, p, "test")
  it("calculates fixed base and two extras with separate additive delivery and definition-only requirements", () => {
    const terms = prepare()
    expect(terms.package.packageId).toBe("p5e-package-1")
    expect(terms.package.price.amountMinor).toBe("100050")
    expect(terms.extras.map((e) => e.priceEffect.amountMinor)).toEqual([
      "10025",
      "20050",
    ])
    expect(terms.subtotal.amountMinor).toBe("130125")
    expect(terms.delivery.estimatedWorkDays).toBe(10)
    expect(terms.package.revisions).toEqual({ kind: "not_included" })
    expect(terms.requirements.map((r) => [r.key, r.required])).toEqual([
      ["project-goals", true],
      ["brand-assets", false],
    ])
    expect(JSON.stringify(terms)).not.toMatch(
      /ownerUserId|beneficiary|answer|phone|conversationId|offerId/
    )
  })
  it.each([1, 2, 3] as const)(
    "selects every actual stable package in a %i-package publication",
    (count) => {
      const source = checkoutPublication({ mode: "packages", count }).snapshot
      for (let i = 0; i < count; i++) {
        const selected = preparePublicationTerms(
          source,
          checkoutSelection(source, i, false),
          syntheticCheckoutPolicy(source),
          "test"
        )
        expect(selected.package.packageId).toBe(`p5e-package-${i + 1}`)
        expect(selected.subtotal.amountMinor).toBe(
          ["100050", "200075", "300025"][i]
        )
        expect(selected.package.revisions).toEqual(
          i === 0 ? { kind: "not_included" } : { kind: "count", count: i - 1 }
        )
        expect(
          selected.package.features.find((f) => f.key === "pages")?.value
        ).toEqual({ kind: "integer", value: ["1", "5", "10"][i] })
      }
    }
  )
  it.each([0, 1, 2])(
    "calculates %i selected extras without multiplying package quantity",
    (count) => {
      const selection = checkoutSelection(fixed)
      selection.extraKeys = selection.extraKeys.slice(0, count)
      expect(prepare(selection).subtotal.amountMinor).toBe(
        ["100050", "110075", "130125"][count]
      )
    }
  )
  it("canonicalizes order-insensitive extra sets but rejects duplicates", () => {
    const selection = checkoutSelection(fixed)
    expect(
      publicationSelectionSchema.parse({
        ...selection,
        extraKeys: [...selection.extraKeys].reverse(),
      })
    ).toEqual(selection)
    expect(
      prepare({ ...selection, extraKeys: [...selection.extraKeys].reverse() })
    ).toEqual(prepare(selection))
    expect(() =>
      prepare({
        ...selection,
        extraKeys: [selection.extraKeys[0], selection.extraKeys[0]],
      })
    ).toThrow(CheckoutSelectionError)
    expect(
      publicationSelectionSchema.safeParse({
        ...selection,
        extraKeys: [selection.extraKeys[0], selection.extraKeys[0]],
      }).success
    ).toBe(false)
  })
  it.each([
    "price",
    "subtotal",
    "providerUserId",
    "snapshot",
    "quantity",
    "requirements",
    "state",
    "retention",
    "createdAt",
    "fees",
  ])("rejects forged %s fields", (key) => {
    expect(
      createCheckoutRequestSchema.safeParse({
        ...checkoutRequest(fixed),
        [key]: "forged",
      }).success
    ).toBe(false)
  })
  it("denies unknown package/extras and foreign publication identity", () => {
    expect(() =>
      prepare({ ...checkoutSelection(fixed), packageId: "missing" })
    ).toThrow(CheckoutSelectionError)
    expect(() =>
      prepare({ ...checkoutSelection(fixed), extraKeys: ["foreign-extra"] })
    ).toThrow(CheckoutSelectionError)
    const foreign = checkoutPublication({
      publicationId: "77777777-7777-4777-8777-777777777777",
    }).snapshot
    expect(publicationSourceToken(foreign)).not.toBe(
      publicationSourceToken(fixed)
    )
    expect(() => prepare(checkoutSelection(foreign))).toThrow(
      "VERSION_CONFLICT"
    )
  })
  it("keeps source tokens independent of mutable replacement draft state", () => {
    const copy = mutableCopy(fixed)
    expect(publicationSourceToken(copy)).toBe(publicationSourceToken(fixed))
    copy.snapshot.revision++
    expect(() =>
      prepare({
        ...checkoutSelection(fixed),
        sourceToken: publicationSourceToken(copy),
      })
    ).toThrow("VERSION_CONFLICT")
  })
  it("denies fixed-unit and explicitly non-DIGITAL policy mappings", () => {
    const source = checkoutPublication({ mode: "fixed-unit" }).snapshot
    expect(() =>
      prepare(
        checkoutSelection(source),
        syntheticCheckoutPolicy(source),
        source
      )
    ).toThrow("FULFILLMENT_UNAVAILABLE")
    for (const mode of [
      "REMOTE_SESSION",
      "ONSITE",
      "PHYSICAL_SHIPMENT",
      "HYBRID",
    ] as const)
      expect(() =>
        prepare(checkoutSelection(fixed), {
          ...policy,
          rules: [{ ...policy.rules[0], fulfillmentMode: mode }],
        })
      ).toThrow("FULFILLMENT_UNAVAILABLE")
  })
  it.each(["categoryKey", "gigSchema", "serviceType", "packageModes"])(
    "denies wrong governing %s",
    (key) => {
      const values = {
        categoryKey: "foreign-category",
        gigSchema: {
          ...policy.rules[0].gigSchema,
          artifactSha256: "0".repeat(64),
        },
        serviceType: null,
        packageModes: ["packages"],
      }
      expect(() =>
        prepare(checkoutSelection(fixed), {
          ...policy,
          rules: [
            { ...policy.rules[0], [key]: values[key as keyof typeof values] },
          ],
        } as typeof policy)
      ).toThrow("POLICY_UNAVAILABLE")
    }
  )
  it("applies tier, count, forbidden combination and delivery limits", () => {
    const r = policy.rules[0]
    for (const rule of [
      { ...r, maximumSelectedExtras: 1 },
      { ...r, maximumEstimatedWorkDays: 9 },
      { ...r, forbiddenCombinations: [checkoutSelection(fixed).extraKeys] },
      {
        ...r,
        extras: r.extras.map((e) => ({ ...e, tiers: ["premium" as const] })),
      },
    ])
      expect(() =>
        prepare(checkoutSelection(fixed), { ...policy, rules: [rule] })
      ).toThrow("VALIDATION_FAILED")
    expect(() =>
      prepare(checkoutSelection(fixed), {
        ...policy,
        maximumSubtotalMinor: "130124",
      })
    ).toThrow("VALIDATION_FAILED")
  })
  it.each([
    "-1",
    "0",
    "1e3",
    "1.001",
    "NaN",
    "Infinity",
    "92233720368547758.08",
  ])("denies malformed, disallowed or overflowing base %s", (amount) => {
    const source = mutableCopy(fixed)
    source.snapshot.content.packages[0].price.amount = amount
    expect(() => prepare(checkoutSelection(source), policy, source)).toThrow(
      "VALIDATION_FAILED"
    )
  })
  it("rejects currency mismatch and zero-effect extras without both applicable authorities", () => {
    const source = mutableCopy(fixed)
    source.snapshot.content.extras[0].priceEffect.currency = "USD"
    expect(() => prepare(checkoutSelection(source), policy, source)).toThrow(
      "VALIDATION_FAILED"
    )
    source.snapshot.content.extras[0].priceEffect = {
      amount: "0",
      currency: "SAR",
    }
    expect(() => prepare(checkoutSelection(source), policy, source)).toThrow(
      "VALIDATION_FAILED"
    )
  })
  it("rejects tampered publication hashes before any application source binding", () => {
    const source = mutableCopy(fixed)
    source.snapshot.content.packages[0].price.amount = "1"
    expect(() => parseServiceGigImmutableSnapshotV2(source)).toThrow()
  })
  it("does not grant production policy or synthetic authority by environment alone", () => {
    expect(
      isPublicationCheckoutPolicyUsable(policy, "test", new Date(), true)
    ).toBe(true)
    expect(
      isPublicationCheckoutPolicyUsable(policy, "test", new Date(), false)
    ).toBe(false)
    expect(
      isPublicationCheckoutPolicyUsable(policy, "production", new Date(), true)
    ).toBe(false)
    expect(
      isPublicationCheckoutPolicyUsable(
        { ...policy, approval: "owner_approved", environment: "production" },
        "production",
        new Date(),
        false
      )
    ).toBe(false)
    expect(
      isPublicationCheckoutPolicyUsable(
        policy,
        "test",
        new Date(policy.validUntil),
        true
      )
    ).toBe(false)
    expect(
      publicationCheckoutPolicySchema.safeParse({
        ...policy,
        retention: {
          ...policy.retention,
          idempotencyMs: policy.retention.checkoutMs + 1,
        },
      }).success
    ).toBe(false)
  })
  it("projects safe identities and frozen bilingual definitions without authority evidence", () => {
    const dto = projectServicePublicDetail(
      {
        serviceId: fixed.snapshot.serviceId,
        publicationId: fixed.snapshot.publicationId,
        ownerUserId: fixed.snapshot.ownerUserId,
        providerProfileId: fixed.snapshot.providerProfileId,
        dispositionState: "ACTIVE",
        activatedAt: new Date(),
        snapshot: fixed,
      },
      new Date(),
      "ar-SA",
      "http://localhost:3000"
    )
    expect(dto.sourceToken).toBe(publicationSourceToken(fixed))
    expect(dto.packages[0].features?.[0].labels?.ar).toBeTruthy()
    expect(dto.extras[0].labels?.ar).toBe("إعداد المحتوى")
    expect(JSON.stringify(dto)).not.toMatch(
      /ownerUserId|providerProfileId|phoneAuthority|agreementAuthority|beneficiaryPublicationAuthority/
    )
  })
})
