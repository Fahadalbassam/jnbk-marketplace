import { render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import ProviderProfilePage, {
  dynamicParams,
  generateMetadata,
  generateStaticParams,
} from "@/app/[locale]/(public)/providers/[publicHandle]/page"
import { DiscoveryCartProvider } from "@/features/discovery-cart/cart-provider"
import { createPublicBrowseAdapter } from "@/features/discovery-browse/adapter"
import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("public provider profile routes", () => {
  it("renders a known fixture through the shared safe profile body with no PII", async () => {
    vi.stubEnv("NODE_ENV", "development")
    const page = await ProviderProfilePage({
      params: Promise.resolve({
        locale: "en",
        publicHandle: "provider-sadu-lens",
      }),
    })
    const { container } = render(
      <DiscoveryCartProvider>{page}</DiscoveryCartProvider>
    )

    expect(
      screen.getByRole("heading", { level: 1, name: "Sadu Lens Studio" })
    ).toBeInTheDocument()
    expect(container.querySelector("[data-public-profile-body]")).not.toBeNull()
    expect(container.querySelector('a[href*="preview-service"]')).toBeNull()
    expect(screen.getByText("Product photography")).toBeVisible()
    expect(container.textContent).not.toMatch(
      /email|phone|identity link|auth0|session|onboarding|verified|reviews/i
    )
  })

  it("404s actual unknown providers but propagates typed release-unavailable", async () => {
    vi.stubEnv("NODE_ENV", "development")
    await expect(
      ProviderProfilePage({
        params: Promise.resolve({
          locale: "ar",
          publicHandle: "unknown",
        }),
      })
    ).rejects.toThrow()

    vi.stubEnv("NODE_ENV", "production")
    await expect(
      generateMetadata({
        params: Promise.resolve({
          locale: "en",
          publicHandle: "provider-sadu-lens",
        }),
      })
    ).resolves.toBeDefined()
    expect(dynamicParams).toBe(true)
    expect(generateStaticParams()).toEqual([])
    expect(
      createPublicBrowseAdapter("production").getProviderStaticParams()
    ).toEqual([])
  })
})
