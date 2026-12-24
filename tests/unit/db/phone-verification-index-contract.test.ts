import { describe, expect, it } from "vitest"

import { COLLECTION_REGISTRY } from "@/lib/db/collection-names"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"

describe("phone verification index contract", () => {
  it("registers restricted writable challenge and evidence collections", () => {
    expect(COLLECTION_REGISTRY.phone_verification_challenges).toMatchObject({
      category: "active_security_governance",
      writesEnabled: true,
    })
    expect(COLLECTION_REGISTRY.phone_verification_evidence).toMatchObject({
      category: "active_security_governance",
      writesEnabled: true,
    })
  })

  it("allows only one active challenge and one current evidence per purpose", () => {
    expect(
      INDEX_MANIFEST.find((item) => item.name === "uq_phone_challenges_id")
    ).toMatchObject({
      collection: "phone_verification_challenges",
      keys: { challengeId: 1 },
      unique: true,
    })
    expect(
      INDEX_MANIFEST.find(
        (item) => item.name === "uq_phone_challenges_owner_active"
      )
    ).toMatchObject({
      collection: "phone_verification_challenges",
      keys: { ownerUserId: 1, purpose: 1 },
      unique: true,
      partialFilterExpression: {
        status: {
          $in: [
            "DISPATCHING",
            "PENDING",
            "VERIFYING",
            "DELIVERY_UNCERTAIN",
            "VERIFICATION_UNCERTAIN",
          ],
        },
      },
    })
    expect(
      INDEX_MANIFEST.find((item) => item.name === "uq_phone_evidence_id")
    ).toMatchObject({
      collection: "phone_verification_evidence",
      keys: { evidenceId: 1 },
      unique: true,
    })
    expect(
      INDEX_MANIFEST.find(
        (item) => item.name === "uq_phone_evidence_owner_current"
      )
    ).toMatchObject({
      collection: "phone_verification_evidence",
      keys: { ownerUserId: 1, purpose: 1 },
      unique: true,
      partialFilterExpression: { status: "CURRENT" },
    })
    expect(
      INDEX_MANIFEST.find(
        (item) => item.name === "uq_phone_challenges_digest_active"
      )
    ).toMatchObject({
      collection: "phone_verification_challenges",
      keys: { canonicalPhoneDigest: 1, purpose: 1 },
      unique: true,
    })
  })

  it("uses TTL only on purgeAfter", () => {
    for (const name of [
      "ttl_phone_challenges_purge",
      "ttl_phone_evidence_purge",
    ]) {
      expect(INDEX_MANIFEST.find((item) => item.name === name)).toMatchObject({
        keys: { purgeAfter: 1 },
        expireAfterSeconds: 0,
      })
    }
  })
})
