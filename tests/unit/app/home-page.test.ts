import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

describe("localized Home", () => {
  it("renders HomeCarousel and the bounded featured-preview state", () => {
    const source = readFileSync("app/[locale]/(public)/page.tsx", "utf8")
    expect(source).toContain("HomeCarousel")
    expect(source).not.toContain("PatternHero")
    expect(source).toContain("FeaturedPreviewSections")
    expect(source).toContain("getDevelopmentFeaturedPreview")
    expect(source).toContain("getCurrentViewerPrincipal")
    expect(source).toContain("RecommendedForYou")
    expect(source).toMatch(/const recommendations = principal\s*\?/)
    expect(source).not.toContain("FoundationPlaceholder")
    expect(source).not.toContain("auth0")
    expect(source).not.toContain("login")
    expect(source).not.toContain("preview-listing-")
    expect(source).not.toMatch(/useSession|useEffect|fetch\(|\/api\//)
  })

  it("does not keep a duplicate root page route", () => {
    expect(() => readFileSync("app/page.tsx", "utf8")).toThrow()
  })
})
