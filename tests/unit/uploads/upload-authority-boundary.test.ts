import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db/client", () => ({
  connectMongo: vi.fn(),
}))

import {
  createServiceMediaUploadIntentHandler,
  createServiceMediaUploadCompleteHandler,
  createServiceMediaUploadStatusHandler,
  loadServiceMediaUploadRuntime,
} from "@/lib/uploads/authority"
import {
  canonicalDigest,
  canonicalize,
  UPLOAD_DIGEST_DOMAINS,
} from "@/lib/uploads/canonical"
import { resolveServiceMediaGovernanceExecutionAuthority } from "@/lib/uploads/runtime-boundary"

describe("upload authority and canonicalization boundary", () => {
  it("keeps the safe barrel free of minters, fact readers, test seams and raw mutation helpers", async () => {
    const barrel = await import("@/lib/uploads")
    const forbidden = [
      /authority/iu,
      /mint/iu,
      /fortesting/iu,
      /facts/iu,
      /snapshot/iu,
      /transitionupload/iu,
      /internalread/iu,
      /receipt.*insert/iu,
    ]
    expect(
      Object.keys(barrel).filter((name) =>
        forbidden.some((pattern) => pattern.test(name))
      )
    ).toEqual([])
    expect(barrel.RUNTIME_ENABLED_UPLOAD_PURPOSES).toEqual([])
    expect(typeof barrel.createUploadCoordinator).toBe("function")
    expect(barrel).not.toHaveProperty(
      "createServiceMediaGovernanceCoordinator"
    )
  })

  it("keeps the P3.2D production execution bundle hard disabled", () => {
    expect(
      resolveServiceMediaGovernanceExecutionAuthority({} as never)
    ).toBeNull()
  })

  it("exports the P3.1 service-media application surface without minters or fact readers", () => {
    expect(typeof createServiceMediaUploadIntentHandler).toBe("function")
    expect(typeof createServiceMediaUploadCompleteHandler).toBe("function")
    expect(typeof createServiceMediaUploadStatusHandler).toBe("function")
    expect(typeof loadServiceMediaUploadRuntime).toBe("function")
  })

  it("canonicalizes plain records by code-unit key order without locale APIs", () => {
    const original = String.prototype.localeCompare
    String.prototype.localeCompare = () => {
      throw new Error("locale ordering must not be used")
    }
    try {
      expect(canonicalize({ z: 1, a: 2, ä: 3 })).toBe(
        canonicalize({ ä: 3, a: 2, z: 1 })
      )
    } finally {
      String.prototype.localeCompare = original
    }
  })

  it("preserves semantic array order", () => {
    expect(canonicalize(["a", "b"])).not.toBe(canonicalize(["b", "a"]))
  })

  it.each([
    ["undefined", { value: undefined }],
    ["function", { value: () => "forbidden" }],
    ["symbol", { value: Symbol("forbidden") }],
    ["bigint", { value: BigInt(1) }],
    ["NaN", { value: Number.NaN }],
    ["positive infinity", { value: Number.POSITIVE_INFINITY }],
    ["negative infinity", { value: Number.NEGATIVE_INFINITY }],
    ["unsafe integer", { value: Number.MAX_SAFE_INTEGER + 1 }],
    ["negative zero", { value: -0 }],
    ["Date", { value: new Date("2026-08-24T00:00:00.000Z") }],
    ["Map", { value: new Map([["a", 1]]) }],
    ["Set", { value: new Set([1]) }],
    ["RegExp", { value: /forbidden/u }],
    ["Buffer", { value: Buffer.from([1]) }],
    ["typed array", { value: new Uint8Array([1]) }],
    [
      "class instance",
      {
        value: new (class Example {
          value = 1
        })(),
      },
    ],
  ])("rejects %s values", (_label, candidate) => {
    expect(() => canonicalize(candidate)).toThrow(TypeError)
  })

  it("rejects sparse and named-property arrays", () => {
    const sparse = Array(2)
    sparse[1] = "value"
    expect(() => canonicalize(sparse)).toThrow(TypeError)
    const named = ["value"] as string[] & { extra?: string }
    named.extra = "forbidden"
    expect(() => canonicalize(named)).toThrow(TypeError)
  })

  it("rejects cycles, accessors, symbol keys and dangerous prototype keys", () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(() => canonicalize(cyclic)).toThrow(TypeError)

    const accessor = Object.defineProperty({}, "value", {
      enumerable: true,
      get: () => 1,
    })
    expect(() => canonicalize(accessor)).toThrow(TypeError)

    const symbolKey = { value: 1, [Symbol("secret")]: 2 }
    expect(() => canonicalize(symbolKey)).toThrow(TypeError)

    const polluted = Object.create({ inherited: true }) as Record<
      string,
      unknown
    >
    polluted.value = 1
    expect(() => canonicalize(polluted)).toThrow(TypeError)

    const dangerous = Object.create(null) as Record<string, unknown>
    Object.defineProperty(dangerous, "__proto__", {
      enumerable: true,
      value: "forbidden",
    })
    expect(() => canonicalize(dangerous)).toThrow(TypeError)
  })

  it("keeps digest domain and schema outside caller-controlled facts", () => {
    const facts = {
      domain: UPLOAD_DIGEST_DOMAINS.DELETION_RECEIPT,
      schemaVersion: 999,
      value: "same",
    }
    const intent = canonicalDigest(
      UPLOAD_DIGEST_DOMAINS.INTENT_COMMAND,
      1,
      facts
    )
    const decision = canonicalDigest(
      UPLOAD_DIGEST_DOMAINS.DECISION_COMMAND,
      1,
      facts
    )
    const newSchema = canonicalDigest(
      UPLOAD_DIGEST_DOMAINS.INTENT_COMMAND,
      2,
      facts
    )
    expect(intent).not.toBe(decision)
    expect(intent).not.toBe(newSchema)
    expect(intent).toMatch(/^[0-9a-f]{64}$/u)
    expect(() =>
      canonicalDigest("UNKNOWN_UPLOAD_DOMAIN" as never, 1, facts)
    ).toThrow(TypeError)
    expect(() =>
      canonicalDigest(UPLOAD_DIGEST_DOMAINS.INTENT_COMMAND, 0, facts)
    ).toThrow(TypeError)
  })
})
