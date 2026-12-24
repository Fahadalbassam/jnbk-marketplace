export type HealthLiveStatus = "live"

export type HealthReadyStatus = "ready" | "not_ready"

export type HealthLiveBody = Readonly<{
  status: HealthLiveStatus
}>

export type HealthReadyBody = Readonly<{
  status: HealthReadyStatus
}>

export const HEALTH_CACHE_CONTROL = "no-store" as const

const SENSITIVE_HEALTH_KEYS = [
  "mongodb",
  "uri",
  "secret",
  "password",
  "token",
  "credential",
  "host",
  "stack",
  "trace",
  "provider",
  "neoleap",
  "authentica",
  "cloudmersive",
  "zoom",
  "oto",
  "resend",
  "auth0",
  "r2",
  "index",
  "collection",
  "database",
  "dbName",
] as const

export function projectHealthLiveBody(): HealthLiveBody {
  return Object.freeze({ status: "live" })
}

export function projectHealthReadyBody(ready: boolean): HealthReadyBody {
  return Object.freeze({ status: ready ? "ready" : "not_ready" })
}

export function assertHealthProjectionSafe(body: unknown): void {
  const serialized = JSON.stringify(body).toLowerCase()
  for (const key of SENSITIVE_HEALTH_KEYS) {
    if (serialized.includes(`"${key}"`)) {
      throw new Error(`Health projection leaked sensitive key: ${key}`)
    }
  }
}
