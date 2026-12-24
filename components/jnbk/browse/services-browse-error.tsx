import { AlertCircle } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import Link from "next/link"

export function ServicesBrowseError({
  locale,
  dictionary,
  kind,
}: {
  locale: Locale
  dictionary: Dictionary
  kind: "unavailable" | "invalid"
}) {
  const title =
    kind === "invalid"
      ? dictionary.servicesBrowseInvalidTitle
      : dictionary.servicesBrowseUnavailableTitle
  const description =
    kind === "invalid"
      ? dictionary.servicesBrowseInvalidDescription
      : dictionary.servicesBrowseUnavailableDescription

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8"
      data-services-browse-error=""
    >
      <div className="mx-auto max-w-xl space-y-4 rounded-xl border bg-card p-6">
        <div className="flex items-start gap-3">
          <AlertCircle
            className="mt-0.5 size-5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="space-y-2">
            <h1 className="text-lg font-semibold">{title}</h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
        <Button
          nativeButton={false}
          render={<Link href={`/${locale}/services`} />}
          variant="outline"
          size="sm"
        >
          {dictionary.servicesBrowseRetry}
        </Button>
      </div>
    </main>
  )
}
