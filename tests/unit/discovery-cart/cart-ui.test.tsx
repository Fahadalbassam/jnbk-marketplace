import { readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import type { ListingCardData } from "@/components/jnbk/marketplace/card-contracts"
import { ListingCard } from "@/components/jnbk/marketplace/listing-card"
import { DiscoveryCartButton } from "@/features/discovery-cart/cart-button"
import { DiscoveryCartPage } from "@/features/discovery-cart/cart-page"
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

const secondListing: ListingCardData = {
  id: "listing-2",
  title: "Handmade wooden desk organizer",
  priceReference: "SAR 95",
  location: "Jeddah",
  category: "Workspace",
  mediaLabel: "Handmade wooden desk organizer image",
}

describe("discovery cart UI", () => {
  it("adds once, keeps both cart controls icon-only, opens the compact popover, and removes the item", async () => {
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")
    const { container } = render(
      <DiscoveryCartProvider>
        <DiscoveryCartButton locale="en" dictionary={dictionary} />
        <ListingCard listing={listing} dictionary={dictionary} locale="en" />
        <DiscoveryCartPage locale="en" dictionary={dictionary} />
      </DiscoveryCartProvider>
    )

    const emptyTrigger = screen.getByRole("button", {
      name: "Cart, 0 items",
    })
    const addButton = screen.getByRole("button", {
      name: dictionary.addToCart,
    })

    expect(emptyTrigger).toHaveAttribute("data-slot", "popover-trigger")
    expect(emptyTrigger).toHaveAttribute("data-header-cart-trigger")
    expect(emptyTrigger).toHaveClass("motion-safe:active:scale-[0.94]")
    expect(emptyTrigger.textContent).toBe("")
    expect(addButton.textContent).toBe("")
    expect(screen.getByText(dictionary.cartEmptyTitle)).toBeInTheDocument()

    await user.click(addButton)

    const populatedTrigger = screen.getByRole("button", {
      name: "Cart, 1 items",
    })
    expect(populatedTrigger.textContent).toBe("1")
    expect(
      screen.getByRole("button", { name: dictionary.inCart })
    ).toBeDisabled()
    expect(container.querySelector('[data-cart-count="1"]')).not.toBeNull()

    await user.click(populatedTrigger)

    const popover = document.querySelector(
      "[data-header-cart-popover]"
    ) as HTMLElement
    expect(popover).toHaveAttribute("data-slot", "popover-content")
    expect(popover).toHaveClass(
      "marketplace-popover",
      "w-[min(20rem,calc(100vw-1.5rem))]"
    )
    const viewCartLink = screen.getByRole("link", {
      name: dictionary.viewCart,
    })
    expect(viewCartLink).toHaveAttribute("href", "/en/cart")
    expect(popover).toHaveTextContent(listing.title)
    expect(popover.textContent).not.toMatch(/checkout|shipping|payment|total/i)

    viewCartLink.addEventListener("click", (event) => event.preventDefault(), {
      once: true,
    })
    await user.click(viewCartLink)
    expect(
      document.querySelector("[data-header-cart-popover]")
    ).not.toBeInTheDocument()
    const removeButton = screen.getByRole("button", {
      name: dictionary.cartRemove,
    })
    expect(removeButton).toHaveClass("motion-safe:active:scale-[0.94]")
    expect(
      container
        .querySelector("[data-discovery-cart-item]")
        ?.closest(".marketplace-card-subtle")
    ).not.toBeNull()
    await user.click(removeButton)

    expect(
      screen.getByRole("button", { name: "Cart, 0 items" })
    ).toBeInTheDocument()
    expect(screen.getByText(dictionary.cartEmptyTitle)).toBeInTheDocument()
  })

  it("renders a neutral positive count, at most three popover items, and clears references", async () => {
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")
    const { container } = render(
      <DiscoveryCartProvider initialItems={[listing, secondListing]}>
        <DiscoveryCartButton locale="en" dictionary={dictionary} />
        <DiscoveryCartPage locale="en" dictionary={dictionary} />
      </DiscoveryCartProvider>
    )

    const trigger = screen.getByRole("button", { name: "Cart, 2 items" })
    const count = container.querySelector('[data-cart-count="2"]')!

    expect(trigger.textContent).toBe("2")
    expect(count).toHaveClass("bg-foreground", "text-background")
    expect(count.className).not.toMatch(/primary|orange|brand/)

    await user.click(trigger)

    const popover = document.querySelector("[data-header-cart-popover]")!
    expect(popover.querySelectorAll("li")).toHaveLength(2)

    await user.keyboard("{Escape}")
    await user.click(screen.getByRole("button", { name: dictionary.cartClear }))

    expect(
      screen.getByRole("button", { name: "Cart, 0 items" })
    ).toBeInTheDocument()
    expect(screen.getByText(dictionary.cartEmptyTitle)).toBeInTheDocument()
  })

  it("shows an accessible empty popover with a route-backed browse action", async () => {
    const user = userEvent.setup()
    const dictionary = await getDictionary("en")

    render(
      <DiscoveryCartProvider>
        <DiscoveryCartButton locale="en" dictionary={dictionary} />
      </DiscoveryCartProvider>
    )

    await user.click(screen.getByRole("button", { name: "Cart, 0 items" }))

    expect(screen.getByText(dictionary.cartEmptyTitle)).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: dictionary.cartBrowseShop })
    ).toHaveAttribute("href", "/en/shop")
  })

  it("shows the exact safe English and Arabic guidance without environment labels", async () => {
    const english = await getDictionary("en")
    const arabic = await getDictionary("ar")
    const { unmount } = render(
      <DiscoveryCartProvider>
        <DiscoveryCartPage locale="en" dictionary={english} />
      </DiscoveryCartProvider>
    )

    expect(screen.getByText(english.cartDisclaimer)).toHaveTextContent(
      "Items in this cart are saved for reference. Purchases and delivery are arranged directly with sellers."
    )
    expect(document.body.textContent).not.toMatch(
      /development preview|\bpreview\b|\bdemo\b|\bfixture\b|\bplaceholder\b/i
    )

    unmount()

    render(
      <DiscoveryCartProvider>
        <DiscoveryCartPage locale="ar" dictionary={arabic} />
      </DiscoveryCartProvider>
    )

    expect(screen.getByText(arabic.cartDisclaimer)).toHaveTextContent(
      "العناصر في هذه السلة محفوظة للرجوع إليها، ويتم الاتفاق على الشراء والتوصيل مباشرةً مع البائعين."
    )
  })

  it("uses official Popover/Button composition with no transactional adapter or orange action", async () => {
    const dictionary = await getDictionary("en")
    const { container } = render(
      <DiscoveryCartProvider initialItems={[listing]}>
        <DiscoveryCartButton locale="en" dictionary={dictionary} />
        <DiscoveryCartPage locale="en" dictionary={dictionary} />
      </DiscoveryCartProvider>
    )
    const cartButtonSource = readFileSync(
      "features/discovery-cart/cart-button.tsx",
      "utf8"
    )
    const cartPageSource = readFileSync(
      "features/discovery-cart/cart-page.tsx",
      "utf8"
    )
    const source = `${cartButtonSource}\n${cartPageSource}`

    expect(cartButtonSource).toContain(
      "<Popover open={open} onOpenChange={setOpen}>"
    )
    expect(cartButtonSource).toContain("<PopoverTrigger")
    expect(cartButtonSource).toContain("render={")
    expect(cartButtonSource).toContain("<PopoverContent")
    expect(cartButtonSource).toContain("onClick={() => setOpen(false)}")
    expect(cartButtonSource).not.toContain("asChild")
    expect(cartButtonSource).toContain("marketplace-popover")
    expect(cartPageSource).toContain("marketplace-page-canvas")
    expect(cartPageSource).toContain("marketplace-card-subtle")
    expect(cartButtonSource).toContain("MARKETPLACE_PRESS_FEEDBACK_CLASS")
    expect(cartPageSource).toContain("MARKETPLACE_PRESS_FEEDBACK_CLASS")
    expect(container.textContent).not.toMatch(
      /checkout|pay now|shipping method|payment total|tax|order|reservation|escrow|refund|payout/i
    )
    expect(
      Array.from(container.querySelectorAll("a")).every((link) => {
        return link.getAttribute("href")?.startsWith("/") ?? false
      })
    ).toBe(true)
    expect(source).not.toMatch(/fetch\(|localStorage|document\.cookie/)
    expect(source).not.toMatch(/bg-primary|text-primary|orange|brand/)
  })
})
