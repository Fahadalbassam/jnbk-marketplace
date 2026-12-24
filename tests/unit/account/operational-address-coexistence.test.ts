import { describe, expect, it } from "vitest"

import {
  evaluateOperationalAddressCoexistence,
  type OperationalAddressCoexistenceFacts,
} from "@/lib/account/addresses/coexistence"

function facts(
  overrides: Partial<OperationalAddressCoexistenceFacts> = {}
): OperationalAddressCoexistenceFacts {
  return {
    activeV1Count: 0,
    activeV1DefaultCount: 0,
    activeV2Count: 0,
    activeV2DefaultCount: 0,
    corruptRowCount: 0,
    retiredLegacyRowCount: 0,
    inactiveV2RowCount: 0,
    ...overrides,
  }
}

describe("Operational address coexistence policy", () => {
  it.each([
    [facts(), "EMPTY", "AFTER_RUNTIME_GATES"],
    [facts({ activeV1Count: 1, activeV1DefaultCount: 1 }), "V1_ONLY", false],
    [
      facts({ activeV2Count: 1, activeV2DefaultCount: 1 }),
      "V2_ONLY",
      "AFTER_RUNTIME_GATES",
    ],
  ] as const)("classifies bounded family state %#", (input, state, allowed) => {
    const result = evaluateOperationalAddressCoexistence(input)
    expect(result.state).toBe(state)
    expect(result.genericV2CreateAllowed).toBe(allowed)
    expect(result.productionV1Policy).toBe("RECONFIRM_REQUIRED")
    expect(result.automaticV1ToV2Allowed).toBe(false)
  })

  it("blocks unproven V1 and V2 coexistence", () => {
    expect(
      evaluateOperationalAddressCoexistence(
        facts({
          activeV1Count: 1,
          activeV1DefaultCount: 1,
          activeV2Count: 1,
          activeV2DefaultCount: 0,
        })
      )
    ).toMatchObject({
      state: "V1_AND_V2",
      decision: "TRANSITIONAL_STATE_REVIEW_REQUIRED",
      reasonCodes: ["TRANSITIONAL_STATE_NOT_PROVEN"],
    })
  })

  it("keeps a proven transitional group constrained to reconfirmation", () => {
    expect(
      evaluateOperationalAddressCoexistence(
        facts({
          activeV1Count: 1,
          activeV1DefaultCount: 0,
          activeV2Count: 1,
          activeV2DefaultCount: 1,
          transitionalStateProven: true,
        })
      )
    ).toMatchObject({
      state: "V1_AND_V2",
      decision: "LEGACY_RECONFIRMATION_REQUIRED",
      genericV2CreateAllowed: false,
    })
  })

  it.each([
    [
      facts({ activeV1Count: 2, activeV1DefaultCount: 2 }),
      "DUPLICATE_V1_DEFAULTS",
    ],
    [
      facts({ activeV2Count: 2, activeV2DefaultCount: 2 }),
      "DUPLICATE_V2_DEFAULTS",
    ],
    [
      facts({
        activeV1Count: 1,
        activeV1DefaultCount: 1,
        activeV2Count: 1,
        activeV2DefaultCount: 1,
      }),
      "CROSS_FAMILY_DEFAULT_COLLISION",
    ],
    [facts({ activeV1Count: 1 }), "ZERO_DEFAULT_ACTIVE_GROUP"],
    [facts({ corruptRowCount: 1 }), "CORRUPT_ROWS_PRESENT"],
    [facts({ activeV1Count: -1 }), "COUNT_FACTS_INVALID"],
  ] as const)(
    "fails corrupt/default invariant state %# closed",
    (input, reason) => {
      const result = evaluateOperationalAddressCoexistence(input)
      expect(result.state).toBe("CORRUPT")
      expect(result.decision).toBe("BLOCKED")
      expect(result.reasonCodes).toContain(reason)
    }
  )

  it("tracks inactive rows without treating them as active families", () => {
    expect(
      evaluateOperationalAddressCoexistence(
        facts({ retiredLegacyRowCount: 2, inactiveV2RowCount: 3 })
      ).state
    ).toBe("EMPTY")
  })
})
