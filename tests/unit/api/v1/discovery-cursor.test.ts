import { createHmac } from "node:crypto"

import { describe, expect, it } from "vitest"

import {
  decodeDiscoveryCursor,
  discoveryCursorQueryIdentity,
  encodeDiscoveryCursor,
} from "@/lib/api/v1/discovery-cursor"

const SECRET = "cursor-test-secret-material-000000000000"
const POSITION = {
  publishedAt: new Date("2026-08-11T10:00:00.000Z"),
  listingId: "00000000-0000-4000-8000-000000000101",
}

function signedPayload(payload: string): string {
  const encoded = Buffer.from(payload, "utf8").toString("base64url")
  const unsigned = `v1.${encoded}`
  const signature = createHmac("sha256", Buffer.from(SECRET, "utf8"))
    .update("jnbk-public-discovery-cursor-v1\0", "utf8")
    .update(unsigned, "utf8")
    .digest("base64url")
  return `${unsigned}.${signature}`
}

describe("Discovery cursor v1", () => {
  it("is deterministic and round-trips the exact seek position", () => {
    const identity = discoveryCursorQueryIdentity("en")
    const first = encodeDiscoveryCursor(POSITION, identity, SECRET)
    const second = encodeDiscoveryCursor(POSITION, identity, SECRET)

    expect(first).toBe(second)
    expect(decodeDiscoveryCursor(first, identity, SECRET)).toEqual(POSITION)
    expect(first.length).toBeLessThanOrEqual(512)
  })

  it("binds locale, kind, filter identity, and sort but not page size", () => {
    const token = encodeDiscoveryCursor(
      POSITION,
      discoveryCursorQueryIdentity("en"),
      SECRET
    )
    expect(() =>
      decodeDiscoveryCursor(
        token,
        discoveryCursorQueryIdentity("ar-SA"),
        SECRET
      )
    ).toThrow()
    expect(() =>
      decodeDiscoveryCursor(
        token,
        {
          ...discoveryCursorQueryIdentity("en"),
          kind: "service",
        } as never,
        SECRET
      )
    ).toThrow()
    expect(() =>
      decodeDiscoveryCursor(
        token,
        {
          ...discoveryCursorQueryIdentity("en"),
          category: "home",
        } as never,
        SECRET
      )
    ).toThrow()
    expect(() =>
      decodeDiscoveryCursor(
        token,
        {
          ...discoveryCursorQueryIdentity("en"),
          sort: "price",
        } as never,
        SECRET
      )
    ).toThrow()
  })

  it.each([
    "",
    "v1.only-two",
    "v2.payload.signature",
    "v1.***.***",
    `v1.${"a".repeat(513)}.sig`,
  ])("rejects malformed or oversized cursor %s", (token) => {
    expect(() =>
      decodeDiscoveryCursor(token, discoveryCursorQueryIdentity("en"), SECRET)
    ).toThrow()
  })

  it("rejects signature tampering", () => {
    const token = encodeDiscoveryCursor(
      POSITION,
      discoveryCursorQueryIdentity("en"),
      SECRET
    )
    const tampered = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`
    expect(() =>
      decodeDiscoveryCursor(
        tampered,
        discoveryCursorQueryIdentity("en"),
        SECRET
      )
    ).toThrow()
  })

  it.each([
    JSON.stringify({
      v: 2,
      k: "listing",
      s: "newest",
      q: "a".repeat(43),
      p: POSITION.publishedAt.toISOString(),
      i: POSITION.listingId,
    }),
    JSON.stringify({
      v: 1,
      k: "listing",
      s: "newest",
      q: "a".repeat(43),
      p: "not-a-date",
      i: POSITION.listingId,
    }),
    JSON.stringify({
      v: 1,
      k: "listing",
      s: "newest",
      q: "a".repeat(43),
      p: POSITION.publishedAt.toISOString(),
      i: "not-a-uuid",
    }),
    `{"k":"listing","v":1,"s":"newest","q":"${"a".repeat(43)}","p":"${POSITION.publishedAt.toISOString()}","i":"${POSITION.listingId}"}`,
  ])("rejects unsafe or invalid signed payload", (payload) => {
    expect(() =>
      decodeDiscoveryCursor(
        signedPayload(payload),
        discoveryCursorQueryIdentity("en"),
        SECRET
      )
    ).toThrow()
  })

  it("rejects invalid positions at issuance", () => {
    expect(() =>
      encodeDiscoveryCursor(
        { ...POSITION, publishedAt: new Date("invalid") },
        discoveryCursorQueryIdentity("en"),
        SECRET
      )
    ).toThrow()
    expect(() =>
      encodeDiscoveryCursor(
        { ...POSITION, listingId: "NOT-A-UUID" },
        discoveryCursorQueryIdentity("en"),
        SECRET
      )
    ).toThrow()
  })
})
