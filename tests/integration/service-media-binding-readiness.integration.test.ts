import { describe, expect, it } from "vitest"

import {
  governedMediaEvidenceFromPrePublicationReadiness,
  resolveServiceMediaPrePublicationReadiness,
} from "@/lib/uploads/service-media-governance-evidence"

const SERVICE_ID = "11111111-1111-4111-8111-111111111111"
const DIGEST_D = "d".repeat(64)

describe("service media binding readiness integration", () => {
  it("feeds not-required into the service gig readiness evaluator", () => {
    const readiness = resolveServiceMediaPrePublicationReadiness({
      serviceId: SERVICE_ID,
      sourceServiceVersion: 3,
      parentAuthorityDigest: DIGEST_D,
      bindings: [],
      uploadsById: new Map(),
      decisionsByUploadId: new Map(),
    })
    expect(governedMediaEvidenceFromPrePublicationReadiness(readiness)).toBe(
      "not-required"
    )
  })
})
