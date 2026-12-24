import { describe, expect, it } from "vitest"

import {
  getTaxonomyBreadcrumb,
  listTaxonomyChildren,
  listTaxonomyRoots,
} from "@/lib/taxonomy/registry"

describe("taxonomy registry", () => {
  it("fails closed by default and exposes candidate roots only with explicit access", () => {
    expect(() => listTaxonomyRoots("shop", "en")).toThrow()
    expect(
      listTaxonomyRoots("shop", "en", "candidate-review")
    ).toHaveLength(5)
    expect(
      listTaxonomyRoots("services", "ar", "candidate-review")
    ).toHaveLength(10)
  })

  it("preserves hierarchy and stable keys", () => {
    const children = listTaxonomyChildren(
      "shop",
      "electronics",
      "en",
      "candidate-review"
    )
    expect(children.length).toBeGreaterThan(0)
    expect(
      getTaxonomyBreadcrumb(
        "services",
        "programming-tech.website-development",
        "en",
        "candidate-review"
      ).map((item) => item.key)
    ).toEqual([
      "programming-tech",
      "programming-tech.website-development",
    ])
  })
})
