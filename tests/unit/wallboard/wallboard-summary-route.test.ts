import { describe, expect, it } from "vitest"

import { POST } from "@/app/api/internal/wallboard/v1/summary/route"

describe("wallboard summary route", () => {
  it("rejects mutation methods", async () => {
    const response = await POST()
    expect(response.status).toBe(405)
    expect(response.headers.get("Allow")).toBe("GET")
  })
})
