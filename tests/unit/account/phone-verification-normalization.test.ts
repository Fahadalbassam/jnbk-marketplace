import { describe, expect, it } from "vitest"

import {
  maskSaudiAccountPhone,
  normalizeSaudiAccountPhone,
  phoneDigestInput,
} from "@/lib/account/phone-verification/phone"

describe("Saudi account phone normalization", () => {
  it.each([
    "0551234567",
    "551234567",
    "966551234567",
    "+966551234567",
  ])("normalizes supported ASCII form %s", (input) => {
    expect(normalizeSaudiAccountPhone(input)).toEqual({
      ok: true,
      canonicalPhone: "+966551234567",
    })
  })

  it.each([
    "",
    " 0551234567",
    "055 123 4567",
    "055-123-4567",
    "00966551234567",
    "+9660551234567",
    "+971551234567",
    "+966551234567 ext 1",
    "+966551234567,+966551234568",
    "٠٥٥١٢٣٤٥٦٧",
    "۰۵۵۱۲۳۴۵۶۷",
    "＋966551234567",
    "O551234567",
  ])("rejects malformed, ambiguous, or confusable input %s", (input) => {
    expect(normalizeSaudiAccountPhone(input)).toEqual({
      ok: false,
      code: input === "" ? "PHONE_REQUIRED" : "PHONE_INVALID",
    })
  })

  it("does not silently change a different valid phone", () => {
    expect(normalizeSaudiAccountPhone("0551234568")).toEqual({
      ok: true,
      canonicalPhone: "+966551234568",
    })
    expect(normalizeSaudiAccountPhone("0551234568")).not.toEqual(
      normalizeSaudiAccountPhone("0551234567")
    )
  })

  it("namespaces the digest input and exposes only a mask", () => {
    expect(phoneDigestInput("+966551234567")).toBe(
      "jnbk:account-primary-phone:v1\0+966551234567"
    )
    expect(maskSaudiAccountPhone("+966551234567")).toBe("+9665****4567")
  })
})
