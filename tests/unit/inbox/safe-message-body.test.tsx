// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { SafeMessageBody } from "@/features/inbox/safe-message-body"

describe("SafeMessageBody", () => {
  it("renders safe https links as anchors with rel noopener", () => {
    render(
      <SafeMessageBody body="See https://example.com/path for details." />
    )
    const link = screen.getByRole("link", { name: "https://example.com/path" })
    expect(link).toHaveAttribute("href", "https://example.com/path")
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")
  })

  it("keeps blocked schemes as inert text", () => {
    render(<SafeMessageBody body="Do not open javascript:alert(1)" />)
    expect(screen.queryByRole("link")).toBeNull()
    expect(screen.getByText(/javascript:alert\(1\)/u)).toBeTruthy()
  })

  it("renders literal HTML as text", () => {
    render(<SafeMessageBody body="<script>alert(1)</script>" />)
    expect(screen.queryByRole("link")).toBeNull()
    expect(screen.getByText("<script>alert(1)</script>")).toBeTruthy()
  })
})
