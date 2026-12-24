"use client"

import Link from "next/link"
import { useParams } from "next/navigation"

import { Button } from "@/components/ui/button"
import { isLocale, type Locale } from "@/lib/i18n/locales"
import { getMessage } from "@/lib/i18n/messages"

type WorkspaceErrorProps = Readonly<{
  error: Error & { digest?: string }
  unstable_retry: () => void
}>

export default function WorkspaceError({
  unstable_retry,
}: WorkspaceErrorProps) {
  const params = useParams<{ locale?: string | string[] }>()
  const candidate = params?.locale
  const locale: Locale =
    typeof candidate === "string" && isLocale(candidate) ? candidate : "en"

  return (
    <main className="marketplace-page-canvas flex min-h-dvh items-center justify-center px-4 py-10">
      <section className="w-full max-w-md space-y-4 rounded-xl border border-border bg-popover p-5 text-popover-foreground">
        <div className="space-y-1">
          <h1 className="font-heading text-base font-medium">
            {getMessage(locale, "workspaceErrorTitle")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {getMessage(locale, "workspaceErrorDescription")}
          </p>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button
            nativeButton={false}
            render={<Link href={`/${locale}`} />}
            variant="outline"
            size="lg"
            className="min-h-11"
          >
            {getMessage(locale, "navHome")}
          </Button>
          <Button
            type="button"
            size="lg"
            className="min-h-11"
            onClick={unstable_retry}
          >
            {getMessage(locale, "retry")}
          </Button>
        </div>
      </section>
    </main>
  )
}
