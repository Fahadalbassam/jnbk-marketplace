import "server-only"

export { loadConfig } from "@/lib/config/load-config"
export { loadAuthProxyConfig } from "@/lib/config/load-auth-proxy-config"
export { loadPublicAppUrl } from "@/lib/config/load-public-app-url"
export type { AuthProxyConfig } from "@/lib/config/load-auth-proxy-config"
export { ConfigValidationError } from "@/lib/config/errors"
export type { AppConfig, DisabledOrConfigured } from "@/lib/config/schema"
export type { OtoConfig, OtoMode } from "@/lib/shipping/oto/config"
