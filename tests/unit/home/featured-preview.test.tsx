import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { FeaturedPreviewSections } from "@/components/jnbk/home/featured-preview"
import { DiscoveryCartProvider } from "@/features/discovery-cart/cart-provider"
import { getDevelopmentFeaturedPreview } from "@/features/discovery-preview/fixtures"
import { getDictionary } from "@/lib/i18n/get-dictionary"

describe("development featured content", () => {
  it("renders deterministic listing then service fixtures without public environment labels", async () => {
    const dictionary = await getDictionary("en")
    const state = getDevelopmentFeaturedPreview("en", "development")

    if (state.status !== "ready") {
      throw new Error("Expected development fixtures to be ready")
    }

    const { container } = render(
      <DiscoveryCartProvider>
        <FeaturedPreviewSections
          state={state}
          dictionary={dictionary}
          locale="en"
        />
      </DiscoveryCartProvider>
    )
    const headings = screen.getAllByRole("heading", { level: 2 })

    expect(headings.map((heading) => heading.textContent)).toEqual([
      dictionary.featuredListingsTitle,
      dictionary.featuredServicesTitle,
    ])
    expect(
      screen.queryByText(dictionary.previewDataLabel)
    ).not.toBeInTheDocument()
    expect(
      container.querySelectorAll('[data-legacy-media-ratio="7:6"]')
    ).toHaveLength(5)
    expect(
      container.querySelectorAll('[data-legacy-media-ratio="6:5"]')
    ).toHaveLength(5)
    expect(
      container.querySelectorAll('[data-listing-outer-card="transparent"]')
    ).toHaveLength(5)
    const listingGrid = container.querySelector(
      '[data-featured-grid="listings"]'
    )
    const serviceGrid = container.querySelector(
      '[data-featured-grid="services"]'
    )

    for (const grid of [listingGrid, serviceGrid]) {
      expect(grid).toHaveClass(
        "auto-cols-[calc(100%-2.75rem)]",
        "overflow-x-auto",
        "overflow-y-visible",
        "[contain:inline-size]",
        "min-[768px]:grid-cols-3",
        "min-[1024px]:grid-cols-4",
        "min-[1360px]:grid-cols-5",
        "min-[768px]:overflow-visible"
      )
      expect(grid).not.toHaveClass("[contain:layout_paint]")
    }
    expect(container.textContent).not.toMatch(
      /development preview|\bpreview\b|\bdemo\b|\bfixture\b|\bplaceholder\b/i
    )
    expect(container.textContent).not.toMatch(
      /today's deals|free shipping|discount|rating|verified|guarantee/i
    )
  })

  it("omits fixtures in production and test environments", () => {
    expect(getDevelopmentFeaturedPreview("en", "production")).toEqual({
      status: "empty",
    })
    expect(getDevelopmentFeaturedPreview("ar", "production")).toEqual({
      status: "empty",
    })
    expect(getDevelopmentFeaturedPreview("en", "test")).toEqual({
      status: "empty",
    })
  })

  it("renders loading, omits empty, and bounds error states", async () => {
    const dictionary = await getDictionary("en")
    const { container, rerender } = render(
      <FeaturedPreviewSections
        state={{ status: "loading" }}
        dictionary={dictionary}
        locale="en"
      />
    )

    expect(
      screen.getByLabelText(dictionary.previewListingsLoadingLabel)
    ).toBeInTheDocument()
    expect(
      screen.getByLabelText(dictionary.previewServicesLoadingLabel)
    ).toBeInTheDocument()
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(
      50
    )
    expect(
      container.querySelector('[data-featured-grid="loading-listings"]')
    ).toBeInTheDocument()
    expect(
      container.querySelector('[data-featured-grid="loading-services"]')
    ).toBeInTheDocument()

    rerender(
      <FeaturedPreviewSections
        state={{ status: "empty" }}
        dictionary={dictionary}
        locale="en"
      />
    )
    expect(container).toBeEmptyDOMElement()

    rerender(
      <FeaturedPreviewSections
        state={{ status: "error" }}
        dictionary={dictionary}
        locale="en"
      />
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      dictionary.previewErrorTitle
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      dictionary.previewErrorDescription
    )
  })

  it("omits a ready state when both result groups are empty", async () => {
    const dictionary = await getDictionary("en")
    const { container } = render(
      <DiscoveryCartProvider>
        <FeaturedPreviewSections
          state={{ status: "ready", listings: [], services: [] }}
          dictionary={dictionary}
          locale="en"
        />
      </DiscoveryCartProvider>
    )

    expect(container).toBeEmptyDOMElement()
  })

  it("uses genuine Arabic fixture copy and a localized loading label", async () => {
    const dictionary = await getDictionary("ar")
    const state = getDevelopmentFeaturedPreview("ar", "development")

    if (state.status !== "ready") {
      throw new Error("Expected Arabic development fixtures to be ready")
    }

    expect(state.listings[0]?.title).toBe("طقم قهوة نحاسي تراثي")
    expect(state.services[0]?.title).toBe("تصوير منتجات للمتاجر الصغيرة")
    expect(dictionary.previewLoadingLabel).toBe("جارٍ تحميل المحتوى المميز")
  })
})
