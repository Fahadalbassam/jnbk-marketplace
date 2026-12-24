import type { Dictionary } from "@/lib/i18n/get-dictionary"
import type { Locale } from "@/lib/i18n/locales"

export function FoundationPlaceholder({
  dictionary,
}: {
  locale: Locale
  dictionary: Dictionary
}) {
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-xl flex-col gap-4 p-6"
    >
      <div className="grid gap-2 text-sm">
        <h1 className="font-medium">{dictionary.foundationTitle}</h1>
        <p>{dictionary.foundationInitialized}</p>
        <p className="text-muted-foreground">
          {dictionary.foundationNoProductUi}
        </p>
      </div>
    </main>
  )
}
