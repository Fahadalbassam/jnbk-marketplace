import { describe, expect, it } from "vitest"

import { getDirection, getMessage } from "@/lib/i18n"

describe("i18n foundation", () => {
  it("maps Arabic to RTL", () => {
    expect(getDirection("ar")).toBe("rtl")
    expect(getDirection("en")).toBe("ltr")
  })

  it("returns technical test strings", () => {
    expect(getMessage("en", "foundationTitle")).toBe("JNBK v2")
    expect(getMessage("ar", "foundationTitle")).toBe("JNBK الإصدار 2")
  })
})
