import { describe, expect, it } from "vitest"

import {
  createServicePublicationPolicy,
  findServicePublicationPolicy,
  SERVICE_PUBLICATION_POLICIES,
  SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
  SERVICE_PUBLICATION_POLICY_VERSION_AUTOMATIC_V1,
} from "@/lib/domain/services/gigs/publication-policy"

describe("Service publication policy authority", () => {
  it("registers only the immutable automatic ZERO_MEDIA_ONLY policy", () => {
    expect(SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1).toEqual({
      policyVersion: "service-publication-automatic-v1",
      approvalState: "APPROVED",
      moderationRequired: false,
      directActivationAllowed: true,
      reactiveEnforcementRequired: true,
      mediaEligibilityMode: "ZERO_MEDIA_ONLY",
    })
    expect(Object.isFrozen(SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1)).toBe(true)
    expect(Object.isFrozen(SERVICE_PUBLICATION_POLICIES)).toBe(true)
    expect(SERVICE_PUBLICATION_POLICIES).toHaveLength(1)
    expect(
      findServicePublicationPolicy(
        SERVICE_PUBLICATION_POLICY_VERSION_AUTOMATIC_V1
      )
    ).toBe(SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1)
    expect(
      findServicePublicationPolicy("service-publication-governed-v1")
    ).toBeNull()
  })

  it.each([
    ["unknown field", { unexpected: true }],
    ["malformed version", { policyVersion: "Service Publication" }],
    ["unknown approval", { approvalState: "REVIEWED" }],
    ["unknown media mode", { mediaEligibilityMode: "ANY_MEDIA" }],
    [
      "two activation paths",
      { moderationRequired: true, directActivationAllowed: true },
    ],
    [
      "no activation path",
      { moderationRequired: false, directActivationAllowed: false },
    ],
    [
      "direct activation without reactive enforcement",
      { reactiveEnforcementRequired: false },
    ],
  ] as const)("rejects %s", (_label, override) => {
    expect(() =>
      createServicePublicationPolicy({
        ...SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
        ...override,
      } as never)
    ).toThrow(TypeError)
  })

  it("requires reactive enforcement even on a provisional direct policy", () => {
    expect(() =>
      createServicePublicationPolicy({
        ...SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
        approvalState: "PROVISIONAL",
        reactiveEnforcementRequired: false,
      })
    ).toThrow(TypeError)
  })

  it("does not retain a mutable caller object", () => {
    const input = {
      ...SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
      approvalState: "PROVISIONAL" as const,
    }
    const policy = createServicePublicationPolicy(input)
    input.policyVersion = "mutated-after-creation"
    expect(policy.policyVersion).toBe(
      SERVICE_PUBLICATION_POLICY_VERSION_AUTOMATIC_V1
    )
  })
})
