import Link from "next/link"

import type { Locale } from "@/lib/i18n/locales"
import {
  PATTERN_MARK_ON_DARK,
  PATTERN_MARK_ON_DARK_SOURCE_HEIGHT,
  PATTERN_MARK_ON_DARK_SOURCE_WIDTH,
  PATTERN_MARK_ON_LIGHT,
  PATTERN_MARK_ON_LIGHT_SOURCE_HEIGHT,
  PATTERN_MARK_ON_LIGHT_SOURCE_WIDTH,
} from "@/lib/brand/pattern-mark-paths"
import { cn } from "@/lib/utils"

export function DashboardLogoCorner({
  locale,
  label,
  expanded = false,
  className,
}: {
  locale: Locale
  label: string
  expanded?: boolean
  className?: string
}) {
  return (
    <Link
      href={`/${locale}/dashboard`}
      aria-label={label}
      className={cn(
        "flex min-h-11 min-w-11 items-center gap-2 overflow-hidden rounded-md px-2 text-foreground no-underline outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        className
      )}
    >
      <span className="flex size-7 shrink-0 items-center justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={PATTERN_MARK_ON_DARK}
          alt=""
          width={PATTERN_MARK_ON_DARK_SOURCE_WIDTH}
          height={PATTERN_MARK_ON_DARK_SOURCE_HEIGHT}
          className="hidden size-7 object-contain dark:block"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={PATTERN_MARK_ON_LIGHT}
          alt=""
          width={PATTERN_MARK_ON_LIGHT_SOURCE_WIDTH}
          height={PATTERN_MARK_ON_LIGHT_SOURCE_HEIGHT}
          className="size-7 object-contain dark:hidden"
        />
      </span>
      {expanded ? (
        <span className="truncate text-sm font-semibold tracking-wide">
          JNBK
        </span>
      ) : null}
    </Link>
  )
}
