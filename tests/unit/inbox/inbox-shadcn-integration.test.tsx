// @vitest-environment jsdom

import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

describe("inbox shadcn chat integration", () => {
  it("uses official MessageScroller, Message, Bubble, Attachment, and Marker", () => {
    const files = [
      "components/jnbk/inbox/inbox-message-list.tsx",
      "components/jnbk/inbox/inbox-attachment-card.tsx",
    ]
    const source = files
      .map((file) => readFileSync(path.resolve(process.cwd(), file), "utf8"))
      .join("\n")

    expect(source).toMatch(/MessageScroller/u)
    expect(source).toMatch(/from "@\/components\/ui\/message"/u)
    expect(source).toMatch(/from "@\/components\/ui\/bubble"/u)
    expect(source).toMatch(/from "@\/components\/ui\/attachment"/u)
    expect(source).toMatch(/from "@\/components\/ui\/marker"/u)
    expect(source).not.toMatch(/@ai-sdk\/react/u)
    expect(source).not.toMatch(/useChat/u)
  })
})
