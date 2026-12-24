import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import {
  HERO_PATTERN_COLUMN_COUNT,
  HERO_PATTERN_ROW_COUNT,
} from "@/lib/brand/pattern-mark-paths"
import { JnbkHeroPattern } from "@/components/jnbk/pattern/jnbk-hero-pattern"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export function PatternHero({
  dictionary,
  locale,
}: {
  dictionary: Dictionary
  locale: Locale
}) {
  return (
    <section
      aria-labelledby="home-hero-headline"
      data-hero-canvas="theme"
      className={cn(
        "relative isolate flex min-h-[520px] items-center overflow-hidden bg-transparent text-foreground",
        "sm:min-h-[600px] lg:min-h-[720px] xl:min-h-[760px]",
        "pt-[max(1.5rem,env(safe-area-inset-top))] pb-10"
      )}
    >
      <JnbkHeroPattern
        rows={HERO_PATTERN_ROW_COUNT}
        columns={HERO_PATTERN_COLUMN_COUNT}
      />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background/10 via-background/45 to-background/90"
      />

      <div className="relative z-10 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
        <Card
          className={cn(
            "max-w-2xl border border-border bg-card py-0 shadow-[var(--elevation-raised)] ring-0",
            "[@media(prefers-reduced-transparency:reduce)]:bg-card",
            locale === "ar" ? "text-end" : "text-start"
          )}
        >
          <CardContent className={cn("p-6 sm:p-8", "text-card-foreground")}>
            <p className="text-sm font-medium tracking-wide text-muted-foreground">
              {dictionary.homeHeroEyebrow}
            </p>
            <h1
              id="home-hero-headline"
              className="mt-3 text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl lg:text-5xl"
            >
              {dictionary.homeHeroHeadline}
            </h1>
            <p className="mt-4 text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
              {dictionary.homeHeroDescription}
            </p>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
