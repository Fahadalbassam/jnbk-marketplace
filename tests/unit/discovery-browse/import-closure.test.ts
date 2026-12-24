import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import ts from "typescript"
import { afterEach, describe, expect, it } from "vitest"

import {
  collectImportClosure,
  formatClosureViolations,
  ImportClosureAnalysisError,
  normalizePathForComparison,
  pathsMatching,
  type ImportClosure,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"

const temporaryRoots: string[] = []

afterEach(() => {
  for (const temporaryRoot of temporaryRoots.splice(0)) {
    const resolved = path.resolve(temporaryRoot)
    const expectedParent = path.resolve(os.tmpdir()) + path.sep
    if (!resolved.startsWith(expectedParent)) {
      throw new Error(
        `Refusing to remove non-temporary fixture root: ${resolved}`
      )
    }
    fs.rmSync(resolved, { recursive: true, force: true })
  }
})

function createFixtureProject(files: Readonly<Record<string, string>>): string {
  const projectRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "jnbk-import-closure-")
  )
  temporaryRoots.push(projectRoot)
  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(projectRoot, relativePath)
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, contents, "utf8")
  }
  return projectRoot
}

function collectFixtureClosure(
  projectRoot: string,
  entry = "entry.ts",
  options: Readonly<{ maxDiagnosticIssues?: number }> = {}
): ImportClosure {
  return collectImportClosure(entry, {
    projectRoot,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      baseUrl: projectRoot,
      paths: { "@/*": ["*"] },
      allowJs: true,
      resolveJsonModule: true,
    },
    ...options,
  })
}

function expectNoMatchingPaths(
  closure: ImportClosure,
  predicate: (normalizedLowercasePath: string) => boolean
): void {
  const matches = pathsMatching(closure, predicate)
  expect(matches, formatClosureViolations(closure, matches)).toEqual([])
}

describe("import-closure analyzer adversarial fixtures", () => {
  it("collects every supported runtime import/export form", () => {
    const projectRoot = createFixtureProject({
      "entry.ts": `
        import defaultValue from "./deps/default"
        import mixedDefault, { type MixedType } from "./deps/mixed"
        import * as namespaceValue from "./deps/namespace"
        import { runtimeValue } from "./deps/named"
        import { runtimeMixed, type RuntimeType } from "./deps/named-mixed"
        import {} from "./deps/empty"
        import "./deps/side-effect"
        export { reexported } from "./deps/reexport"
        export { runtimeReexport, type ReexportType } from "./deps/reexport-mixed"
        export {} from "./deps/export-empty"
        export * from "./deps/export-star"
        export * as exportedNamespace from "./deps/export-namespace"
        import staticAttributes from "./deps/static-attributes.json" with { type: "json" }
        void import("./deps/dynamic")
        void import("./deps/attributes.json", { with: { type: "json" } })
        void import(\`./deps/template\`)
        const values = [defaultValue, mixedDefault, namespaceValue, runtimeValue, runtimeMixed, staticAttributes]
        void values
      `,
      "deps/default.ts": "export default 1",
      "deps/mixed.ts": "export default 1; export type MixedType = string",
      "deps/namespace.ts": "export const namespaceMember = 1",
      "deps/named.ts": "export const runtimeValue = 1",
      "deps/named-mixed.ts":
        "export const runtimeMixed = 1; export type RuntimeType = string",
      "deps/empty.ts": "globalThis.Object",
      "deps/side-effect.ts": "globalThis.Array",
      "deps/reexport.ts": "export const reexported = 1",
      "deps/reexport-mixed.ts":
        "export const runtimeReexport = 1; export type ReexportType = string",
      "deps/export-empty.ts": "globalThis.Promise",
      "deps/export-star.ts": "export const star = 1",
      "deps/export-namespace.ts": "export const namespaceExport = 1",
      "deps/static-attributes.json": '{"static":true}',
      "deps/dynamic.ts": "export const dynamicValue = 1",
      "deps/attributes.json": '{"ok":true}',
      "deps/template.ts": "export const templateValue = 1",
    })

    const closure = collectFixtureClosure(projectRoot)
    for (const expectedPath of [
      "deps/default.ts",
      "deps/mixed.ts",
      "deps/namespace.ts",
      "deps/named.ts",
      "deps/named-mixed.ts",
      "deps/empty.ts",
      "deps/side-effect.ts",
      "deps/reexport.ts",
      "deps/reexport-mixed.ts",
      "deps/export-empty.ts",
      "deps/export-star.ts",
      "deps/export-namespace.ts",
      "deps/static-attributes.json",
      "deps/dynamic.ts",
      "deps/attributes.json",
      "deps/template.ts",
    ]) {
      expect(closure.files).toContain(expectedPath)
    }
  })

  it("excludes only fully erased type-only references", () => {
    const projectRoot = createFixtureProject({
      "entry.ts": `
        import type TypeDefault from "./types/default"
        import { type NamedType } from "./types/named"
        export type { ExportedType } from "./types/exported"
        let value: TypeDefault | NamedType | import("./types/import-type").ImportType
        void value
      `,
      "types/default.ts": "export default interface TypeDefault {}",
      "types/named.ts": "export type NamedType = string",
      "types/exported.ts": "export type ExportedType = string",
      "types/import-type.ts": "export type ImportType = string",
    })

    expect(collectFixtureClosure(projectRoot).files).toEqual(["entry.ts"])
  })

  it("resolves aliases, relative/index imports, JSON, JS variants, and Windows separators", () => {
    const projectRoot = createFixtureProject({
      "entry.ts": String.raw`
        import "@/alias/value"
        import "./relative"
        import "./directory"
        import data from "./data.json"
        import "./explicit.js"
        import "./explicit.mjs"
        import "./explicit.cjs"
        import ".\\windows"
        void data
      `,
      "alias/value.ts": "export const aliasValue = 1",
      "relative.tsx": "export const Relative = () => null",
      "directory/index.ts": "export const indexValue = 1",
      "data.json": '{"value":1}',
      "explicit.js": "export const jsValue = 1",
      "explicit.mjs": "export const mjsValue = 1",
      "explicit.cjs": "module.exports = 1",
      "windows.ts": "export const windowsValue = 1",
    })

    expect(collectFixtureClosure(projectRoot).files).toEqual(
      expect.arrayContaining([
        "alias/value.ts",
        "relative.tsx",
        "directory/index.ts",
        "data.json",
        "explicit.js",
        "explicit.mjs",
        "explicit.cjs",
        "windows.ts",
      ])
    )
  })

  it("traverses CommonJS require, import-equals, barrels, and cycles", () => {
    const projectRoot = createFixtureProject({
      "entry.ts": `
        import legacy = require("./legacy")
        export * from "./barrel"
        void legacy
      `,
      "legacy.ts": "export = { ok: true }",
      "barrel.ts": 'export * from "./cycle-a"',
      "cycle-a.ts": 'export * from "./cycle-b"; export const a = 1',
      "cycle-b.ts":
        'const other = require("./common.cjs"); export * from "./cycle-a"; void other',
      "common.cjs": "module.exports = { ok: true }",
    })

    const closure = collectFixtureClosure(projectRoot)
    expect(closure.files).toEqual(
      expect.arrayContaining([
        "entry.ts",
        "legacy.ts",
        "barrel.ts",
        "cycle-a.ts",
        "cycle-b.ts",
        "common.cjs",
      ])
    )
    expect(new Set(closure.files).size).toBe(closure.files.length)
  })

  it("fails closed with bounded importer/specifier/candidate diagnostics", () => {
    const unresolvedImports = Array.from(
      { length: 12 },
      (_, index) => `import "./missing-${index}"`
    ).join("\n")
    const projectRoot = createFixtureProject({ "entry.ts": unresolvedImports })

    let error: unknown
    try {
      collectFixtureClosure(projectRoot, "entry.ts", {
        maxDiagnosticIssues: 3,
      })
    } catch (caught) {
      error = caught
    }

    expect(error).toBeInstanceOf(ImportClosureAnalysisError)
    expect((error as ImportClosureAnalysisError).issues).toHaveLength(12)
    expect((error as Error).message).toContain("Showing 3 of 12 issue(s)")
    expect((error as Error).message).toContain("entry.ts -> ./missing-0")
    expect((error as Error).message).toContain("attempted")
    expect((error as Error).message).toContain("missing-0.ts")
  })

  it("fails closed when a local import resolves outside the analyzed root", () => {
    const fixtureRoot = createFixtureProject({
      "project/entry.ts": 'import "../outside"',
      "outside.ts": "export const escaped = true",
    })
    const projectRoot = path.join(fixtureRoot, "project")

    expect(() => collectFixtureClosure(projectRoot)).toThrow(
      ImportClosureAnalysisError
    )
    expect(() => collectFixtureClosure(projectRoot)).toThrow(
      /outside the analyzed project root/
    )
    expect(() => collectFixtureClosure(projectRoot)).toThrow(
      /entry\.ts -> \.\.\/outside/
    )
  })

  it("fails closed on parser diagnostics", () => {
    const projectRoot = createFixtureProject({
      "entry.ts": 'import { broken from "./dependency"',
      "dependency.ts": "export const dependency = 1",
    })

    expect(() => collectFixtureClosure(projectRoot)).toThrow(
      ImportClosureAnalysisError
    )
    expect(() => collectFixtureClosure(projectRoot)).toThrow(/parse|expected/i)
  })

  it("normalizes case for forbidden paths and detects barrel-hidden history artifacts", () => {
    const caseDifferentSecret =
      process.platform === "win32" ? "./forbidden/SECRET" : "./Forbidden/Secret"
    const projectRoot = createFixtureProject({
      "entry.ts": `export * from "./Barrel"; export * from "${caseDifferentSecret}"`,
      "Barrel.ts": `
        export * from "./data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-07-30.json"
        export * from "./lib/taxonomy/data/service-gig-release-registry"
      `,
      "Forbidden/Secret.ts": "export const secret = 1",
      "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-07-30.json":
        '{"release":1}',
      "lib/taxonomy/data/service-gig-release-registry.ts":
        "export const registry = 1",
    })

    const closure = collectFixtureClosure(projectRoot)
    expect(
      pathsMatching(closure, (filePath) =>
        filePath.includes("forbidden/secret.ts")
      )
    ).toHaveLength(1)
    expect(
      pathsMatching(closure, (filePath) =>
        filePath.includes("candidate-2026-07-30.json")
      )
    ).toHaveLength(1)
    expect(
      pathsMatching(closure, (filePath) =>
        filePath.includes("service-gig-release-registry")
      )
    ).toHaveLength(1)
    expect(normalizePathForComparison("FORBIDDEN\\Secret.TS")).toBe(
      "forbidden/secret.ts"
    )
  })

  it("bounds violation chains while reporting the total", () => {
    const projectRoot = createFixtureProject({
      "entry.ts": 'export * from "./barrel"',
      "barrel.ts": `
        export * from "./forbidden-a"
        export * from "./forbidden-b"
        export * from "./forbidden-c"
      `,
      "forbidden-a.ts": "export const a = 1",
      "forbidden-b.ts": "export const b = 1",
      "forbidden-c.ts": "export const c = 1",
    })
    const closure = collectFixtureClosure(projectRoot)
    const matches = pathsMatching(closure, (filePath) =>
      filePath.includes("forbidden-")
    )
    const diagnostics = formatClosureViolations(closure, matches, 2, 2)

    expect(diagnostics).toContain("Showing 2 of 3 violation(s)")
    expect(diagnostics).toContain("more)")
  })
})

describe("actual browse static value-import closures", () => {
  it("isolates Shop from Services taxonomy and schema data", () => {
    const closure = collectImportClosure("app/[locale]/(public)/shop/page.tsx")
    expectNoMatchingPaths(
      closure,
      (filePath) =>
        filePath.includes("data/taxonomy/services/") ||
        filePath.includes("lib/taxonomy/data/services") ||
        filePath.includes("service-gig-schema") ||
        filePath.includes("service-brief-schema")
    )
  })

  it("isolates Services from Shop taxonomy, wizard, and catalog data", () => {
    const closure = collectImportClosure(
      "app/[locale]/(public)/services/page.tsx"
    )
    expectNoMatchingPaths(
      closure,
      (filePath) =>
        filePath.includes("data/taxonomy/shop/") ||
        filePath.includes("lib/taxonomy/data/shop") ||
        filePath.includes("shop-wizard-schema") ||
        filePath.includes("shop-catalog")
    )

    expect(
      pathsMatching(closure, (filePath) =>
        filePath.endsWith(
          "data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json"
        )
      )
    ).toHaveLength(1)
  })

  it("keeps the Provider Service entry point free of Shop taxonomy data", () => {
    const closure = collectImportClosure(
      "app/[locale]/(public)/providers/[publicHandle]/page.tsx"
    )
    expectNoMatchingPaths(
      closure,
      (filePath) =>
        filePath.includes("data/taxonomy/shop/") ||
        filePath.includes("lib/taxonomy/data/shop") ||
        filePath.includes("shop-wizard-schema") ||
        filePath.includes("shop-catalog")
    )
  })

  it("keeps common browse DTO/projection utility modules data-free", () => {
    for (const entry of [
      "features/discovery-browse/types.ts",
      "features/discovery-browse/browse-adapter-utils.ts",
      "features/discovery-browse/taxonomy-projection-types.ts",
      "features/discovery-browse/taxonomy-projection-utils.ts",
    ]) {
      const closure = collectImportClosure(entry)
      expectNoMatchingPaths(
        closure,
        (filePath) =>
          filePath.includes("data/taxonomy/shop/") ||
          filePath.includes("data/taxonomy/services/") ||
          filePath.includes("lib/taxonomy/data/")
      )
    }
  })

  it("keeps the normal taxonomy barrel free of validation and raw datasets", () => {
    const closure = collectImportClosure("lib/taxonomy/index.ts")
    expectNoMatchingPaths(closure, (filePath) =>
      filePath.includes("lib/taxonomy/validation")
    )
    expectNoMatchingPaths(closure, (filePath) =>
      filePath.includes("lib/taxonomy/data/")
    )
  })

  it("keeps candidate.1 and release history out of every public browse closure", () => {
    for (const entry of [
      "app/[locale]/(public)/shop/page.tsx",
      "app/[locale]/(public)/services/page.tsx",
      "app/[locale]/(public)/providers/[publicHandle]/page.tsx",
    ]) {
      const closure = collectImportClosure(entry)
      expectNoMatchingPaths(
        closure,
        (filePath) =>
          filePath.includes("service-gig-release-registry") ||
          filePath.endsWith(
            "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-07-30.json"
          )
      )
    }
  })
})
