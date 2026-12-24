import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

describe("about page layout contract", () => {
  it("uses document-level scrollbar gutter and shared min-height", () => {
    const globals = readFileSync("app/globals.css", "utf8")
    const layout = readFileSync("app/[locale]/(public)/layout.tsx", "utf8")

    expect(globals).toContain("scrollbar-gutter: stable")
    expect(globals).toContain("min-height: 100dvh")
    expect(layout).toContain("min-h-dvh")
  })

  it("does not add About-only header compensation", () => {
    const aboutPage = readFileSync(
      "app/[locale]/(public)/about/page.tsx",
      "utf8"
    )
    const header = readFileSync(
      "components/jnbk/public-header/primary-header-row.tsx",
      "utf8"
    )

    expect(aboutPage).not.toContain("scrollbar")
    expect(aboutPage).not.toContain("max-w-7xl")
    expect(header).toContain("max-w-7xl")
  })
})

describe("workspace viewport geometry", () => {
  it("keeps the public stable gutter but releases it for the workspace scroll owner", () => {
    const globals = readFileSync("app/globals.css", "utf8")
    const shell = readFileSync(
      "components/jnbk/dashboard/dashboard-workspace-shell.tsx",
      "utf8"
    )
    const workspaceRule = globals.match(
      /html:has\(\[data-jnbk-workspace\]\)\s*\{([\s\S]*?)\}/
    )

    expect(globals).toContain("scrollbar-gutter: stable")
    expect(workspaceRule?.[1]).toContain("scrollbar-gutter: auto")
    expect(workspaceRule?.[1]).toContain(
      "--background: var(--marketplace-page-canvas)"
    )
    expect(workspaceRule?.[1]).toContain("--sidebar: var(--marketplace-card)")
    expect(globals.indexOf("html:has([data-jnbk-workspace])")).toBeLessThan(
      globals.indexOf("@layer base")
    )
    expect(shell).toContain('data-jnbk-workspace=""')
    expect(shell).toContain('data-dashboard-scroll-region=""')
    expect(shell).toContain("overflow-y-auto")
  })
})
