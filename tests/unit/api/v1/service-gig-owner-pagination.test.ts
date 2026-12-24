import { describe, expect, it } from "vitest"

import {
  decodeServiceGigOwnerCursor,
  encodeServiceGigOwnerCursor,
  serviceGigOwnerCursorIdentity,
} from "@/lib/api/v1/service-gig-owner-cursor"
import {
  SERVICE_GIG_OWNER_DEFAULT_LIMIT,
  SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH,
  SERVICE_GIG_OWNER_MAX_LIMIT,
  SERVICE_GIG_OWNER_MAX_QUERY_BYTES,
  SERVICE_GIG_OWNER_REPOSITORY_MAX_LIMIT,
  parseServiceGigOwnerListQuery,
} from "@/lib/api/v1/service-gig-owner-query"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  OWNER_ID,
  PROVIDER_ID,
  SERVICE_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"

const SECRET = "owner-cursor-test-secret-material-000000000000"
const OTHER_OWNER_ID = parseInternalUserId(
  "55555555-5555-4555-8555-555555555555"
)
const OTHER_PROVIDER_ID = "66666666-6666-4666-8666-666666666666"
const POSITION = Object.freeze({
  updatedAt: new Date("2026-08-20T07:45:00.000Z"),
  serviceId: SERVICE_ID,
})

function identity(
  overrides: Partial<Parameters<typeof serviceGigOwnerCursorIdentity>[0]> = {}
) {
  return serviceGigOwnerCursorIdentity({
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    draftState: "DRAFT",
    ...overrides,
  })
}

function parse(query = "") {
  return parseServiceGigOwnerListQuery(
    new URL(
      `https://jnbk.sa/api/v1/account/services${query ? `?${query}` : ""}`
    )
  )
}

describe("Service Gig owner list query", () => {
  it("normalizes the dashboard-draft defaults and exact maximum", () => {
    expect(parse()).toEqual({
      ok: true,
      value: {
        cursor: null,
        limit: SERVICE_GIG_OWNER_DEFAULT_LIMIT,
        draftState: "DRAFT",
      },
    })
    expect(
      parse("draftState=ARCHIVED&limit=49&cursor=v1.payload.signature")
    ).toEqual({
      ok: true,
      value: {
        cursor: "v1.payload.signature",
        limit: SERVICE_GIG_OWNER_MAX_LIMIT,
        draftState: "ARCHIVED",
      },
    })
    expect(SERVICE_GIG_OWNER_MAX_LIMIT + 1).toBeLessThanOrEqual(
      SERVICE_GIG_OWNER_REPOSITORY_MAX_LIMIT
    )
  })

  it.each([
    "unknown=value",
    "%24where=value",
    "__proto__=value",
    "providerProfileId=value",
    "ownerUserId=value",
    "sort=updated-desc",
    "limit=20&limit=21",
    "draftState=DRAFT&draftState=ARCHIVED",
    "cursor=first&cursor=second",
  ])("rejects unknown, private, or duplicate query structure: %s", (query) => {
    expect(parse(query)).toEqual({
      ok: false,
      code: "REQUEST_INVALID",
      status: 400,
    })
  })

  it.each([
    "limit=0",
    "limit=50",
    "limit=01",
    "limit=1e2",
    "limit=1.5",
    "draftState=draft",
    "draftState=WITHDRAWN",
    "draftState=",
  ])("rejects invalid recognized values: %s", (query) => {
    expect(parse(query)).toEqual({
      ok: false,
      code: "VALIDATION_FAILED",
      status: 422,
    })
  })

  it("classifies empty and oversized cursor values", () => {
    expect(parse("cursor=")).toEqual({
      ok: false,
      code: "CURSOR_INVALID",
      status: 400,
    })
    expect(
      parse(`cursor=${"a".repeat(SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH + 1)}`)
    ).toEqual({
      ok: false,
      code: "CURSOR_INVALID",
      status: 400,
    })
  })

  it("rejects a raw multibyte query beyond the byte budget", () => {
    expect(
      parse(`cursor=${"أ".repeat(SERVICE_GIG_OWNER_MAX_QUERY_BYTES)}`)
    ).toEqual({
      ok: false,
      code: "REQUEST_INVALID",
      status: 400,
    })
  })
})

describe("Service Gig owner cursor", () => {
  it("is deterministic, opaque, and round-trips the exact seek position", () => {
    const first = encodeServiceGigOwnerCursor(POSITION, identity(), SECRET)
    const second = encodeServiceGigOwnerCursor(POSITION, identity(), SECRET)

    expect(first).toBe(second)
    expect(first.length).toBeLessThanOrEqual(
      SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH
    )
    expect(first).not.toContain(OWNER_ID)
    expect(first).not.toContain(PROVIDER_ID)
    expect(decodeServiceGigOwnerCursor(first, identity(), SECRET)).toEqual(
      POSITION
    )
  })

  it("binds owner, provider profile, and draft-state identity", () => {
    const token = encodeServiceGigOwnerCursor(POSITION, identity(), SECRET)

    expect(() =>
      decodeServiceGigOwnerCursor(
        token,
        identity({ ownerUserId: OTHER_OWNER_ID }),
        SECRET
      )
    ).toThrow()
    expect(() =>
      decodeServiceGigOwnerCursor(
        token,
        identity({ providerProfileId: OTHER_PROVIDER_ID }),
        SECRET
      )
    ).toThrow()
    expect(() =>
      decodeServiceGigOwnerCursor(
        token,
        identity({ draftState: "ARCHIVED" }),
        SECRET
      )
    ).toThrow()
  })

  it("rejects signature tampering and a different signing key", () => {
    const token = encodeServiceGigOwnerCursor(POSITION, identity(), SECRET)
    const tampered = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`

    expect(() =>
      decodeServiceGigOwnerCursor(tampered, identity(), SECRET)
    ).toThrow()
    expect(() =>
      decodeServiceGigOwnerCursor(
        token,
        identity(),
        "different-owner-cursor-secret-material-000000"
      )
    ).toThrow()
  })

  it.each([
    "",
    "v1.only-two",
    "v2.payload.signature",
    "v1.***.***",
    `v1.${"a".repeat(SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH)}.signature`,
  ])("rejects malformed or oversized token %s", (token) => {
    expect(() =>
      decodeServiceGigOwnerCursor(token, identity(), SECRET)
    ).toThrow()
  })

  it("rejects invalid issuance positions, identities, and short secrets", () => {
    expect(() =>
      encodeServiceGigOwnerCursor(
        { ...POSITION, updatedAt: new Date(Number.NaN) },
        identity(),
        SECRET
      )
    ).toThrow()
    expect(() =>
      encodeServiceGigOwnerCursor(
        { ...POSITION, serviceId: "not-a-service-id" },
        identity(),
        SECRET
      )
    ).toThrow()
    expect(() =>
      serviceGigOwnerCursorIdentity({
        ownerUserId: OWNER_ID,
        providerProfileId: "not-a-provider-id",
        draftState: "DRAFT",
      })
    ).toThrow()
    expect(() =>
      encodeServiceGigOwnerCursor(POSITION, identity(), "short-secret")
    ).toThrow()
  })
})
