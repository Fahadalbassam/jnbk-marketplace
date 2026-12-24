import { describe, expect, it } from "vitest"

import {
  buildServiceMediaDerivativeObjectKey,
  buildServiceMediaR2DerivativeObjectKey,
  digestServiceMediaDerivativeObjectIdentity,
  digestServiceMediaR2DerivativeObjectIdentity,
} from "@/lib/uploads/derivative-key"

const HMAC_A = Buffer.alloc(32, 1).toString("base64url")
const HMAC_B = Buffer.alloc(32, 2).toString("base64url")

const BASE = {
  sourceManifestDigest: "a".repeat(64),
  sourceObjectVersion: "sha256-" + "b".repeat(64),
  sourceSha256: "b".repeat(64),
  transformParametersDigest: "c".repeat(64),
  variant: "THUMBNAIL" as const,
  targetMaximumWidth: 480 as const,
}

describe("derivative key authority separation", () => {
  it("uses different identity digests for TEST_FAKE and R2", () => {
    const fake = digestServiceMediaDerivativeObjectIdentity({
      ...BASE,
      storageProvider: "TEST_FAKE",
    })
    const r2 = digestServiceMediaR2DerivativeObjectIdentity(BASE)
    expect(fake).not.toBe(r2)
  })

  it("does not let the fake identity API mint another storage authority", () => {
    expect(() =>
      digestServiceMediaDerivativeObjectIdentity({
        ...BASE,
        storageProvider: "R2",
      } as never)
    ).toThrow("Invalid fake derivative storage authority")
    expect(() =>
      digestServiceMediaDerivativeObjectIdentity({
        ...BASE,
        storageProvider: "ARBITRARY",
      } as never)
    ).toThrow("Invalid fake derivative storage authority")
  })

  it("uses different opaque keys for fake and R2 HMAC secrets", () => {
    const identity = digestServiceMediaR2DerivativeObjectIdentity(BASE)
    const fakeKey = buildServiceMediaDerivativeObjectKey({
      objectIdentityDigest: identity,
    })
    const r2KeyA = buildServiceMediaR2DerivativeObjectKey({
      objectIdentityDigest: identity,
      hmacSecretBase64Url: HMAC_A,
    })
    const r2KeyB = buildServiceMediaR2DerivativeObjectKey({
      objectIdentityDigest: identity,
      hmacSecretBase64Url: HMAC_B,
    })
    expect(fakeKey).toMatch(/^d\/v1\/[0-9a-f]{64}$/u)
    expect(r2KeyA).toMatch(/^d\/v1\/[0-9a-f]{64}$/u)
    expect(fakeKey).not.toBe(r2KeyA)
    expect(r2KeyA).not.toBe(r2KeyB)
  })

  it("freezes known-answer R2 key derivation", () => {
    const identity = digestServiceMediaR2DerivativeObjectIdentity({
      sourceManifestDigest:
        "0000000000000000000000000000000000000000000000000000000000000001",
      sourceObjectVersion: "sha256-" + "2".repeat(64),
      sourceSha256: "2".repeat(64),
      transformParametersDigest: "3".repeat(64),
      variant: "PREVIEW",
      targetMaximumWidth: 960,
    })
    expect(identity).toBe(
      "a8f0a841d45dd0b90de555a4b1edcb691999eb5325cb1c66e9fef308cb856f41"
    )
    const key = buildServiceMediaR2DerivativeObjectKey({
      objectIdentityDigest: identity,
      hmacSecretBase64Url: HMAC_A,
    })
    expect(key).toBe(
      "d/v1/240485dd27ee383ef40203cec5eca2e27c85922eead1a9c776caba5494bad6c7"
    )
  })

  it("rejects malformed and non-canonical R2 HMAC material", () => {
    const identity = digestServiceMediaR2DerivativeObjectIdentity(BASE)
    for (const hmacSecretBase64Url of [
      "short",
      `${"A".repeat(42)}!`,
      `${HMAC_A.slice(0, -1)}F`,
      `${HMAC_A}=`,
    ]) {
      expect(() =>
        buildServiceMediaR2DerivativeObjectKey({
          objectIdentityDigest: identity,
          hmacSecretBase64Url,
        })
      ).toThrow(TypeError)
    }
  })
})
