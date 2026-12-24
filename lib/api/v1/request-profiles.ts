import "server-only"

export const REQUEST_PROFILES = {
  PUBLIC_READ: "PUBLIC_READ",
  BROWSER_COOKIE_MUTATION: "BROWSER_COOKIE_MUTATION",
  MOBILE_BEARER_MUTATION: "MOBILE_BEARER_MUTATION",
  PROVIDER_WEBHOOK: "PROVIDER_WEBHOOK",
  INTERNAL_JOB: "INTERNAL_JOB",
} as const

export type RequestProfile =
  (typeof REQUEST_PROFILES)[keyof typeof REQUEST_PROFILES]

export type UnsupportedProfileResult = Readonly<{
  ok: false
  code: "REQUEST_INVALID"
  message: string
  status: 400 | 501
}>

export function rejectUnsupportedProfile(
  profile: RequestProfile
): UnsupportedProfileResult | null {
  switch (profile) {
    case REQUEST_PROFILES.BROWSER_COOKIE_MUTATION:
    case REQUEST_PROFILES.MOBILE_BEARER_MUTATION:
    case REQUEST_PROFILES.PUBLIC_READ:
      return null
    default:
      return Object.freeze({
        ok: false,
        code: "REQUEST_INVALID",
        message: "This request profile is not available.",
        status: 501,
      })
  }
}
