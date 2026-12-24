import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

describe("T2B9 services web vertical guardrails", () => {
  it("loads public services browse from the API route layer", () => {
    const page = readFileSync("app/[locale]/(public)/services/page.tsx", "utf8")
    expect(page).toContain("browsePublicServicesFromApi")
    expect(page).not.toMatch(
      /SERVICE_RECORDS|getDevelopmentServicesBrowseRecords\(\)[\s\S]*result/u
    )

    const loader = readFileSync(
      "features/discovery-browse/public-services-browse.ts",
      "utf8"
    )
    expect(loader).toContain("loadConfig().runtime.appOrigin")
    expect(loader).not.toContain('new URL("http://localhost/api/v1/services")')
  })

  it("uses canonical public service detail route", () => {
    const card = readFileSync(
      "components/jnbk/marketplace/service-card.tsx",
      "utf8"
    )
    expect(card).toContain("/services/${service.id}")
    expect(card).not.toContain("/services/posts/")

    const loader = readFileSync(
      "features/discovery-browse/public-service-detail-loader.ts",
      "utf8"
    )
    expect(loader).toContain("loadConfig().runtime.appOrigin")
    expect(loader).not.toContain("http://localhost/api/v1/services/")
  })

  it("forwards only public GET request-security evidence", async () => {
    const { projectPublicReadRequestHeaders } = await import(
      "@/features/discovery-browse/public-read-request-headers"
    )
    const projected = projectPublicReadRequestHeaders(
      new Headers({
        host: "www.jnbk.sa",
        "x-forwarded-host": "www.jnbk.sa",
        "x-forwarded-for": "203.0.113.10",
        "cf-connecting-ip": "203.0.113.10",
        "x-jnbk-ingress": "trusted-marker",
        authorization: "Bearer private",
        cookie: "private=session",
      })
    )

    expect(Object.fromEntries(projected)).toEqual({
      "cf-connecting-ip": "203.0.113.10",
      host: "www.jnbk.sa",
      "x-forwarded-for": "203.0.113.10",
      "x-forwarded-host": "www.jnbk.sa",
      "x-jnbk-ingress": "trusted-marker",
    })
    expect(projected.has("authorization")).toBe(false)
    expect(projected.has("cookie")).toBe(false)
  })

  it("formats public DTO prices as major-unit decimals", async () => {
    const { formatPublicServiceMoney } = await import(
      "@/features/discovery-browse/public-service-money"
    )

    expect(formatPublicServiceMoney("100", "SAR", "en")).toMatch(
      /SAR\s*100/u
    )
    expect(formatPublicServiceMoney("100.50", "SAR", "en")).toMatch(
      /SAR\s*100\.5/u
    )
    expect(formatPublicServiceMoney("invalid", "SAR", "en")).toBe(
      "invalid SAR"
    )
  })

  it("does not introduce forbidden AI or preview dashboard copy", () => {
    const paths = [
      "components/jnbk/services/service-lifecycle-panel.tsx",
      "components/jnbk/marketplace/public-service-detail.tsx",
      "components/jnbk/browse/services-browse-error.tsx",
    ]
    for (const path of paths) {
      const source = readFileSync(path, "utf8").toLowerCase()
      expect(source).not.toMatch(
        /command center|control center|live preview|ai powered/
      )
    }
  })

  it("wires owner lifecycle commands through the API client", () => {
    const client = readFileSync(
      "components/jnbk/services/services-api-client.ts",
      "utf8"
    )
    expect(client).toContain("submitServicePublication")
    expect(client).toContain("pauseServicePublication")
    expect(client).toContain("resumeServicePublication")
    expect(client).toContain("startServiceReplacement")
    expect(client).toContain("archiveServiceGig")
    expect(client).not.toMatch(/pending moderator|submitted for approval/i)
  })

  it("keeps newly created active accounts eligible to start replacement", () => {
    const runtime = readFileSync(
      "lib/services/gigs/service-owner-lifecycle-runtime.ts",
      "utf8"
    )
    expect(runtime).toContain("user.value.deletedAt !== undefined")
    expect(runtime).not.toContain("user.value.deletedAt !== null")
  })
})
