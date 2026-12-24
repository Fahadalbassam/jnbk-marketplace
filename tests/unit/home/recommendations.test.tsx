import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { RecommendedForYou } from "@/components/jnbk/home/recommended-for-you"
import { DiscoveryCartProvider } from "@/features/discovery-cart/cart-provider"
import { developmentRecommendationProvider } from "@/features/recommendations/provider"
import { parseInternalUserId } from "@/lib/db/object-id"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const userId = parseInternalUserId(
  "10000000-0000-4000-8000-000000000001"
)

describe("authenticated-only development recommendations", () => {
  it("selects the same route-backed public records deterministically", () => {
    const first = developmentRecommendationProvider.getRecommendations(
      "en",
      userId,
      "development"
    )
    const second = developmentRecommendationProvider.getRecommendations(
      "en",
      userId,
      "development"
    )

    expect(first).toEqual(second)
    expect(first?.listing.id).toMatch(/^preview-listing-/)
    expect(first?.service.id).toMatch(/^preview-service-/)
    expect(first?.provider.providerId).toMatch(/^provider-/)
    expect(JSON.stringify(first)).not.toContain(userId)
  })

  it("omits recommendations outside development", () => {
    expect(
      developmentRecommendationProvider.getRecommendations(
        "en",
        userId,
        "production"
      )
    ).toBeUndefined()
    expect(
      developmentRecommendationProvider.getRecommendations(
        "ar",
        userId,
        "test"
      )
    ).toBeUndefined()
  })

  it("renders only public card data without fixture labels or internal identity", async () => {
    const dictionary = await getDictionary("en")
    const selection =
      developmentRecommendationProvider.getRecommendations(
        "en",
        userId,
        "development"
      )
    if (!selection) {
      throw new Error("Expected development recommendations")
    }

    const { container } = render(
      <DiscoveryCartProvider>
        <RecommendedForYou
          locale="en"
          dictionary={dictionary}
          selection={selection}
        />
      </DiscoveryCartProvider>
    )

    expect(
      screen.getByRole("heading", { name: "Recommended for you" })
    ).toBeInTheDocument()
    expect(container.textContent).not.toContain(userId)
    expect(container.textContent).not.toMatch(/\bdemo\b|\bfixture\b/i)
    expect(container.querySelector("[data-provider-card]")).not.toBeNull()
  })
})
