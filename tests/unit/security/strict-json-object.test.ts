import { describe, expect, it } from "vitest"

import {
  JSON_NUMBER_TOKEN_PATTERN,
  parseStrictJsonObjectFromText,
  validateJsonContentType,
} from "@/lib/api/v1/strict-json-object"

const ACCEPTED_NUMBERS = [
  "0",
  "-0",
  "1",
  "-1",
  "10",
  "0.1",
  "-0.1",
  "1e2",
  "1E-2",
  "1.2e+3",
  "-1.2e-3",
]

const REJECTED_NUMBERS = [
  "+1",
  "01",
  "00",
  "1.",
  ".1",
  "-.1",
  "1e",
  "1e+",
  "--1",
  "1.",
  "NaN",
  "Infinity",
]

describe("strict json parser", () => {
  it("accepts a minimal object", () => {
    expect(parseStrictJsonObjectFromText('{"a":1}')).toEqual({
      ok: true,
      value: { a: 1 },
    })
  })

  it("accepts RFC 8259 number grammar tokens", () => {
    for (const token of ACCEPTED_NUMBERS) {
      expect(JSON_NUMBER_TOKEN_PATTERN.test(token)).toBe(true)
      expect(parseStrictJsonObjectFromText(`{"n":${token}}`)).toEqual({
        ok: true,
        value: { n: Number(token) },
      })
    }
  })

  it("rejects invalid number grammar tokens", () => {
    for (const token of REJECTED_NUMBERS) {
      expect(JSON_NUMBER_TOKEN_PATTERN.test(token)).toBe(false)
      expect(parseStrictJsonObjectFromText(`{"n":${token}}`)).toEqual({
        ok: false,
        reason: "invalid_json",
      })
    }
  })

  it("rejects duplicate keys including unicode escapes", () => {
    expect(parseStrictJsonObjectFromText('{"a":1,"\\u0061":2}')).toEqual({
      ok: false,
      reason: "duplicate_key",
    })
  })

  it("rejects prototype pollution keys", () => {
    expect(parseStrictJsonObjectFromText('{"__proto__":{"x":1}}')).toEqual({
      ok: false,
      reason: "forbidden_key",
    })
  })

  it("rejects mongo operator keys", () => {
    expect(parseStrictJsonObjectFromText('{"$set":{"x":1}}')).toEqual({
      ok: false,
      reason: "forbidden_key",
    })
  })

  it("rejects dotted keys", () => {
    expect(parseStrictJsonObjectFromText('{"a.b":1}')).toEqual({
      ok: false,
      reason: "forbidden_key",
    })
  })

  it("rejects top-level arrays", () => {
    expect(parseStrictJsonObjectFromText("[1,2]")).toEqual({
      ok: false,
      reason: "structure_limit",
    })
  })

  it("rejects trailing data", () => {
    expect(parseStrictJsonObjectFromText('{"a":1}{}')).toEqual({
      ok: false,
      reason: "trailing_data",
    })
  })

  it("rejects excessive depth", () => {
    let payload = "0"
    for (let i = 0; i < 20; i += 1) {
      payload = `{"n":${payload}}`
    }
    expect(parseStrictJsonObjectFromText(payload)).toEqual({
      ok: false,
      reason: "structure_limit",
    })
  })

  it("rejects escaped lone high surrogates", () => {
    expect(parseStrictJsonObjectFromText('{"a":"\\uD800"}')).toEqual({
      ok: false,
      reason: "invalid_json",
    })
  })

  it("accepts valid surrogate pairs", () => {
    const result = parseStrictJsonObjectFromText('{"a":"\\uD83D\\uDE00"}')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.a).toBe("😀")
    }
  })

  it("enforces UTF-8 byte limit on direct text parsing", () => {
    const result = parseStrictJsonObjectFromText('{"a":1}', {
      maxBytes: 2,
      maxDepth: 16,
      maxNodes: 2048,
      maxKeysPerObject: 256,
      maxArrayLength: 256,
      maxStringLength: 16 * 1024,
      maxNumericTokenLength: 64,
    })
    expect(result).toEqual({ ok: false, reason: "payload_too_large" })
  })

  it("rejects Arabic payloads that exceed UTF-8 byte limits before code-unit length", () => {
    const arabic = "مرحبا"
    const payload = `{"label":"${arabic}"}`
    expect(Buffer.byteLength(payload, "utf8")).toBeGreaterThan(arabic.length)
    const result = parseStrictJsonObjectFromText(payload, {
      maxBytes: Buffer.byteLength(payload, "utf8") - 1,
      maxDepth: 16,
      maxNodes: 2048,
      maxKeysPerObject: 256,
      maxArrayLength: 256,
      maxStringLength: 16 * 1024,
      maxNumericTokenLength: 64,
    })
    expect(result).toEqual({ ok: false, reason: "payload_too_large" })
  })

  it("rejects emoji payloads that exceed UTF-8 byte limits before code-unit length", () => {
    const emoji = "😀"
    const payload = `{"icon":"${emoji}"}`
    expect(Buffer.byteLength(payload, "utf8")).toBeGreaterThan(emoji.length)
    const result = parseStrictJsonObjectFromText(payload, {
      maxBytes: Buffer.byteLength(payload, "utf8") - 1,
      maxDepth: 16,
      maxNodes: 2048,
      maxKeysPerObject: 256,
      maxArrayLength: 256,
      maxStringLength: 16 * 1024,
      maxNumericTokenLength: 64,
    })
    expect(result).toEqual({ ok: false, reason: "payload_too_large" })
  })

  it("validates json content type", () => {
    expect(validateJsonContentType("application/json")).toBe(true)
    expect(validateJsonContentType("application/json; charset=utf-8")).toBe(true)
    expect(validateJsonContentType("text/plain")).toBe(false)
    expect(validateJsonContentType("application/json; charset=latin1")).toBe(
      false
    )
  })
})
