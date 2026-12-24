import { ObjectId } from "mongodb"
import { describe, expect, it } from "vitest"

import {
  InvalidIdentifierError,
  objectIdsEqual,
  parseAuth0Subject,
  parseInternalUserId,
  parseObjectId,
  serializeObjectId,
} from "@/lib/db/object-id"

const SAMPLE_USER_ID = "a3f1c2d4-5b6e-4789-8abc-def012345678"

describe("identifier helpers", () => {
  it("parses internal UUID user ids and rejects malformed values", () => {
    expect(parseInternalUserId(SAMPLE_USER_ID)).toBe(SAMPLE_USER_ID)
    expect(() => parseInternalUserId("auth0|abc")).toThrow(InvalidIdentifierError)
    expect(() => parseInternalUserId("not-a-uuid")).toThrow(InvalidIdentifierError)
  })

  it.each([
    "auth0|abc123",
    SAMPLE_USER_ID,
    "urn:tenant/user?mode=opaque#✓",
  ])("preserves the opaque Auth0 subject %s", (subject) => {
    expect(parseAuth0Subject(subject)).toBe(subject)
  })

  it("preserves case and leading or trailing whitespace exactly", () => {
    expect(parseAuth0Subject("  CaseSensitiveSubject  ")).toBe(
      "  CaseSensitiveSubject  "
    )
  })

  it.each(["", null, 123, {}, ["auth0|abc123"]])(
    "rejects an empty or non-string Auth0 subject %#",
    (subject) => {
      expect(() => parseAuth0Subject(subject)).toThrow(InvalidIdentifierError)
    }
  )

  it("does not impose an undocumented subject length bound", () => {
    const subject = `opaque:${"x".repeat(300)}`
    expect(parseAuth0Subject(subject)).toBe(subject)
  })

  it("validates ObjectId parsing, serialization, and equality", () => {
    const id = new ObjectId()
    expect(parseObjectId(id.toHexString()).equals(id)).toBe(true)
    expect(serializeObjectId(id)).toBe(id.toHexString())
    expect(objectIdsEqual(id, id.toHexString())).toBe(true)
    expect(objectIdsEqual(id, "invalid")).toBe(false)
    expect(() => parseObjectId({})).toThrow(InvalidIdentifierError)
  })
})
