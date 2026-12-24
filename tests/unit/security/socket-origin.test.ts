import { describe, it, expect } from "vitest"
import type { AppConfig } from "@/lib/config/schema"
import { validateSocketOrigin } from "@/lib/security/socket-origin"
const config = {
  runtime: { appEnv: "production", appOrigin: "https://jnbk.sa" },
  socket: { allowedOrigins: ["https://jnbk.sa", "https://app.jnbk.sa"] },
  requestSecurity: {
    publicOrigin: "https://jnbk.sa",
    allowedTargetOrigins: [],
    localDevelopmentOrigins: [],
    trustedProxy: {
      enabled: true,
      requiredIngressMarker: "proof-marker",
      networkKeyMaterial: "proof-only".repeat(8),
    },
  },
} as unknown as AppConfig
const valid = () =>
  new Headers({
    host: "jnbk.sa",
    origin: "https://jnbk.sa",
    "x-forwarded-proto": "https",
    "x-jnbk-ingress": "proof-marker",
    "cf-connecting-ip": "203.0.113.4",
  })
describe("exact socket web ingress", () => {
  it("requires trusted TLS ingress and permits only configured same-origin authorities", () => {
    expect(validateSocketOrigin(config, valid())).toBe(true)
    const other = valid()
    other.set("host", "app.jnbk.sa")
    other.set("origin", "https://app.jnbk.sa")
    expect(validateSocketOrigin(config, other)).toBe(true)
    const normalized = valid()
    normalized.set("host", "JNBK.sa:443")
    expect(validateSocketOrigin(config, normalized)).toBe(true)
  })
  it.each([
    ["origin", null],
    ["origin", "null"],
    ["origin", "https://jnbk.sa/"],
    ["origin", "https://jnbk.sa.attacker.invalid"],
    ["host", "attacker.invalid"],
    ["x-forwarded-host", "attacker.invalid"],
    ["x-forwarded-proto", "http"],
    ["x-forwarded-proto", null],
    ["x-jnbk-ingress", "wrong"],
    ["cf-connecting-ip", "bad"],
    ["x-forwarded-for", "203.0.113.1, 203.0.113.2"],
  ])("rejects %s=%s", (name, value) => {
    const headers = valid()
    if (value === null) headers.delete(name!)
    else headers.set(name!, value!)
    expect(validateSocketOrigin(config, headers)).toBe(false)
  })
})
