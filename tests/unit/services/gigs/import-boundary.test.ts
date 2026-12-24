import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import {
  collectImportClosure,
  formatClosureViolations,
  pathsMatching,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"

const domainRoot = "lib/domain/services/gigs"
const entries = readdirSync(domainRoot)
  .filter((file) => file.endsWith(".ts"))
  .map((file) => `${domainRoot}/${file}`)

const forbiddenPathFragments = [
  "app/",
  "lib/api/",
  "lib/db/",
  "lib/uploads/",
  "lib/auth/",
  "lib/security/",
  "data/taxonomy/",
  "lib/taxonomy/data/",
] as const

describe("Service Gig pure import boundary", () => {
  it("resolves every project import and excludes runtime/application authorities", () => {
    for (const entry of [
      `${domainRoot}/index.ts`,
      "lib/contracts/service-gig-commands.ts",
    ]) {
      const closure = collectImportClosure(entry)
      const matches = pathsMatching(closure, (file) =>
        forbiddenPathFragments.some((fragment) => file.includes(fragment))
      )
      expect(
        matches,
        `${entry}\n${formatClosureViolations(closure, matches)}`
      ).toEqual([])
    }
  })

  it("contains no React, Next.js, Mongo, provider SDK, environment, or mutable-global access", () => {
    for (const entry of entries) {
      const source = readFileSync(entry, "utf8")
      expect(source, entry).not.toMatch(
        /(?:from|import\s*)\s*[('"`](?:react|next(?:\/|['"`])|mongodb|@aws-sdk|cloudflare|@auth0)/u
      )
      expect(source, entry).not.toContain("process.env")
      expect(source, entry).not.toContain("globalThis")
      expect(source, entry).not.toContain('import "server-only"')
    }
  })

  it("keeps the generic domain barrel portable and the Node hash adapter explicit", () => {
    const entry = `${domainRoot}/index.ts`
    const closure = collectImportClosure(entry)
    expect(closure.files).not.toContain(`${domainRoot}/snapshot.ts`)
    expect(closure.files).not.toContain(`${domainRoot}/snapshot-hash.ts`)
    for (const file of closure.files) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(
        /(?:from|import\s*)\s*[('"`]node:/u
      )
    }
    expect(readFileSync(`${domainRoot}/snapshot-hash.ts`, "utf8")).toContain(
      'from "node:crypto"'
    )
  })

  it("keeps public contracts from exporting validation context or policy internals", () => {
    const source = readFileSync("lib/contracts/service-gig-commands.ts", "utf8")
    expect(source).not.toContain("ResolvedServiceGigValidationContext")
    expect(source).not.toContain("PricingPolicy")
    expect(source).not.toContain("ContactContentPolicy")
    expect(source).not.toContain("candidate")
  })

  it("keeps all test/source paths portable and free of local absolute paths", () => {
    for (const entry of [
      ...entries,
      ...readdirSync("tests/unit/services/gigs")
        .filter((file) => file.endsWith(".ts"))
        .map((file) => path.posix.join("tests/unit/services/gigs", file)),
    ]) {
      expect(readFileSync(entry, "utf8"), entry).not.toMatch(/[A-Z]:\\Users\\/u)
    }
  })
})

describe("Service publication P4.3 route import boundary", () => {
  const routeEntries = [
    "app/api/v1/account/services/[serviceId]/commands/submit-publication/route.ts",
    "app/api/v1/account/services/[serviceId]/commands/withdraw-submission/route.ts",
    "lib/api/v1/service-publication-route.ts",
    "lib/api/v1/service-publication-dto.ts",
    "lib/services/gigs/service-publication-rate-limit.ts",
  ] as const

  const forbiddenRouteImports = [
    "lib/db/repositories/",
    "lib/uploads/",
    "@aws-sdk",
    "cloudflare",
    "resend",
    "socket.io",
    "tests/",
  ] as const

  it("keeps route files as thin transport adapters without repository or provider imports", () => {
    for (const entry of routeEntries.slice(0, 2)) {
      const source = readFileSync(entry, "utf8")
      for (const forbidden of forbiddenRouteImports) {
        expect(source, `${entry} -> ${forbidden}`).not.toContain(forbidden)
      }
      expect(source).toContain("runBrowserCookieMutationGuard")
    }
  })

  it("keeps lib/api publication adapters free of provider, upload, and admin imports", () => {
    for (const entry of routeEntries.slice(2, 4)) {
      const source = readFileSync(entry, "utf8")
      for (const forbidden of [
        "lib/uploads/",
        "@aws-sdk",
        "cloudflare",
        "resend",
        "socket.io",
        "tests/",
        "app/api/",
      ]) {
        expect(source, `${entry} -> ${forbidden}`).not.toContain(forbidden)
      }
    }
  })

  it("keeps publication rate-limit orchestration out of route files and test helpers", () => {
    const closure = collectImportClosure(routeEntries[4])
    expect(closure.files).not.toContain("tests/")
    expect(readFileSync(routeEntries[4], "utf8")).not.toContain("app/api/")
  })
})
