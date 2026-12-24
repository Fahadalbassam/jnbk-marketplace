import { describe, expect, it } from "vitest"

import {
  decodePublicServiceCursor,
  encodePublicServiceCursor,
  publicServiceCursorQueryIdentity,
} from "@/lib/api/v1/service-public-cursor"

const SECRET = "public-service-cursor-test-secret-00000"

describe("public Service cursor", () => {
  it("round-trips published seek bound to query identity", () => {
    const query = Object.freeze({
      locale: "en" as const,
      mode: "newest" as const,
      cursor: null,
      limit: 20,
    })
    const identity = publicServiceCursorQueryIdentity(query)
    const seek = Object.freeze({
      kind: "published" as const,
      activePublishedAt: new Date("2026-08-03T08:00:00.000Z"),
      serviceId: "11111111-1111-4111-8111-111111111111",
    })
    const token = encodePublicServiceCursor(seek, identity, SECRET)
    expect(decodePublicServiceCursor(token, identity, SECRET)).toEqual(seek)
  })

  it("rejects cursor/query identity mismatch", () => {
    const newest = Object.freeze({
      locale: "en" as const,
      mode: "newest" as const,
      cursor: null,
      limit: 20,
    })
    const category = Object.freeze({
      locale: "en" as const,
      mode: "category" as const,
      categoryKey: "graphics-design",
      cursor: null,
      limit: 20,
    })
    const seek = Object.freeze({
      kind: "published" as const,
      activePublishedAt: new Date("2026-08-03T08:00:00.000Z"),
      serviceId: "11111111-1111-4111-8111-111111111111",
    })
    const token = encodePublicServiceCursor(
      seek,
      publicServiceCursorQueryIdentity(newest),
      SECRET
    )
    expect(() =>
      decodePublicServiceCursor(
        token,
        publicServiceCursorQueryIdentity(category),
        SECRET
      )
    ).toThrow()
  })

  it("rejects a tampered cursor signature", () => {
    const query = Object.freeze({
      locale: "en" as const,
      mode: "newest" as const,
      cursor: null,
      limit: 20,
    })
    const identity = publicServiceCursorQueryIdentity(query)
    const token = encodePublicServiceCursor(
      {
        kind: "published",
        activePublishedAt: new Date("2026-08-03T08:00:00.000Z"),
        serviceId: "11111111-1111-4111-8111-111111111111",
      },
      identity,
      SECRET
    )
    const last = token.at(-1)
    const tampered = `${token.slice(0, -1)}${last === "A" ? "B" : "A"}`

    expect(() => decodePublicServiceCursor(tampered, identity, SECRET)).toThrow()
  })
})
