import { describe, expect, it } from "vitest"

import { appendUniqueInboxPage } from "@/features/inbox/pagination"

describe("Inbox pagination", () => {
  it("appends opaque-cursor pages without duplicates or reordering", () => {
    const first = [
      { id: "conversation-1", value: "first" },
      { id: "conversation-2", value: "second" },
    ]
    const continuation = [
      { id: "conversation-2", value: "duplicate" },
      { id: "conversation-3", value: "third" },
    ]

    expect(
      appendUniqueInboxPage(first, continuation, (item) => item.id)
    ).toEqual([
      { id: "conversation-1", value: "first" },
      { id: "conversation-2", value: "second" },
      { id: "conversation-3", value: "third" },
    ])
  })
})
