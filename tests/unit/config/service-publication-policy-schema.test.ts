import { describe, expect, it } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"
import {
  resolveServicePublicationPolicyConfig,
  servicePublicationPolicyEnvFields,
} from "@/lib/config/service-publication-policy-schema"
import { resolveServiceRetentionConfig } from "@/lib/config/service-retention-schema"
import { SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20 } from "@/lib/domain/services/gigs/retention-policy"

const NO_RETENTION = Object.freeze({
  policySet: null,
  publicationPolicySet: null,
})

describe("Service publication policy configuration", () => {
  it("exposes policy selectors only and no runtime activation switch", () => {
    expect(Object.keys(servicePublicationPolicyEnvFields)).toEqual([
      "JNBK_SERVICE_PUBLICATION_POLICY_VERSION",
      "JNBK_SERVICE_CONTACT_POLICY_VERSION",
    ])
  })

  it.each([undefined, "", "   "])(
    "keeps missing selectors hard-off for %s",
    (value) => {
      const config = resolveServicePublicationPolicyConfig(
        {
          JNBK_SERVICE_PUBLICATION_POLICY_VERSION: value,
          JNBK_SERVICE_CONTACT_POLICY_VERSION: value,
        },
        "production",
        NO_RETENTION
      )

      expect(config.runtimeEnabled).toBe(false)
      expect(config.policyAuthorityComplete).toBe(false)
      expect(config.publicationPolicy).toBeNull()
      expect(config.contactPolicy).toBeNull()
      expect(config.publicationRetentionPolicySet).toBeNull()
    }
  )

  it("selects the approved ZERO_MEDIA_ONLY identity without enabling runtime", () => {
    const config = resolveServicePublicationPolicyConfig(
      {
        JNBK_SERVICE_PUBLICATION_POLICY_VERSION:
          "service-publication-automatic-v1",
      },
      "production",
      NO_RETENTION
    )

    expect(config.publicationPolicy?.policyVersion).toBe(
      "service-publication-automatic-v1"
    )
    expect(config.publicationPolicy?.mediaEligibilityMode).toBe(
      "ZERO_MEDIA_ONLY"
    )
    expect(config.policyAuthorityComplete).toBe(false)
    expect(config.runtimeEnabled).toBe(false)
  })

  it("reports approved media definitions without promoting inactive registries", () => {
    const config = resolveServicePublicationPolicyConfig(
      {},
      "production",
      NO_RETENTION
    )

    expect(config.serviceMediaAuthority).toEqual({
      purpose: {
        definitionVersion: "service-media-policy-v1",
        activeVersion: null,
      },
      objectRetention: {
        definitionVersion: "service-media-byte-retention-v1",
        activeVersion: null,
      },
      evidenceRetention: {
        definitionVersion: "service-media-governance-evidence-v1",
        activeVersion: null,
      },
    })
  })

  it.each([
    [
      "publication",
      {
        JNBK_SERVICE_PUBLICATION_POLICY_VERSION:
          "service-publication-secret-sentinel",
      },
      "JNBK_SERVICE_PUBLICATION_POLICY_VERSION",
      "service-publication-secret-sentinel",
    ],
    [
      "contact",
      { JNBK_SERVICE_CONTACT_POLICY_VERSION: "contact-secret-sentinel" },
      "JNBK_SERVICE_CONTACT_POLICY_VERSION",
      "contact-secret-sentinel",
    ],
  ] as const)(
    "fails boot for an unknown %s selector without echoing its value",
    (_label, env, key, sentinel) => {
      try {
        resolveServicePublicationPolicyConfig(env, "production", NO_RETENTION)
        throw new Error("expected configuration failure")
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigValidationError)
        expect((error as Error).message).toContain(key)
        expect((error as Error).message).not.toContain(sentinel)
      }
    }
  )

  it("does not treat the historical three-class retention set as publication authority", () => {
    const retention = resolveServiceRetentionConfig(
      {
        JNBK_SERVICE_RETENTION_POLICY_VERSION:
          SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
      },
      "production"
    )
    const config = resolveServicePublicationPolicyConfig(
      {
        JNBK_SERVICE_PUBLICATION_POLICY_VERSION:
          "service-publication-automatic-v1",
      },
      "production",
      retention
    )

    expect(retention.policySet?.policyVersion).toBe(
      SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20
    )
    expect(retention.publicationPolicySet).toBeNull()
    expect(config.publicationRetentionPolicySet).toBeNull()
    expect(config.policyAuthorityComplete).toBe(false)
  })
})
