import "server-only"

import type { OnboardingState } from "@/lib/auth/account-state"
import { sanitizeReturnPath } from "@/lib/auth/return-path"
import { locales, type Locale } from "@/lib/i18n/locales"

const TECHNICAL_ROUTE_ROOTS = [
  "/auth",
  "/admin-auth",
  "/api",
  "/_next",
] as const
const CALLBACK_PATH_BASE_URL = "https://callback-path.invalid"
const MAX_PATH_DECODE_DEPTH = 8

function matchesRouteRoot(pathname: string, root: string): boolean {
  return pathname === root || pathname.startsWith(`${root}/`)
}

function isOnboardingPath(pathname: string): boolean {
  if (matchesRouteRoot(pathname, "/onboarding")) {
    return true
  }
  return locales.some((locale) =>
    matchesRouteRoot(pathname, `/${locale}/onboarding`)
  )
}

function isTechnicalPath(pathname: string): boolean {
  return TECHNICAL_ROUTE_ROOTS.some(
    (root) =>
      matchesRouteRoot(pathname, root) ||
      locales.some((locale) => matchesRouteRoot(pathname, `/${locale}${root}`))
  )
}

function supportedLocaleRoot(pathname: string): Locale | null {
  return (
    locales.find((locale) => matchesRouteRoot(pathname, `/${locale}`)) ?? null
  )
}

function continuationPathname(path: string): string | null {
  try {
    const initialUrl = new URL(path, CALLBACK_PATH_BASE_URL)
    let decodedPathname = initialUrl.pathname

    for (let depth = 0; depth < MAX_PATH_DECODE_DEPTH; depth += 1) {
      const nextPathname = decodeURIComponent(decodedPathname)
      if (nextPathname === decodedPathname) {
        const normalizedUrl = new URL(nextPathname, CALLBACK_PATH_BASE_URL)
        if (normalizedUrl.origin !== initialUrl.origin) {
          return null
        }
        return normalizedUrl.pathname.toLowerCase()
      }
      decodedPathname = nextPathname
    }
  } catch {
    return null
  }

  return null
}

export type ResolveAuthCallbackDestinationInput = Readonly<{
  returnTo?: string
  onboardingState: OnboardingState
  defaultLocale: Locale
}>

/** Strict same-origin, localized product continuation for server routing. */
export function resolveSafeAuthProductContinuation(
  returnTo: string | undefined
): string | null {
  const continuation = sanitizeReturnPath(returnTo)
  if (continuation === "/") return null

  const pathname = continuationPathname(continuation)
  if (
    pathname === null ||
    supportedLocaleRoot(pathname) === null ||
    isTechnicalPath(pathname) ||
    isOnboardingPath(pathname)
  ) {
    return null
  }
  return continuation
}

/**
 * Resolve the post-callback product destination from current JNBK user state.
 * Technical/auth routes and onboarding loops are never valid continuations.
 */
export function resolveAuthCallbackDestination(
  input: ResolveAuthCallbackDestinationInput
): string {
  const localeRoot = `/${input.defaultLocale}`
  const continuation = resolveSafeAuthProductContinuation(input.returnTo)
  if (input.onboardingState !== "completed") {
    if (continuation === null) return `${localeRoot}/onboarding`

    const pathname = continuationPathname(continuation)
    const requestedLocale =
      pathname === null ? null : supportedLocaleRoot(pathname)
    const onboardingPath = `/${requestedLocale ?? input.defaultLocale}/onboarding`
    return `${onboardingPath}?returnTo=${encodeURIComponent(continuation)}`
  }

  return continuation ?? localeRoot
}
