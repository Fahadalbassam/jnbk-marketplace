import { describe, expect, it } from "vitest"

import { createPublicBrowseAdapter } from "@/features/discovery-browse/adapter"
import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"

describe("public browse adapter shell", () => {
  it("keeps service truth API-backed while retaining development shop and provider aids", () => {
    for (const environment of ["development", "test"] as const) {
      const adapter = createPublicBrowseAdapter(environment)
      expect(adapter.browseShop("en", {}).records).toHaveLength(5)
      expect(adapter.browseServices("en", {}).records).toEqual([])
      expect(
        adapter.browseProviders("en", { view: "providers" }).records
      ).toHaveLength(5)
    }
  })

  it("serves published services browse in production and keeps missing providers distinct", () => {
    const adapter = createPublicBrowseAdapter("production")
    expect(adapter.browseServices("ar", {}).records).toHaveLength(0)
    expect(adapter.browseServices("ar", {}).categories.length).toBeGreaterThan(0)
    expect(adapter.browseProviders("en", { view: "providers" }).records).toHaveLength(0)
    expect(adapter.getProvider("en", "provider-sadu-lens")).toBeUndefined()
    expect(adapter.getProviderStaticParams()).toEqual([])

    expect(() => adapter.browseShop("en", {})).toThrow(
      TaxonomyReleaseUnavailableError
    )

    const available = createPublicBrowseAdapter("test")
    expect(
      available.browseShop("en", { category: "electronics" }).records
    ).toEqual([])
    expect(available.getProvider("en", "unknown-provider")).toBeUndefined()
  })
})
