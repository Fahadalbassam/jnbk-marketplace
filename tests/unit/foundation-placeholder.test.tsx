import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { FoundationPlaceholder } from "@/components/foundation-placeholder"
import { getDictionary } from "@/lib/i18n/get-dictionary"

describe("FoundationPlaceholder", () => {
  it("renders neutral foundation copy from the server dictionary", async () => {
    const dictionary = await getDictionary("en")

    render(<FoundationPlaceholder dictionary={dictionary} locale="en" />)

    expect(screen.getByText("JNBK v2")).toBeInTheDocument()
    expect(screen.getByText("Foundation initialized")).toBeInTheDocument()
    expect(screen.getByText("No product UI implemented")).toBeInTheDocument()
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content")
  })
})
