import { describe, expect, it } from "vitest"

import {
  extractIbanLastFour,
  generateSyntheticSaudiIban,
  maskSaudiIban,
  mod97Check,
  normalizeSaudiIban,
} from "@/lib/finance/iban"
import { lookupSaudiBankByCode } from "@/lib/finance/saudi-bank-registry"

describe("saudi iban", () => {
  it("normalizes and validates synthetic iban", () => {
    const iban = generateSyntheticSaudiIban("test-seed-1", "80")
    expect(mod97Check(iban)).toBe(true)
    const result = normalizeSaudiIban(iban)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.bankCode).toBe("80")
      expect(lookupSaudiBankByCode(result.value.bankCode)?.displayNameEn).toContain("Rajhi")
    }
  })

  it("rejects invalid checksum", () => {
    const result = normalizeSaudiIban("SA0380000000608010167510")
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe("IBAN_INVALID")
    }
  })

  it("masks iban output", () => {
    const masked = maskSaudiIban("SA0380000000608010167519")
    expect(masked).toContain("7519")
    expect(masked).not.toContain("380000000608010167519")
    expect(extractIbanLastFour("SA0380000000608010167519")).toBe("7519")
  })

  it("returns unknown bank for unlisted valid checksum", () => {
    const iban = generateSyntheticSaudiIban("unknown-bank", "99")
    const result = normalizeSaudiIban(iban)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe("IBAN_BANK_UNKNOWN")
    }
  })
})
