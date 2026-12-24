import Link from "next/link"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import type { PublicProviderRecord } from "@/features/discovery-browse/types"
import type { Locale } from "@/lib/i18n/locales"

export function ProviderCard({
  provider,
  locale,
  copy,
}: {
  provider: PublicProviderRecord
  locale: Locale
  copy: BrowseCopy
}) {
  return (
    <article
      className="flex h-full min-w-0 flex-col rounded-2xl border border-border/70 bg-card/40 p-5"
      data-provider-card=""
    >
      <div className="flex items-start gap-3">
        <Avatar size="lg">
          <AvatarFallback>{provider.initials}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 space-y-1">
          <h3 className="truncate text-base font-semibold">
            {provider.displayName}
          </h3>
          <p className="line-clamp-2 text-sm leading-6 text-muted-foreground">
            {provider.headline}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {provider.skillLabels.slice(0, 3).map((skill) => (
          <Badge key={skill} variant="outline">
            {skill}
          </Badge>
        ))}
      </div>
      <p className="mt-4 line-clamp-1 text-xs text-muted-foreground">
        {provider.categoryLabels.join(" · ")}
      </p>
      <Separator className="my-4" />
      <div className="mt-auto flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{copy.startingPrice}</p>
          <p className="truncate text-sm font-semibold">
            {provider.startingPriceReference}
          </p>
        </div>
        <Button
          nativeButton={false}
          variant="outline"
          size="sm"
          className="min-h-11 shrink-0 rounded-full px-3"
          render={
            <Link href={`/${locale}/providers/${provider.providerId}`} />
          }
        >
          {copy.lookAtProfile}
        </Button>
      </div>
    </article>
  )
}
