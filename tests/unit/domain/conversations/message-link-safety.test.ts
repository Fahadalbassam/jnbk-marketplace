import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { validateMessageLinks } from "@/lib/domain/conversations/link-validation"
import { validateAndNormalizeMessageBody } from "@/lib/domain/conversations/message-body"

describe("conversation message link safety", () => {
  it.each([
    "javascript:alert(1)",
    "java script:\u0000alert(1)",
    "DATA:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "blob:https://example.com/id",
    "vbscript:msgbox(1)",
  ])("blocks an active unsafe scheme: %s", (body) => {
    expect(validateMessageLinks(body)).toEqual(["LINK_SCHEME_BLOCKED"])
    const normalized = validateAndNormalizeMessageBody(body, "test")
    expect(normalized.ok).toBe(false)
    if (!normalized.ok) {
      expect(["LINK_SCHEME_BLOCKED", "BODY_INVALID"]).toContain(normalized.code)
    }
  })

  it("allows HTTPS work links as inert authored text", () => {
    expect(
      validateAndNormalizeMessageBody(
        "Workspace: https://teams.microsoft.com/l/meet/example",
        "test"
      )
    ).toMatchObject({ ok: true })
  })

  it("has no remote retrieval or executable rendering dependency", () => {
    const directory = path.resolve(process.cwd(), "lib/domain/conversations")
    const source = ["link-validation.ts", "message-body.ts", "safe-preview.ts"]
      .map((file) => readFileSync(path.join(directory, file), "utf8"))
      .join("\n")

    expect(source).not.toMatch(
      /\b(?:fetch|axios|undici|dns|openGraph|iframe|dangerouslySetInnerHTML)\b/i
    )
  })
})
