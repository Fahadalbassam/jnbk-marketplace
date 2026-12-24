import { describe, expect, it } from "vitest"

import { sanitizeReturnPath } from "@/lib/auth/return-path"

describe("sanitizeReturnPath", () => {
  it("accepts /", () => {
    expect(sanitizeReturnPath("/")).toBe("/")
  })

  it("accepts same-origin relative paths as syntax only", () => {
    expect(sanitizeReturnPath("/dashboard")).toBe("/dashboard")
  })

  it("rejects protocol-relative paths", () => {
    expect(sanitizeReturnPath("//evil.example")).toBe("/")
    expect(sanitizeReturnPath("/%2f%2fevil.example")).toBe("/")
  })

  it("rejects absolute URLs", () => {
    expect(sanitizeReturnPath("https://evil.example")).toBe("/")
    expect(sanitizeReturnPath("http://evil.example/path")).toBe("/")
  })

  it("rejects encoded external redirects", () => {
    expect(sanitizeReturnPath("/%68%74%74%70%73%3a//evil.example")).toBe("/")
  })

  it("rejects backslash variants", () => {
    expect(sanitizeReturnPath("/\\evil.example")).toBe("/")
    expect(sanitizeReturnPath("/%5C%5Cevil.example")).toBe("/")
  })

  it("rejects javascript: and data: schemes", () => {
    expect(sanitizeReturnPath("/javascript:alert(1)")).toBe("/")
    expect(sanitizeReturnPath("/data:text/html,evil")).toBe("/")
    expect(sanitizeReturnPath("javascript:alert(1)")).toBe("/")
    expect(sanitizeReturnPath("data:text/html,evil")).toBe("/")
  })

  it("rejects control characters", () => {
    expect(sanitizeReturnPath("/dashboard\u0000")).toBe("/")
    expect(sanitizeReturnPath("/dashboard\r\n")).toBe("/")
  })

  it("defaults unsafe values to /", () => {
    expect(sanitizeReturnPath("")).toBe("/")
    expect(sanitizeReturnPath("   ")).toBe("/")
    expect(sanitizeReturnPath(null)).toBe("/")
    expect(sanitizeReturnPath(undefined)).toBe("/")
    expect(sanitizeReturnPath("dashboard")).toBe("/")
  })
})
