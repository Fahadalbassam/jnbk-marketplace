/**
 * G1C3A — Production runtime contract regression tests.
 *
 * These are static source-level contract tests.  No network calls are made.
 * The one behavioural test (missing-marker exit) spawns a short-lived child
 * process that terminates before any HTTP connection is attempted.
 */

import { spawnSync } from "node:child_process"
import { readFileSync, existsSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

// ── File paths ────────────────────────────────────────────────────────────────

const ROOT = path.resolve(process.cwd())

function root(...segments: string[]) {
  return path.join(ROOT, ...segments)
}

const DOCKERFILE = root("Dockerfile")
const COMPOSE_YAML = root("compose.yaml")
const HEALTHCHECK_SCRIPT = root("scripts", "container-healthcheck.cjs")
const REGISTER_SCRIPT = root("scripts", "register-server-only.cjs")
const ENV_EXAMPLE = root(".env.production.example")
const SERVER_TS = root("server.ts")
const INSTRUMENTATION_TS = root("instrumentation.ts")

// Read once; all tests share the same buffers.
const dockerfile = readFileSync(DOCKERFILE, "utf8")
const composeYaml = readFileSync(COMPOSE_YAML, "utf8")
const healthcheckScript = readFileSync(HEALTHCHECK_SCRIPT, "utf8")
const envExample = readFileSync(ENV_EXAMPLE, "utf8")
const serverTs = readFileSync(SERVER_TS, "utf8")
const instrumentationTs = readFileSync(INSTRUMENTATION_TS, "utf8")

// ── 1. Image copies register-server-only.cjs ──────────────────────────────────

describe("image self-containment: register-server-only.cjs", () => {
  it("source file exists at scripts/register-server-only.cjs", () => {
    expect(existsSync(REGISTER_SCRIPT)).toBe(true)
  })

  it("Dockerfile COPY bakes register-server-only.cjs into the runtime image", () => {
    expect(dockerfile).toMatch(
      /COPY --from=build[^\n]+register-server-only\.cjs[^\n]+register-server-only\.cjs/
    )
  })
})

// ── 2. Runtime preloads register-server-only.cjs ─────────────────────────────

describe("image self-containment: NODE_OPTIONS preload", () => {
  it("Dockerfile sets NODE_OPTIONS to --require register-server-only.cjs", () => {
    expect(dockerfile).toMatch(
      /NODE_OPTIONS=.*--require[^\n]+register-server-only\.cjs/
    )
  })

  it("NODE_OPTIONS references the deterministic in-image path /opt/jnbk/scripts/", () => {
    expect(dockerfile).toMatch(
      /NODE_OPTIONS=.*\/opt\/jnbk\/scripts\/register-server-only\.cjs/
    )
  })
})

// ── 3. Default CMD remains tsx server.ts ─────────────────────────────────────

describe("image default command", () => {
  it("Dockerfile CMD is ./node_modules/.bin/tsx server.ts", () => {
    expect(dockerfile).toMatch(
      /CMD\s*\[\s*"\.\/node_modules\/\.bin\/tsx"\s*,\s*"server\.ts"\s*\]/
    )
  })
})

// ── 4. Health helper refuses missing marker (behavioural) ─────────────────────

describe("health helper: missing configuration exits non-zero", () => {
  it("exits 2 when JNBK_TRUSTED_PROXY_INGRESS_MARKER is absent", () => {
    const result = spawnSync(process.execPath, [HEALTHCHECK_SCRIPT], {
      env: {
        PATH: process.env.PATH,
        APP_ORIGIN: "https://jnbk.sa",
        PORT: "19999",
        // deliberately omit JNBK_TRUSTED_PROXY_INGRESS_MARKER
      } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 5000,
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/JNBK_TRUSTED_PROXY_INGRESS_MARKER/)
  })

  it("exits 2 when APP_ORIGIN is absent", () => {
    const result = spawnSync(process.execPath, [HEALTHCHECK_SCRIPT], {
      env: {
        PATH: process.env.PATH,
        PORT: "19999",
        // deliberately omit APP_ORIGIN
      } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 5000,
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/APP_ORIGIN/)
  })

  it("exits 2 when APP_ORIGIN is not a valid URL", () => {
    const result = spawnSync(process.execPath, [HEALTHCHECK_SCRIPT], {
      env: {
        PATH: process.env.PATH,
        APP_ORIGIN: "not-a-url",
        PORT: "19999",
        JNBK_TRUSTED_PROXY_INGRESS_MARKER: "some-marker",
      } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 5000,
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/APP_ORIGIN/)
  })
})

// ── 5. Health helper derives Host from APP_ORIGIN ────────────────────────────

describe("health helper: Host derivation", () => {
  it("reads APP_ORIGIN from env", () => {
    expect(healthcheckScript).toMatch(/process\.env\.APP_ORIGIN/)
  })

  it("uses new URL() to parse APP_ORIGIN", () => {
    expect(healthcheckScript).toMatch(/new URL\s*\(/)
  })

  it("derives canonical host via .host", () => {
    expect(healthcheckScript).toMatch(/originUrl\.host/)
  })

  it("sets Host header from the derived canonical host", () => {
    expect(healthcheckScript).toMatch(/Host\s*:\s*canonicalHost/)
  })
})

// ── 6. Health helper: marker and forwarded-proto without logging ──────────────

describe("health helper: headers supplied; marker not logged", () => {
  it("sends x-jnbk-ingress header", () => {
    expect(healthcheckScript).toMatch(/'x-jnbk-ingress'\s*:\s*marker/)
  })

  it("sends x-forwarded-proto: https", () => {
    expect(healthcheckScript).toMatch(/'x-forwarded-proto'\s*:\s*'https'/)
  })

  it("does not write the marker value to stdout or stderr", () => {
    // The script must reference `marker` in headers but never log it.
    // Reject patterns that would emit the marker value at runtime.
    expect(healthcheckScript).not.toMatch(
      /process\.stdout\.write[^)]+marker|process\.stderr\.write[^)]+marker|console\.log[^)]+marker|console\.error[^)]+marker/
    )
  })
})

// ── 7. Health helper: wrong HTTP status fails ─────────────────────────────────

describe("health helper: wrong HTTP status", () => {
  it("checks that statusCode === 200", () => {
    expect(healthcheckScript).toMatch(/status\s*!==\s*200/)
  })

  it("calls exitOnce(1, …) on wrong status", () => {
    const wrongStatusBlock = healthcheckScript.match(
      /status\s*!==\s*200[\s\S]{0,200}exitOnce\(1/
    )
    expect(wrongStatusBlock).not.toBeNull()
  })
})

// ── 8. Health helper: wrong JSON body fails ───────────────────────────────────

describe("health helper: wrong response body", () => {
  it("parses the response body as JSON", () => {
    expect(healthcheckScript).toMatch(/JSON\.parse/)
  })

  it("checks body.status === expected live status", () => {
    expect(healthcheckScript).toMatch(/body\.status\s*===\s*EXPECTED_STATUS/)
  })

  it("calls exitOnce(1, …) on body mismatch", () => {
    const bodyMismatch = healthcheckScript.match(
      /unexpected response body shape[\s\S]{0,100}exitOnce\(1|exitOnce\(1[\s\S]{0,100}unexpected response body shape/
    )
    expect(bodyMismatch).not.toBeNull()
  })
})

// ── 9. Dockerfile HEALTHCHECK invokes canonical helper ───────────────────────

describe("Dockerfile HEALTHCHECK", () => {
  it("HEALTHCHECK directive is present", () => {
    expect(dockerfile).toMatch(/HEALTHCHECK --interval/)
  })

  it("HEALTHCHECK CMD invokes node + container-healthcheck.cjs (not inline JS)", () => {
    // The HEALTHCHECK spans two lines with \ continuation; check both parts.
    expect(dockerfile).toMatch(
      /CMD node \/opt\/jnbk\/scripts\/container-healthcheck\.cjs/
    )
  })

  it("HEALTHCHECK does NOT use bare fetch without Host/proxy headers", () => {
    // The old insecure probe must be removed.
    expect(dockerfile).not.toMatch(
      /CMD node -e.*fetch\('http:\/\/127\.0\.0\.1/
    )
  })

  it("HEALTHCHECK references the deterministic in-image path /opt/jnbk/scripts/", () => {
    expect(dockerfile).toMatch(
      /\/opt\/jnbk\/scripts\/container-healthcheck\.cjs/
    )
  })
})

// ── 10. compose.yaml healthcheck matches ─────────────────────────────────────

describe("compose.yaml healthcheck", () => {
  it("uses container-healthcheck.cjs (not inline JS)", () => {
    expect(composeYaml).toMatch(/container-healthcheck\.cjs/)
  })

  it("does NOT contain the old headerless fetch inline expression", () => {
    expect(composeYaml).not.toMatch(
      /fetch\('http:\/\/127\.0\.0\.1[^)]*health\/live'\)/
    )
  })

  it("uses the same canonical helper path as Dockerfile", () => {
    expect(composeYaml).toMatch(/\/opt\/jnbk\/scripts\/container-healthcheck\.cjs/)
  })
})

// ── 11. Env example includes trusted-proxy variables ─────────────────────────

describe("env example: trusted-proxy contract", () => {
  it("includes ADMIN_HOST", () => {
    expect(envExample).toMatch(/^ADMIN_HOST=/m)
  })

  it("includes JNBK_TRUSTED_PROXY_ENABLED", () => {
    expect(envExample).toMatch(/^JNBK_TRUSTED_PROXY_ENABLED=/m)
  })

  it("includes JNBK_TRUSTED_PROXY_INGRESS_MARKER", () => {
    expect(envExample).toMatch(/^JNBK_TRUSTED_PROXY_INGRESS_MARKER=/m)
  })

  it("JNBK_TRUSTED_PROXY_INGRESS_MARKER value is a placeholder, not a real secret", () => {
    const line = envExample
      .split(/\r?\n/)
      .find((l) => l.startsWith("JNBK_TRUSTED_PROXY_INGRESS_MARKER="))
    expect(line).toBeDefined()
    // Placeholder must use angle-bracket convention.
    expect(line).toMatch(/<[^>]+>/)
  })
})

// ── 12. RT1 registration contract unchanged ───────────────────────────────────

describe("RT1: realtime runtime registration contract", () => {
  it("server.ts calls registerRealtimeRuntime", () => {
    expect(serverTs).toMatch(/registerRealtimeRuntime/)
  })

  it("server.ts calls registerRealtimeRuntime after app.prepare()", () => {
    const prepareIdx = serverTs.indexOf("app.prepare()")
    // Use the call-site signature (with open paren) to skip the import declaration.
    const callIdx = serverTs.indexOf("registerRealtimeRuntime(")
    expect(prepareIdx).toBeGreaterThan(-1)
    expect(callIdx).toBeGreaterThan(prepareIdx)
  })

  it("instrumentation.ts does NOT call registerRealtimeRuntime", () => {
    expect(instrumentationTs).not.toMatch(/registerRealtimeRuntime/)
  })

  it("instrumentation.ts does NOT import createRealtimeApplicationRuntime", () => {
    expect(instrumentationTs).not.toMatch(/createRealtimeApplicationRuntime/)
  })
})
