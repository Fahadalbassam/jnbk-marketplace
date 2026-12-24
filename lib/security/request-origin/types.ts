import "server-only"

/** Normalized host identity: lowercase hostname and explicit port when non-default. */
export type NormalizedHost = Readonly<{
  scheme: "http" | "https"
  hostname: string
  port: number
  hostHeaderValue: string
}>

export type TrustedHostValidationResult =
  | Readonly<{ ok: true; host: NormalizedHost }>
  | Readonly<{ ok: false; reason: TrustedHostRejectionReason }>

export type TrustedHostRejectionReason =
  | "missing"
  | "malformed"
  | "comma_separated"
  | "userinfo"
  | "not_allowlisted"
  | "admin_public_confusion"

export type OriginValidationResult =
  | Readonly<{ ok: true; origin: string }>
  | Readonly<{ ok: false; reason: OriginRejectionReason }>

export type OriginRejectionReason =
  | "missing"
  | "null"
  | "malformed"
  | "mismatch"
  | "not_allowlisted"
  | "cross_site_fetch"

export type TrustedRequestMetadata = Readonly<{
  targetHost: NormalizedHost
  sourceOrigin: string
  fetchSite: string | null
  method: string
  contentType: string | null
}>
