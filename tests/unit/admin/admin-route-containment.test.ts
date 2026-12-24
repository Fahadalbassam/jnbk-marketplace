import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

const repoRoot = resolve(import.meta.dirname, "../../..")

describe("admin route containment", () => {
  it("keeps proxy.ts as the sole request boundary", () => {
    expect(existsSync(resolve(repoRoot, "proxy.ts"))).toBe(true)
    expect(existsSync(resolve(repoRoot, "middleware.ts"))).toBe(false)
  })

  it("contains the internal admin-console namespace", () => {
    expect(
      existsSync(resolve(repoRoot, "app/admin-console/[locale]/layout.tsx"))
    ).toBe(true)
    expect(
      existsSync(
        resolve(repoRoot, "app/admin-console/[locale]/[[...path]]/page.tsx")
      )
    ).toBe(true)
  })

  it("keeps the internal catch-all inert", () => {
    const pageSource = readFileSync(
      resolve(repoRoot, "app/admin-console/[locale]/[[...path]]/page.tsx"),
      "utf8"
    )
    const layoutSource = readFileSync(
      resolve(repoRoot, "app/admin-console/[locale]/layout.tsx"),
      "utf8"
    )

    expect(pageSource).toContain("notFound()")
    expect(pageSource).not.toMatch(/Admin Dashboard|Overview|Needs Attention/i)
    expect(layoutSource).toContain("robots")
    expect(layoutSource).not.toMatch(
      /\b(login|session|repository|provider|Dashboard)\b/i
    )
    expect(layoutSource).not.toContain("AppDirectionProvider")
  })

  it("enforces inert catch-all, locale, and robots behavior", async () => {
    const pageModule = await import(
      "@/app/admin-console/[locale]/[[...path]]/page"
    )
    const layoutModule = await import("@/app/admin-console/[locale]/layout")

    expect(() => pageModule.default()).toThrow()
    expect(layoutModule.metadata).toMatchObject({
      robots: {
        index: false,
        follow: false,
      },
    })
    await expect(
      layoutModule.default({
        children: "inert",
        params: Promise.resolve({ locale: "unsupported" }),
      })
    ).rejects.toThrow()
    await expect(
      layoutModule.default({
        children: "inert",
        params: Promise.resolve({ locale: "en" }),
      })
    ).resolves.toBe("inert")
  })

  it("does not introduce admin API handlers", () => {
    expect(existsSync(resolve(repoRoot, "app/api/admin"))).toBe(false)
  })

  it("does not introduce admin auth implementation", () => {
    expect(existsSync(resolve(repoRoot, "app/admin-auth"))).toBe(false)
    expect(existsSync(resolve(repoRoot, "lib/auth/admin-auth0-proxy.ts"))).toBe(
      false
    )
  })

  it("contains direct public namespace access in root proxy", () => {
    const proxySource = readFileSync(resolve(repoRoot, "proxy.ts"), "utf8")

    expect(proxySource).toContain("handleAdminHostProxyRequest")
    expect(proxySource).toContain("/admin-auth/:path*")
    expect(proxySource).toContain("/api/:path*")
    expect(proxySource).not.toContain("/api/admin/:path*")
    expect(proxySource).toContain("handleAuthProxyRequest")
  })

  it("does not modify protected auth0, session, or database sources", () => {
    const auth0Proxy = readFileSync(
      resolve(repoRoot, "lib/auth/auth0-proxy.ts"),
      "utf8"
    )
    const webSessionLogout = readFileSync(
      resolve(repoRoot, "lib/auth/web-session-logout.ts"),
      "utf8"
    )

    expect(auth0Proxy).toContain("handleAuthProxyRequest")
    expect(webSessionLogout).toContain("revokeCurrentWebSessionForRequest")
    expect(existsSync(resolve(repoRoot, "lib/db/repositories/web-session.repository.ts"))).toBe(
      true
    )
  })
})
