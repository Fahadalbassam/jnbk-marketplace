import { describe, expect, it } from "vitest"

import {
  MAX_BEARER_TOKEN_BYTES,
  parseMobileAuthorizationHeader,
} from "@/lib/auth/mobile-authorization-header"

function parse(value?: string) {
  const headers = new Headers()
  if (value !== undefined) headers.set("Authorization", value)
  return parseMobileAuthorizationHeader(headers)
}

describe("mobile Authorization header", () => {
  it("distinguishes absence from a valid bearer", () => {
    expect(parse()).toEqual({ ok: true, present: false })
    expect(parse("Bearer abc.def.ghi")).toEqual({
      ok: true,
      present: true,
      token: "abc.def.ghi",
    })
  })

  it.each([
    "bearer token",
    "Basic token",
    "Bearer",
    "Bearer ",
    "Bearer one,two",
    "Bearer one two",
    "Bearer one\ttwo",
    "Bearer tést",
  ])("rejects malformed credential %s", (value) => {
    expect(parse(value)).toEqual({ ok: false, present: true })
  })

  it("rejects an oversized token", () => {
    expect(parse(`Bearer ${"a".repeat(MAX_BEARER_TOKEN_BYTES + 1)}`)).toEqual({
      ok: false,
      present: true,
    })
  })
})
