import type { Dictionary } from "@/lib/i18n/dictionary"

export function SkipLink({
  dictionary,
}: {
  dictionary: Pick<Dictionary, "skipToContent">
}) {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow focus:ring-2 focus:ring-ring"
    >
      {dictionary.skipToContent}
    </a>
  )
}
