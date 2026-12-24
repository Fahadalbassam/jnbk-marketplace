import { describe, expect, it } from "vitest"

import { profilePatchSchema } from "@/lib/contracts/account-schemas"
import {
  isCompatibilityProfileDisplayName,
  PROFILE_COMPATIBILITY_DISPLAY_NAME_SENTINEL,
  toProfileDisplayNameInputValue,
  toSafeProfileDisplayName,
} from "@/lib/profile/display-name"

describe("profile display-name presentation safety", () => {
  it("recognizes only the exact trimmed compatibility sentinel", () => {
    expect(PROFILE_COMPATIBILITY_DISPLAY_NAME_SENTINEL).toBe("Member")
    expect(isCompatibilityProfileDisplayName("Member")).toBe(true)
    expect(isCompatibilityProfileDisplayName("  Member  ")).toBe(true)
    expect(isCompatibilityProfileDisplayName("member")).toBe(false)
    expect(isCompatibilityProfileDisplayName("Team Member")).toBe(false)
  })

  it("returns null or an empty input for non-presentable values", () => {
    expect(toSafeProfileDisplayName(undefined)).toBeNull()
    expect(toSafeProfileDisplayName("   ")).toBeNull()
    expect(toSafeProfileDisplayName(" Member ")).toBeNull()
    expect(toSafeProfileDisplayName(" member ")).toBeNull()
    expect(toSafeProfileDisplayName("owner@example.com")).toBeNull()
    expect(toSafeProfileDisplayName("owner@internal")).toBeNull()
    expect(toSafeProfileDisplayName("Unsafe\u0000Name")).toBeNull()
    expect(toSafeProfileDisplayName("Unsafe\u202eName")).toBeNull()
    expect(toSafeProfileDisplayName("Unsafe\u2066Name")).toBeNull()
    expect(toSafeProfileDisplayName("x".repeat(81))).toBeNull()
    expect(toProfileDisplayNameInputValue(" Member ")).toBe("")
    expect(toProfileDisplayNameInputValue("owner@example.com")).toBe("")
  })

  it("trims and preserves a real display name", () => {
    expect(toSafeProfileDisplayName("  Fahad  ")).toBe("Fahad")
    expect(toProfileDisplayNameInputValue("  فهد  ")).toBe("فهد")
  })

  it.each(["Member", " member ", "owner@example.com", "owner@internal"])(
    "rejects a sentinel or email-shaped value at the owner profile mutation boundary: %s",
    (displayName) => {
      expect(
        profilePatchSchema.safeParse({ expectedVersion: 1, displayName })
          .success
      ).toBe(false)
    }
  )

  it("accepts a confirmed non-email owner display name", () => {
    expect(
      profilePatchSchema.safeParse({
        expectedVersion: 1,
        displayName: "Fahad Bassam",
      }).success
    ).toBe(true)
  })
})
