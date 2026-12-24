import type { Dictionary } from "@/lib/i18n/dictionary"

export type ServiceLifecycleCopyKey = Extract<
  keyof Dictionary,
  `servicesLifecycle${string}`
>

export type ServiceLifecycleCopy = Readonly<
  Pick<Dictionary, ServiceLifecycleCopyKey>
>

export function selectServiceLifecycleCopy(
  dictionary: Dictionary
): ServiceLifecycleCopy {
  const entries: [string, string][] = []
  for (const [key, value] of Object.entries(dictionary)) {
    if (key.startsWith("servicesLifecycle")) entries.push([key, value])
  }
  return Object.freeze(Object.fromEntries(entries)) as ServiceLifecycleCopy
}
