// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import type { MongoClient } from "mongodb"
import { installBrowserProofMongoClient } from "@/lib/db/browser-proof-client-seam"
import {
  installManagedOfferTestPolicy,
  resolveManagedOfferTestPolicy,
} from "@/lib/services/offers/managed-offer-test-policy-seam"
import { syntheticManagedOfferPolicy } from "@/tests/helpers/managed-offer-fixtures"
afterEach(() => vi.unstubAllEnvs())
describe("owned synthetic managed policy capability", () => {
  it("requires the exact owned client and cannot be activated by flags or production", () => {
    vi.stubEnv("APP_ENV", "test")
    vi.stubEnv("NODE_ENV", "test")
    const client = {} as MongoClient,
      foreign = {} as MongoClient,
      policy = syntheticManagedOfferPolicy(new Date())
    expect(resolveManagedOfferTestPolicy(client)).toBeNull()
    expect(() => installManagedOfferTestPolicy(client, policy)).toThrow()
    const disposeMongo = installBrowserProofMongoClient(client)
    let disposePolicy: (() => void) | undefined
    try {
      expect(() => installManagedOfferTestPolicy(foreign, policy)).toThrow()
      disposePolicy = installManagedOfferTestPolicy(client, policy)
      expect(resolveManagedOfferTestPolicy(client)?.version).toBe(
        policy.version
      )
      expect(resolveManagedOfferTestPolicy(foreign)).toBeNull()
      vi.stubEnv("NODE_ENV", "production")
      expect(resolveManagedOfferTestPolicy(client)).toBeNull()
      expect(() => installManagedOfferTestPolicy(client, policy)).toThrow()
    } finally {
      disposePolicy?.()
      disposeMongo()
    }
  })
})
