import { isPlaceholderValue } from "@/lib/config/placeholder"

export type TurnstileMode = "disabled_local" | "sandbox" | "enforced"

export type TurnstileConfig = Readonly<{
  mode: TurnstileMode
  siteKey: string
  secretKey: string
  allowedHostnames: readonly string[]
  verificationEnabled: boolean
}>

export type TurnstileEnvInput = Readonly<{
  TURNSTILE_MODE: TurnstileMode
  NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
  TURNSTILE_ALLOWED_HOSTNAMES: string
  APP_ENV: "development" | "test" | "production"
}>

export function resolveTurnstileConfig(env: TurnstileEnvInput): TurnstileConfig {
  const allowedHostnames = Object.freeze(
    [...new Set(env.TURNSTILE_ALLOWED_HOSTNAMES.split(",").map((item) => item.trim()).filter(Boolean))]
  )

  if (env.TURNSTILE_MODE === "disabled_local") {
    return Object.freeze({
      mode: env.TURNSTILE_MODE,
      siteKey: "",
      secretKey: "",
      allowedHostnames,
      verificationEnabled: false,
    })
  }

  const siteKey = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? ""
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim() ?? ""
  const missing: string[] = []

  if (!siteKey) {
    missing.push("NEXT_PUBLIC_TURNSTILE_SITE_KEY")
  }
  if (!secretKey) {
    missing.push("TURNSTILE_SECRET_KEY")
  }
  if (missing.length > 0) {
    throw missing
  }

  if (isPlaceholderValue(siteKey) || isPlaceholderValue(secretKey)) {
    throw ["NEXT_PUBLIC_TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"]
  }

  if (env.APP_ENV === "production" && env.TURNSTILE_MODE !== "enforced") {
    throw ["TURNSTILE_MODE"]
  }

  return Object.freeze({
    mode: env.TURNSTILE_MODE,
    siteKey,
    secretKey,
    allowedHostnames,
    verificationEnabled: true,
  })
}
