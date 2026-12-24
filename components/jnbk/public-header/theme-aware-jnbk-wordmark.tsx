import Link from "next/link"

import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import {
  WORDMARK_INTRINSIC_HEIGHT,
  WORDMARK_INTRINSIC_WIDTH,
  WORDMARK_ON_DARK,
  WORDMARK_ON_LIGHT,
} from "@/lib/brand/wordmark-paths"
import { cn } from "@/lib/utils"

const wordmarkImageClass =
  "h-9 w-auto max-h-10 max-w-[5.75rem] object-contain sm:h-10 sm:max-w-[7.5rem]"

export function ThemeAwareJNBKWordmark({
  locale,
  dictionary,
}: {
  locale: Locale
  dictionary: Dictionary
}) {
  return (
    <Link
      href={`/${locale}`}
      className="inline-flex min-h-11 min-w-11 shrink-0 items-center text-foreground no-underline"
      aria-label={dictionary.wordmarkAlt}
      suppressHydrationWarning
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={WORDMARK_ON_DARK}
        alt=""
        width={WORDMARK_INTRINSIC_WIDTH}
        height={WORDMARK_INTRINSIC_HEIGHT}
        decoding="async"
        className={cn(wordmarkImageClass, "hidden dark:block")}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={WORDMARK_ON_LIGHT}
        alt=""
        width={WORDMARK_INTRINSIC_WIDTH}
        height={WORDMARK_INTRINSIC_HEIGHT}
        decoding="async"
        className={cn(wordmarkImageClass, "block dark:hidden")}
      />
    </Link>
  )
}

export {
  WORDMARK_ON_DARK,
  WORDMARK_ON_LIGHT,
} from "@/lib/brand/wordmark-paths"
