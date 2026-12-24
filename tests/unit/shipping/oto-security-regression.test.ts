import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

const otoDirectory = path.join(process.cwd(), "lib", "shipping", "oto")
const runtimeFiles = readdirSync(otoDirectory)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({
    name,
    source: readFileSync(path.join(otoDirectory, name), "utf8"),
  }))

describe("OTO server and redaction boundaries", () => {
  it("keeps every runtime module server-only and free of ad hoc env reads", () => {
    for (const file of runtimeFiles) {
      expect(file.source, file.name).toMatch(/^import "server-only"/)
      expect(file.source, file.name).not.toContain("process.env")
      expect(file.source, file.name).not.toContain("NEXT_PUBLIC_")
    }
  })

  it("contains no provider logging or raw-response persistence vocabulary", () => {
    const source = runtimeFiles.map((file) => file.source).join("\n")
    expect(source).not.toMatch(/console\.(?:log|info|warn|error)/)
    expect(source).not.toMatch(/rawProviderResponse|rawResponseStored/)
  })

  it("does not add an OTO browser or route surface", () => {
    const routeRoots = ["app", "features", "components"]
    const stack = routeRoots.map((name) => path.join(process.cwd(), name))
    const sourceFiles: string[] = []
    while (stack.length > 0) {
      const current = stack.pop()!
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        const fullPath = path.join(current, entry.name)
        if (entry.isDirectory()) stack.push(fullPath)
        else if (/\.(?:ts|tsx)$/.test(entry.name)) sourceFiles.push(fullPath)
      }
    }
    const source = sourceFiles
      .map((file) => readFileSync(file, "utf8"))
      .join("\n")
    expect(source).not.toContain("OTO_REFRESH_TOKEN")
    expect(source).not.toContain("resolveOperationalAddressWithOto")
  })
})
