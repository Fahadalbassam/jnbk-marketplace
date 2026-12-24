import { readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  LEGACY_LISTING_MEDIA_RATIO,
  LEGACY_SERVICE_MEDIA_RATIO,
  type ListingCardData,
  type ServiceCardData,
} from "@/components/jnbk/marketplace/card-contracts"
import { ListingCard } from "@/components/jnbk/marketplace/listing-card"
import { ServiceCard } from "@/components/jnbk/marketplace/service-card"
import { DiscoveryCartProvider } from "@/features/discovery-cart/cart-provider"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const listing: ListingCardData = {
  id: "listing-1",
  title: "Traditional brass coffee set",
  priceReference: "SAR 420",
  location: "Riyadh",
  category: "Home décor",
  mediaLabel: "Traditional brass coffee set image",
}

const service: ServiceCardData = {
  id: "service-1",
  providerId: "provider-sadu-lens",
  title: "Product photography for small shops",
  category: "Photography",
  providerName: "Sadu Lens Studio",
  priceReference: "From SAR 350",
  mediaLabel: "Product photography service image",
}

describe("marketplace discovery cards", () => {
  it("reuses the transparent legacy listing stack with an icon-only neutral cart action", async () => {
    const dictionary = await getDictionary("en")
    const { container } = render(
      <DiscoveryCartProvider>
        <ListingCard listing={listing} dictionary={dictionary} locale="en" />
      </DiscoveryCartProvider>
    )
    const article = container.querySelector("article")!
    const media = screen.getByRole("img", { name: listing.mediaLabel })
    const title = screen.getByRole("heading", { level: 3 })
    const action = screen.getByRole("button", {
      name: dictionary.addToCart,
    })
    const divider = action.parentElement!

    expect(LEGACY_LISTING_MEDIA_RATIO).toBe(7 / 6)
    expect(article).toHaveAttribute("data-legacy-media-ratio", "7:6")
    expect(article).toHaveAttribute(
      "data-legacy-listing-source",
      "pivot/trust-discovery-platform:app/shop/components/ShopListingCard.tsx"
    )
    expect(article).toHaveAttribute("data-listing-outer-card", "transparent")
    expect(container.querySelector('[data-slot="card"]')).toBeNull()
    expect(article).toHaveClass("bg-transparent")
    expect(article.className).not.toMatch(/\bborder(?:-|$)|\bring(?:-|$)/)
    expect(media).toHaveAttribute("data-slot", "aspect-ratio")
    expect(media).toHaveClass("rounded-[22px]", "ring-1")
    expect((media as HTMLElement).style.getPropertyValue("--ratio")).toBe(
      String(7 / 6)
    )
    expect(
      media.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(divider).toHaveClass("border-t")
    expect(action).toHaveAttribute("data-slot", "button")
    expect(action).toHaveClass(
      "h-11",
      "w-11",
      "marketplace-secondary-action",
      "motion-safe:active:scale-[0.94]"
    )
    expect(action).toHaveTextContent("")
    expect(action.querySelector(".lucide-shopping-cart")).not.toBeNull()
    expect(screen.queryByText(listing.category)).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: /traditional/i })).toHaveAttribute(
      "href",
      "/en/shop/posts/listing-1"
    )
    expect(
      screen.getByRole("link", { name: /traditional/i }).querySelector("button")
    ).toBeNull()
    expect(
      screen.getByRole("button", { name: dictionary.addToCart }).closest("a")
    ).toBeNull()
  })

  it("uses the accepted service anatomy without outer shadow, lift, clipping, or nested actions", async () => {
    const dictionary = await getDictionary("en")
    const { container } = render(
      <ServiceCard service={service} dictionary={dictionary} locale="en" />
    )
    const article = container.querySelector("article")!
    const media = container.querySelector("[data-zero-media]")!

    expect(LEGACY_SERVICE_MEDIA_RATIO).toBe(6 / 5)
    expect(article).toHaveAttribute("data-legacy-media-ratio", "6:5")
    expect(article).toHaveAttribute(
      "data-legacy-service-source",
      "pivot/trust-discovery-platform:app/components/profile/ProfileServiceCard.tsx"
    )
    expect(article).toHaveAttribute("data-service-outer-card", "transparent")
    expect(article).toHaveAttribute("data-service-hover-translate", "none")
    expect(article).toHaveAttribute("data-service-outer-shadow", "none")
    expect(article).toHaveClass("bg-transparent", "overflow-visible", "p-1")
    expect(article).not.toHaveClass(
      "marketplace-card",
      "marketplace-card-interactive",
      "overflow-hidden",
      "rounded-[28px]"
    )
    expect(article.className).not.toMatch(/hover:-translate|shadow/)
    expect(media).toHaveClass(
      "rounded-[22px]",
      "marketplace-card-subtle",
      "ring-1"
    )
    expect((media as HTMLElement).style.getPropertyValue("--ratio")).toBe(
      String(6 / 5)
    )
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(media.querySelector(".lucide-briefcase-business")).not.toBeNull()
    expect(screen.getByText(service.providerName)).toBeInTheDocument()
    const serviceLink = container.querySelector("[data-service-detail-link]")!
    const profileAction = container.querySelector(
      "[data-provider-profile-link]"
    )!

    expect(serviceLink).toHaveAttribute(
      "href",
      "/en/services/service-1"
    )
    expect(profileAction).toHaveAttribute(
      "href",
      "/en/providers/provider-sadu-lens"
    )
    expect(profileAction).toHaveAttribute("data-slot", "button")
    expect(profileAction.closest("[data-service-detail-link]")).toBeNull()
    expect(serviceLink.querySelector("[data-provider-profile-link]")).toBeNull()
    expect(container.querySelectorAll("a a")).toHaveLength(0)
    expect(container.querySelector('[data-slot="separator"]')).not.toBeNull()
    expect(container.textContent).not.toMatch(/rating|verified|order now/i)
  })

  it("uses logical layout classes and genuine Arabic data under RTL inheritance", async () => {
    const dictionary = await getDictionary("ar")
    const arabicListing: ListingCardData = {
      ...listing,
      title: "طقم قهوة نحاسي تراثي",
      priceReference: "٤٢٠ ر.س",
      location: "الرياض",
      category: "ديكور منزلي",
      mediaLabel: "صورة طقم قهوة نحاسي تراثي",
    }
    const listingSource = readFileSync(
      "components/jnbk/marketplace/listing-card.tsx",
      "utf8"
    )
    const serviceSource = readFileSync(
      "components/jnbk/marketplace/service-card.tsx",
      "utf8"
    )

    const { container } = render(
      <div dir="rtl">
        <DiscoveryCartProvider>
          <ListingCard
            listing={arabicListing}
            dictionary={dictionary}
            locale="ar"
          />
        </DiscoveryCartProvider>
      </div>
    )

    expect(container.firstElementChild).toHaveAttribute("dir", "rtl")
    expect(screen.getByText(arabicListing.title)).toBeInTheDocument()
    expect(`${listingSource}\n${serviceSource}`).not.toMatch(
      /\b(?:ml|mr|pl|pr)-|text-left|text-right/
    )
  })

  it("contains no orange action token or visible add-to-cart copy", async () => {
    const dictionary = await getDictionary("en")
    const source = readFileSync(
      "components/jnbk/marketplace/listing-card.tsx",
      "utf8"
    )
    const { container } = render(
      <DiscoveryCartProvider>
        <ListingCard listing={listing} dictionary={dictionary} locale="en" />
      </DiscoveryCartProvider>
    )

    expect(container.textContent).not.toContain(dictionary.addToCart)
    expect(source).not.toMatch(
      /bg-primary|text-primary|orange|variant=["']default["']/
    )
  })
})
