import { describe, expect, it } from "vitest"

import { serviceMediaFailureResponse } from "@/lib/api/v1/service-media-route"

describe("service media route failures", () => {
  it("maps validation failures to 400", async () => {
    const response = serviceMediaFailureResponse("req-1", "VALIDATION_FAILED")
    expect(response.status).toBe(400)
  })

  it("maps version conflicts to 409", async () => {
    const response = serviceMediaFailureResponse("req-1", "VERSION_CONFLICT")
    expect(response.status).toBe(409)
  })

  it.each([
    "IDEMPOTENCY_OPERATION_IN_PROGRESS",
    "WRITE_OUTCOME_UNCERTAIN",
  ] as const)("maps %s to a bounded 409 response", async (code) => {
    const response = serviceMediaFailureResponse("req-1", code)
    expect(response.status).toBe(409)
    expect(await response.text()).not.toMatch(/Mongo|R2|Cloudmersive|stack/iu)
  })
})
