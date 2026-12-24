import { existsSync, readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import ListingDetailPage, {
  generateMetadata as generateListingMetadata,
} from "@/app/[locale]/(public)/shop/posts/[id]/page"
import ServiceDetailPage, {
  generateMetadata as generateServiceMetadata,
} from "@/app/[locale]/(public)/services/posts/[id]/page"
import { DiscoveryCartProvider } from "@/features/discovery-cart/cart-provider"
import {
  getDevelopmentDetailStaticParams,
  getDevelopmentListingDetail,
  getDevelopmentServiceDetail,
} from "@/features/discovery-preview/detail-fixtures"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("development marketplace detail routes", () => {
  it("resolves known EN/AR fixtures and gates unknown or non-development data", () => {
    expect(
      getDevelopmentListingDetail(
        "en",
        "preview-listing-desk-organizer",
        "development"
      )?.title
    ).toBe("Handmade wooden desk organizer")
    expect(
      getDevelopmentListingDetail(
        "ar",
        "preview-listing-desk-organizer",
        "development"
      )?.title
    ).toBe("منظّم مكتب خشبي مصنوع يدويًا")
    expect(
      getDevelopmentServiceDetail(
        "en",
        "preview-service-product-photography",
        "development"
      )?.providerName
    ).toBe("Sadu Lens Studio")
    expect(
      getDevelopmentServiceDetail(
        "ar",
        "preview-service-product-photography",
        "development"
      )?.providerName
    ).toBe("استوديو عدسة السدو")

    expect(
      getDevelopmentListingDetail("en", "unknown", "development")
    ).toBeUndefined()
    expect(
      getDevelopmentServiceDetail("ar", "unknown", "development")
    ).toBeUndefined()
    expect(
      getDevelopmentListingDetail(
        "en",
        "preview-listing-desk-organizer",
        "production"
      )
    ).toBeUndefined()
    expect(
      getDevelopmentServiceDetail(
        "en",
        "preview-service-product-photography",
        "test"
      )
    ).toBeUndefined()
  })

  it("returns exact development allowlists and no production static params", () => {
    const listingParams = getDevelopmentDetailStaticParams(
      "listing",
      "development"
    )
    const serviceParams = getDevelopmentDetailStaticParams(
      "service",
      "development"
    )

    expect(listingParams).toHaveLength(10)
    expect(serviceParams).toHaveLength(10)
    expect(listingParams).toContainEqual({
      locale: "en",
      id: "preview-listing-brass-coffee-set",
    })
    expect(listingParams).toContainEqual({
      locale: "ar",
      id: "preview-listing-brass-coffee-set",
    })
    expect(serviceParams).toContainEqual({
      locale: "en",
      id: "preview-service-product-photography",
    })
    expect(serviceParams).toContainEqual({
      locale: "ar",
      id: "preview-service-product-photography",
    })
    for (const { locale, id } of listingParams) {
      expect(
        getDevelopmentListingDetail(locale, id, "development")
      ).toBeDefined()
    }
    for (const { locale, id } of serviceParams) {
      expect(
        getDevelopmentServiceDetail(locale, id, "development")
      ).toBeDefined()
    }
    expect(getDevelopmentDetailStaticParams("listing", "production")).toEqual(
      []
    )
    expect(getDevelopmentDetailStaticParams("service", "production")).toEqual(
      []
    )
  })

  it("renders known localized listing routes and keeps Add to Cart discovery-only", async () => {
    vi.stubEnv("NODE_ENV", "development")
    const user = userEvent.setup()
    const page = await ListingDetailPage({
      params: Promise.resolve({
        locale: "en",
        id: "preview-listing-desk-organizer",
      }),
    })
    const { container } = render(
      <DiscoveryCartProvider>{page}</DiscoveryCartProvider>
    )

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Handmade wooden desk organizer",
      })
    ).toBeInTheDocument()
    expect(container.querySelector("[data-detail-sidebar]")).toHaveAttribute(
      "data-detail-sidebar-width",
      "340"
    )
    expect(container.querySelector("[data-detail-sidebar]")).toHaveClass(
      "lg:sticky",
      "lg:top-24"
    )

    const addButton = screen.getByRole("button", { name: "Add to cart" })
    expect(addButton).toHaveClass("motion-safe:active:scale-[0.94]")
    await user.click(addButton)
    expect(screen.getByRole("button", { name: "In cart" })).toBeDisabled()
    expect(screen.getByRole("link", { name: "View cart" })).toHaveAttribute(
      "href",
      "/en/cart"
    )
    expect(container.textContent).not.toMatch(
      /buy now|checkout|payment|shipping|order now|escrow|refund|payout/i
    )
  })

  it("renders known Arabic service routes with localized safe guidance", async () => {
    vi.stubEnv("NODE_ENV", "development")
    const page = await ServiceDetailPage({
      params: Promise.resolve({
        locale: "ar",
        id: "preview-service-product-photography",
      }),
    })
    const { container } = render(
      <DiscoveryCartProvider>{page}</DiscoveryCartProvider>
    )

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "تصوير منتجات للمتاجر الصغيرة",
      })
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "لا يرتّب JNBK هذا التعاون الخدمي ولا يعالجه. أكّد النطاق والوقت والسعر والتواصل مباشرةً مع مقدم الخدمة."
      )
    ).toBeInTheDocument()
    expect(container.querySelector("[data-detail-sidebar]")).toHaveAttribute(
      "data-detail-sidebar-width",
      "340"
    )
    expect(container.querySelector("button")).toBeNull()
    expect(container.textContent).not.toMatch(
      /checkout|funding|payment|escrow|order now|zoom/i
    )
  })

  it("404s unknown fixture IDs and omits fixture metadata in production", async () => {
    vi.stubEnv("NODE_ENV", "development")

    await expect(
      ListingDetailPage({
        params: Promise.resolve({ locale: "en", id: "unknown" }),
      })
    ).rejects.toThrow()
    await expect(
      ServiceDetailPage({
        params: Promise.resolve({ locale: "ar", id: "unknown" }),
      })
    ).rejects.toThrow()

    vi.stubEnv("NODE_ENV", "production")

    await expect(
      generateListingMetadata({
        params: Promise.resolve({
          locale: "en",
          id: "preview-listing-desk-organizer",
        }),
      })
    ).resolves.toEqual({})
    await expect(
      generateServiceMetadata({
        params: Promise.resolve({
          locale: "ar",
          id: "preview-service-product-photography",
        }),
      })
    ).resolves.toEqual({})
  })

  it("uses Next 16 async params, notFound, and an exact shared shell", () => {
    const listingPath = "app/[locale]/(public)/shop/posts/[id]/page.tsx"
    const servicePath = "app/[locale]/(public)/services/posts/[id]/page.tsx"
    const shellPath = "components/jnbk/marketplace/detail-shell.tsx"

    expect(existsSync(listingPath)).toBe(true)
    expect(existsSync(servicePath)).toBe(true)

    const listingSource = readFileSync(listingPath, "utf8")
    const serviceSource = readFileSync(servicePath, "utf8")
    const shellSource = readFileSync(shellPath, "utf8")

    for (const source of [listingSource, serviceSource]) {
      expect(source).toContain(
        "params: Promise<{ locale: string; id: string }>"
      )
      expect(source).toContain(
        "const { locale: localeParam, id } = await params"
      )
      expect(source).toContain("export const dynamicParams = false")
      expect(source).toContain("notFound()")
      expect(source).not.toMatch(
        /fetch\(|\/api\/|auth0|database|provider call/i
      )
    }

    expect(shellSource).toContain("lg:grid-cols-[minmax(0,1fr)_340px]")
    expect(shellSource).toContain("lg:gap-8")
    expect(shellSource).toContain("lg:sticky lg:top-24")
    expect(shellSource).toContain("rounded-2xl p-5 sm:p-6")
    expect(shellSource).toContain("render={<Link href={`/${locale}`} />}")
    expect(shellSource).not.toContain("asChild")
  })
})
