import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { JNBKPublicFooter } from "@/components/jnbk/public-footer/jnbk-public-footer"
import { getDictionary } from "@/lib/i18n/get-dictionary"

describe("JNBK public footer", () => {
  it("renders a top separator, theme-aware wordmark, and only route-backed links", async () => {
    const dictionary = await getDictionary("en")
    const { container } = render(
      <JNBKPublicFooter locale="en" dictionary={dictionary} />
    )
    const footer = container.querySelector("footer")!
    const links = screen.getAllByRole("link")
    const hrefs = links.map((link) => link.getAttribute("href"))
    const images = footer.querySelectorAll("img")

    expect(footer.firstElementChild).toHaveAttribute("data-slot", "separator")
    expect(images).toHaveLength(2)
    expect(images[0]).toHaveAttribute(
      "src",
      "/jnbk-brand/jnbk-wordmark-on-dark.png"
    )
    expect(images[1]).toHaveAttribute(
      "src",
      "/jnbk-brand/jnbk-wordmark-on-light.png"
    )
    expect(hrefs).toEqual([
      "/en",
      "/en",
      "/en/shop",
      "/en/services",
      "/en/about",
      "/en/cart",
    ])
    expect(
      hrefs.every((href) => href?.startsWith("/") && !href.startsWith("//"))
    ).toBe(true)
    expect(footer.textContent).not.toMatch(
      /terms|privacy|help|careers|facebook|instagram|contact|buyer protection/i
    )
  })

  it("keeps English and Arabic groups and destinations in parity", async () => {
    const english = await getDictionary("en")
    const arabic = await getDictionary("ar")
    const { unmount } = render(
      <JNBKPublicFooter locale="en" dictionary={english} />
    )

    expect(
      screen.getByRole("navigation", { name: english.footerExplore })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("navigation", { name: english.footerCompany })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("navigation", { name: english.footerUser })
    ).toBeInTheDocument()

    unmount()

    render(<JNBKPublicFooter locale="ar" dictionary={arabic} />)

    expect(screen.getByRole("link", { name: arabic.navShop })).toHaveAttribute(
      "href",
      "/ar/shop"
    )
    expect(
      screen.getByRole("link", { name: arabic.navServices })
    ).toHaveAttribute("href", "/ar/services")
    expect(screen.getByRole("link", { name: arabic.navAbout })).toHaveAttribute(
      "href",
      "/ar/about"
    )
    expect(screen.getByRole("link", { name: arabic.navCart })).toHaveAttribute(
      "href",
      "/ar/cart"
    )
  })

  it("generates the UTC copyright year at render time", async () => {
    const dictionary = await getDictionary("en")
    render(<JNBKPublicFooter locale="en" dictionary={dictionary} />)

    expect(
      screen.getByText(
        `© ${new Date().getUTCFullYear()} JNBK. ${dictionary.footerCopyright}`
      )
    ).toBeInTheDocument()
  })
})
