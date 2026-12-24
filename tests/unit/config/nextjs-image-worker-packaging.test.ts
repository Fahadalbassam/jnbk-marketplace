import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { IMAGE_WORKER_ENTRY_PATH } from "@/lib/uploads/image-inspection"

describe("nextjs image worker packaging", () => {
  it("keeps worker and policy assets in the production layout without speculative tracing", () => {
    const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8")
    expect(config).not.toMatch(/serverExternalPackages/u)
    expect(config).not.toMatch(/output:\s*["']standalone["']/u)
    expect(IMAGE_WORKER_ENTRY_PATH).toBe(
      resolve(process.cwd(), "lib/uploads/image-worker-entry.mjs")
    )
    const workerSource = readFileSync(IMAGE_WORKER_ENTRY_PATH, "utf8")
    expect(workerSource).toContain("INSPECTION_ONLY")
    expect(workerSource).toContain("DERIVATIVES_ONLY")
    expect(workerSource).not.toContain("inspect-and-derivatives")
    expect(
      readFileSync(
        join(process.cwd(), "lib/uploads/policies/service-media-integrity-v1.json"),
        "utf8"
      )
    ).toContain("service-media-integrity-v1")
    expect(
      readFileSync(
        join(
          process.cwd(),
          "lib/uploads/policies/service-media-derivatives-v1.json"
        ),
        "utf8"
      )
    ).toContain("service-media-derivatives-v1")
    expect(readFileSync(join(process.cwd(), "proxy.ts"), "utf8")).toContain(
      "auth0"
    )
    expect(() => readFileSync(join(process.cwd(), "middleware.ts"))).toThrow()
  })
})
