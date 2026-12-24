import { Buffer } from "node:buffer"

import { describe, expect, it } from "vitest"

import {
  CanonicalJsonError,
  JNBK_JSON_CANONICALIZATION_VERSION,
  canonicalizeJson,
  canonicalizeJsonUtf8,
} from "@/lib/domain/services/gigs/canonical-json"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"

describe("jnbk-json-c14n-v1", () => {
  it("has a stable versioned golden vector with NFKC, line ending, and code-point normalization", () => {
    const privateUse = "\uE000"
    const astral = "\u{10000}"
    const value = {
      [astral]: "x",
      [privateUse]: "line\rend",
      a: "Ａ\r\nB",
    }

    expect(JNBK_JSON_CANONICALIZATION_VERSION).toBe("jnbk-json-c14n-v1")
    expect(canonicalizeJson(value)).toBe(
      '{"a":"A\\nB","' + privateUse + '":"line\\nend","' + astral + '":"x"}'
    )
  })

  it("uses a known SHA-256 vector and canonical UTF-8 bytes", () => {
    const value = { b: 2, a: 1 }
    const canonical = canonicalizeJson(value)

    expect(canonical).toBe('{"a":1,"b":2}')
    expect(hashCanonicalJson(value)).toBe(
      "sha256:43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777"
    )
    expect(Buffer.from(canonicalizeJsonUtf8(value)).toString("utf8")).toBe(
      canonical
    )
  })

  it("is independent of object insertion order while preserving array order", () => {
    const first = { z: { b: 2, a: 1 }, a: [1, 2, 3] }
    const second = { a: [1, 2, 3], z: { a: 1, b: 2 } }

    expect(canonicalizeJson(first)).toBe(canonicalizeJson(second))
    expect(hashCanonicalJson(first)).toBe(hashCanonicalJson(second))
    expect(canonicalizeJson([1, 2, 3])).not.toBe(canonicalizeJson([3, 2, 1]))
  })

  it("binds the explicit publication schema-v2 discriminator into the canonical root", () => {
    const resolvedSchemaSnapshotHash = `sha256:${"a".repeat(64)}`
    const snapshot = {
      revision: 1,
      serviceId: "11111111-1111-4111-8111-111111111111",
    }
    const v2Root = { schemaVersion: 2, resolvedSchemaSnapshotHash, snapshot }

    expect(canonicalizeJson(v2Root)).toBe(
      `{"resolvedSchemaSnapshotHash":"${resolvedSchemaSnapshotHash}","schemaVersion":2,"snapshot":{"revision":1,"serviceId":"11111111-1111-4111-8111-111111111111"}}`
    )
    expect(hashCanonicalJson(v2Root)).not.toBe(
      hashCanonicalJson({
        schemaVersion: 1,
        resolvedSchemaSnapshotHash,
        snapshot,
      })
    )
  })

  it("rejects unsupported, ambiguous, and executable values", () => {
    class PrototypeBearingValue {}

    const cycle: { self?: unknown } = {}
    cycle.self = cycle
    const accessor: Record<string, unknown> = {}
    Object.defineProperty(accessor, "value", {
      enumerable: true,
      get: () => 1,
    })

    const values: unknown[] = [
      undefined,
      () => undefined,
      Symbol("value"),
      BigInt(1),
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      0.1,
      1e21,
      Number.MAX_SAFE_INTEGER + 1,
      -0,
      cycle,
      new Date(),
      new PrototypeBearingValue(),
      accessor,
      { [Symbol("key")]: 1 },
    ]

    for (const value of values) {
      expect(() => canonicalizeJson(value)).toThrow(CanonicalJsonError)
    }
  })

  it("rejects object keys that are not already normalized", () => {
    expect(() => canonicalizeJson({ a: 1, ａ: 2 })).toThrow(CanonicalJsonError)
    expect(() => canonicalizeJson({ ["e\u0301"]: 1 })).toThrow(
      CanonicalJsonError
    )
  })
})
