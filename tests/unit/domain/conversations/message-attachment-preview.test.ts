import { describe, expect, it } from "vitest"

import { projectConversationLastMessagePreview } from "@/lib/domain/conversations/safe-preview"

describe("message attachment safe preview", () => {
  it("uses generic preview for attachment-only messages", () => {
    expect(projectConversationLastMessagePreview("", true)).toBe("New message")
    expect(projectConversationLastMessagePreview("   ", true)).toBe(
      "New message"
    )
  })

  it("does not leak attachment filenames when body is empty", () => {
    expect(projectConversationLastMessagePreview("", true)).toBe("New message")
  })
})
