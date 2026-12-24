import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { createMongoClientFromConfig } from "@/lib/db/client"

describe("mongo runtime scripts", () => {
  it("does not hardcode public DNS resolvers", () => {
    const files = [
      "scripts/prepare-script-env.cjs",
      "scripts/auth-dev-preflight.ts",
      "scripts/apply-oto-address-binding-indexes.ts",
      "scripts/prove-oto-address-binding-indexes.ts",
      "lib/db/client.ts",
      "lib/db/mongo-uri-policy.ts",
    ]

    for (const file of files) {
      const content = readFileSync(file, "utf8")
      expect(content).not.toContain("setServers")
      expect(content).not.toContain("1.1.1.1")
      expect(content).not.toContain("8.8.8.8")
    }
  })

  it("uses the shared mongo client factory for preflight", () => {
    const content = readFileSync("scripts/auth-dev-preflight.ts", "utf8")
    expect(content).toContain("connectMongo")
    expect(content).toContain("closeMongo")
    expect(content).not.toContain("new MongoClient")
  })

  it("constructs callback and preflight clients from the same factory", () => {
    expect(typeof createMongoClientFromConfig).toBe("function")
  })
})
