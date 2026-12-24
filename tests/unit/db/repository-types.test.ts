import { describe, expect, it } from "vitest"

import { assertStrictUpdateShape } from "@/lib/db/repositories/repository.types"

describe("repository mutation types", () => {
  it("rejects unrestricted update shapes and mongo operators", () => {
    expect(() => assertStrictUpdateShape({ status: "enabled" })).not.toThrow()

    expect(() => assertStrictUpdateShape({ $set: { status: "enabled" } })).toThrow(
      /Mongo operators/
    )

    expect(() => assertStrictUpdateShape("not-an-object")).toThrow(/plain object/)
  })
})
