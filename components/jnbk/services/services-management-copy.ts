import type { Dictionary } from "@/lib/i18n/dictionary"

/**
 * Localized copy for the My Services management surface.
 *
 * This lives outside the client component so a server component can call the
 * selector directly. A function exported from a `"use client"` module becomes
 * a client reference, and calling one during server rendering fails at
 * request time rather than at build or type-check time.
 */
export type ServicesManagementCopyKey = Extract<
  keyof Dictionary,
  `servicesProviderGigs${string}`
>

export type ServicesManagementCopy = Readonly<
  Pick<Dictionary, ServicesManagementCopyKey>
>

const COPY_KEY_PREFIX = "servicesProviderGigs"

export function selectServicesManagementCopy(
  dictionary: Dictionary
): ServicesManagementCopy {
  const entries: [string, string][] = []
  for (const [key, value] of Object.entries(dictionary)) {
    if (key.startsWith(COPY_KEY_PREFIX)) entries.push([key, value])
  }
  return Object.freeze(Object.fromEntries(entries)) as ServicesManagementCopy
}
