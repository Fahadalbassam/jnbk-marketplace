import { describe, expect, it } from "vitest"

import { parseMobileDeviceSessionHeader } from "@/lib/auth/mobile-device-session-header"

describe("X-JNBK-Device-Session", () => {
  it("requires one canonical lowercase UUIDv4", () => {
    expect(parseMobileDeviceSessionHeader(new Headers())).toEqual({
      ok: false,
      reason: "missing",
    })
    expect(
      parseMobileDeviceSessionHeader(
        new Headers({
          "x-jnbk-device-session": "11111111-1111-4111-8111-111111111111",
        })
      )
    ).toEqual({
      ok: true,
      deviceSessionId: "11111111-1111-4111-8111-111111111111",
    })
  })

  it.each([
    "11111111-1111-4111-8111-11111111111A",
    "11111111-1111-3111-8111-111111111111",
    "11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222",
    "not-a-uuid",
  ])("rejects malformed value %s", (value) => {
    expect(
      parseMobileDeviceSessionHeader(
        new Headers({ "x-jnbk-device-session": value })
      )
    ).toEqual({ ok: false, reason: "invalid" })
  })
})
