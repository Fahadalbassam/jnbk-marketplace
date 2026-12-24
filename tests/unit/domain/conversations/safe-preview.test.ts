import { describe, expect, it } from "vitest"

import {
  GENERIC_INBOX_PREVIEW,
  projectConversationLastMessagePreview,
  requiresGenericMessagePreview,
} from "@/lib/domain/conversations/safe-preview"

describe("conversation safe preview", () => {
  it("uses generic preview for sensitive destinations", () => {
    expect(requiresGenericMessagePreview("Email me at user@example.com")).toBe(
      true
    )
    expect(requiresGenericMessagePreview("Call +966501234567")).toBe(true)
    expect(
      requiresGenericMessagePreview("See https://teams.microsoft.com/x")
    ).toBe(true)
    expect(requiresGenericMessagePreview("Discord: @project_room")).toBe(true)
    expect(requiresGenericMessagePreview("واتساب +٩٦٦ ٥٠ ١٢٣ ٤٥٦٧")).toBe(true)
    expect(requiresGenericMessagePreview("ميزانيتي ٥٠٠ ريال")).toBe(true)
    expect(requiresGenericMessagePreview("تحويل بنكي للمشروع")).toBe(true)
    expect(
      projectConversationLastMessagePreview("Pay via PayPal to me", false)
    ).toBe(GENERIC_INBOX_PREVIEW)
    expect(projectConversationLastMessagePreview(null, true)).toBe(
      GENERIC_INBOX_PREVIEW
    )
  })

  it("allows bounded plain non-sensitive preview", () => {
    const preview = projectConversationLastMessagePreview(
      "Thanks, I can start next week.",
      false
    )
    expect(preview).toBe("Thanks, I can start next week.")
  })
})
