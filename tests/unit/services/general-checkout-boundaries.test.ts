import { describe, expect, it, afterEach, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { MongoClient } from "mongodb"
import {
  checkoutPublication,
  checkoutSelection,
  syntheticCheckoutPolicy,
} from "@/tests/helpers/general-checkout-fixtures"
import {
  checkoutMoney,
  checkoutReferenceMoney,
} from "@/features/checkout/checkout-money"
import {
  newCheckoutCommand,
  restorePendingCheckout,
  restorePendingCheckoutCancellation,
} from "@/features/checkout/checkout-api-client"
import {
  checkoutFeatureSchema,
  publicationCheckoutV2Schema,
} from "@/lib/contracts/services/managed-checkout-v2"
import {
  checkoutRetention,
  publicationCheckoutPolicySchema,
} from "@/lib/domain/services/checkout/policy"
import {
  preparePublicationTerms,
  checkoutReleaseSet,
  publicationCheckoutSnapshotSchema,
} from "@/lib/domain/services/checkout/publication-selection"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  parsePublicationCheckoutRecord,
  isCheckoutRetained,
} from "@/lib/db/repositories/managed-service-checkout.repository"
import {
  installCheckoutTestPolicy,
  resolveCheckoutTestPolicy,
} from "@/lib/services/checkout/checkout-test-policy-seam"

afterEach(() => vi.unstubAllEnvs())
const source = checkoutPublication().snapshot,
  selection = checkoutSelection(source),
  now = new Date(),
  policy = syntheticCheckoutPolicy(source, now)
function record() {
  const releaseSet = checkoutReleaseSet(source)
  const snapshot = publicationCheckoutSnapshotSchema.parse({
    schemaVersion: 2,
    canonicalizationVersion: source.canonicalizationVersion,
    sourceKind: "publication",
    binding: {
      clientUserId: "55555555-5555-4555-8555-555555555555",
      providerUserId: source.snapshot.ownerUserId,
      providerProfileId: source.snapshot.providerProfileId,
      serviceId: source.snapshot.serviceId,
      publicationId: source.snapshot.publicationId,
      publicationRevision: source.snapshot.revision,
      publicationHash: source.publicationSnapshotHash,
      sourceToken: selection.sourceToken,
      sourceTitle: source.snapshot.content.title,
      providerDisplayName: source.snapshot.providerPublicSnapshot.displayLabel,
    },
    terms: preparePublicationTerms(source, selection, policy, "test"),
    frozenAt: now.toISOString(),
    provenance: {
      sourceSchemaVersion: 2,
      resolvedSchemaHash: source.resolvedSchemaSnapshotHash,
      releaseSet,
      sourcePolicyVersions: source.snapshot.policyAuthority,
      gigSchemaId: releaseSet.gigSchema.id,
      gigSchemaVersion: releaseSet.gigSchema.version,
      gigSchemaArtifactSha256: releaseSet.gigSchema.artifactSha256,
      bundleId: releaseSet.bundle.id,
      bundleVersion: releaseSet.bundle.version,
      bundleArtifactSha256: releaseSet.bundle.artifactSha256,
      sourcePricingPolicyVersion:
        source.snapshot.policyAuthority.pricingPolicyVersion,
      checkoutPolicyVersion: policy.version,
      retentionPolicyVersion: policy.retention.version,
    },
  })
  return {
    sessionId: randomUUID(),
    sourceKind: "publication" as const,
    clientUserId: snapshot.binding.clientUserId,
    providerUserId: snapshot.binding.providerUserId,
    intentId: randomUUID(),
    selectionDigest: digestCanonicalRequest(selection),
    snapshot,
    snapshotHash: hashCanonicalJson(snapshot),
    state: "draft" as const,
    version: 1,
    createdAt: now,
    expiresAt: new Date(now.getTime() + policy.checkoutLifetimeMs),
    cancelledAt: null,
    retention: checkoutRetention(policy, "managed_service_checkout", now),
    evidenceHorizons: {
      retryUntil: new Date(now.getTime() + policy.retention.idempotencyMs),
      auditUntil: new Date(now.getTime() + policy.retention.auditMs),
    },
  }
}
describe("checkout retained evidence and browser recovery boundaries", () => {
  it("parses exact retained evidence and rejects changed identity, digest, time, version and monetary evidence", () => {
    const valid = record()
    expect(parsePublicationCheckoutRecord(valid)).toEqual(valid)
    for (const altered of [
      { ...valid, clientUserId: valid.providerUserId },
      { ...valid, selectionDigest: "0".repeat(64) },
      { ...valid, snapshotHash: `sha256:${"0".repeat(64)}` },
      { ...valid, version: 2 },
      { ...valid, expiresAt: valid.createdAt },
      { ...valid, cancelledAt: now },
      {
        ...valid,
        evidenceHorizons: {
          ...valid.evidenceHorizons,
          retryUntil: valid.createdAt,
        },
      },
      {
        ...valid,
        retention: {
          ...valid.retention,
          retentionClass: "managed_service_audit",
        },
      },
    ])
      expect(() => parsePublicationCheckoutRecord(altered)).toThrow()
    const changed = record()
    changed.snapshot.terms.subtotal.amountMinor = "1"
    changed.snapshotHash = hashCanonicalJson(changed.snapshot)
    expect(() => parsePublicationCheckoutRecord(changed)).toThrow()
    const delivery = record()
    delivery.snapshot.terms.delivery.estimatedWorkDays++
    delivery.snapshotHash = hashCanonicalJson(delivery.snapshot)
    expect(() => parsePublicationCheckoutRecord(delivery)).toThrow()
  })
  it("keeps legal-hold retention separate from ordinary evidence expiry", () => {
    const r = record(),
      end = r.retention.purgeAfter
    expect(isCheckoutRetained(r.retention, new Date(end.getTime() - 1))).toBe(
      true
    )
    expect(isCheckoutRetained(r.retention, end)).toBe(false)
    expect(isCheckoutRetained({ ...r.retention, legalHold: true }, end)).toBe(
      true
    )
  })
  it("never formats signed-int64 money through floating point", () => {
    expect(
      checkoutMoney(
        {
          amountMinor: "9223372036854775807",
          currencyCode: "SAR",
          minorUnitExponent: 2,
        },
        "en"
      )
    ).toContain("92,233,720,368,547,758.07")
    expect(
      checkoutMoney(
        { amountMinor: "105", currencyCode: "SAR", minorUnitExponent: 2 },
        "en"
      )
    ).toContain("1.05")
    expect(checkoutReferenceMoney("1000.5", "SAR", "en")).toContain("1,000.50")
    expect(
      checkoutMoney(
        {
          amountMinor: "9223372036854775807",
          currencyCode: "SAR",
          minorUnitExponent: 2,
        },
        "ar"
      )
    ).not.toContain("NaN")
    expect(checkoutReferenceMoney("1e3", "SAR", "en")).toBe("—")
  })
  it("restores the exact same bounded create identity and body, while a new explicit command gets a distinct intent", () => {
    const command = newCheckoutCommand(selection),
      restored = restorePendingCheckout(
        JSON.stringify(command),
        selection.serviceId
      )
    expect(restored).toEqual(command)
    expect(newCheckoutCommand(selection).idempotencyKey).not.toBe(
      command.idempotencyKey
    )
    expect(JSON.parse(newCheckoutCommand(selection).body).intentId).not.toBe(
      JSON.parse(command.body).intentId
    )
    expect(
      restorePendingCheckout(JSON.stringify(command), randomUUID())
    ).toBeNull()
    for (const raw of [
      "{broken",
      "x".repeat(10001),
      JSON.stringify({ ...command, path: "https://foreign.invalid" }),
      JSON.stringify({
        ...command,
        body: JSON.stringify({
          ...JSON.parse(command.body),
          providerUserId: randomUUID(),
        }),
      }),
    ])
      expect(restorePendingCheckout(raw, selection.serviceId)).toBeNull()
  })
  it("only restores exact owner-session cancellation references and strict CAS body", () => {
    const id = randomUUID(),
      command = {
        path: `/api/v1/checkout-sessions/${id}/cancel`,
        idempotencyKey: randomUUID(),
        body: JSON.stringify({
          expectedVersion: 1,
          snapshotHash: `sha256:${"a".repeat(64)}`,
        }),
      }
    expect(
      restorePendingCheckoutCancellation(JSON.stringify(command), id)
    ).toEqual(command)
    expect(
      restorePendingCheckoutCancellation(JSON.stringify(command), randomUUID())
    ).toBeNull()
    expect(
      restorePendingCheckoutCancellation(
        JSON.stringify({
          ...command,
          body: JSON.stringify({
            expectedVersion: 1,
            snapshotHash: null,
            state: "paid",
          }),
        }),
        id
      )
    ).toBeNull()
  })
  it("preserves canonical eighty-character feature integers and rejects negative zero and duplicate options", () => {
    const feature = {
      key: "pages",
      labels: null,
      value: { kind: "integer", value: "9".repeat(80) },
    }
    expect(checkoutFeatureSchema.safeParse(feature).success).toBe(true)
    expect(
      checkoutFeatureSchema.safeParse({
        ...feature,
        value: { kind: "integer", value: "-0" },
      }).success
    ).toBe(false)
    expect(
      checkoutFeatureSchema.safeParse({
        ...feature,
        value: { kind: "multi", optionKeys: ["one", "one"] },
      }).success
    ).toBe(false)
  })
  it.each(["", "NaN", "1e10", "-1", "9223372036854775808"])(
    "invalid aggregate %s is safely rejected without throwing a bigint conversion error",
    (amount) => {
      expect(() =>
        publicationCheckoutPolicySchema.safeParse({
          ...policy,
          maximumSubtotalMinor: amount,
        })
      ).not.toThrow()
      expect(
        publicationCheckoutPolicySchema.safeParse({
          ...policy,
          maximumSubtotalMinor: amount,
        }).success
      ).toBe(false)
    }
  )
  it("requires the exact owned Mongo capability rather than a loopback URL or test environment", async () => {
    vi.stubEnv("APP_ENV", "test")
    vi.stubEnv("NODE_ENV", "test")
    const client = new MongoClient("mongodb://127.0.0.1:27017/jnbk_v2_test")
    expect(resolveCheckoutTestPolicy(client)).toBeNull()
    expect(() => installCheckoutTestPolicy(client, policy)).toThrow()
    await client.close()
  })
  it("requires null financial outputs and rejects authority evidence from the private DTO", () => {
    expect(
      publicationCheckoutV2Schema.safeParse({
        ...record(),
        fees: 0,
        tax: 0,
        payableTotal: "1",
        beneficiary: {},
      }).success
    ).toBe(false)
  })
})
