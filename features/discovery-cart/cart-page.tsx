"use client"

import Link from "next/link"
import { Info, PackageOpen, ShoppingBasket, Trash2 } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { MARKETPLACE_PRESS_FEEDBACK_CLASS } from "@/components/jnbk/marketplace/press-feedback"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useDiscoveryCart } from "@/features/discovery-cart/cart-provider"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

export function DiscoveryCartPage({
  locale,
  dictionary,
}: {
  locale: Locale
  dictionary: Dictionary
}) {
  const { items, removeItem, clear } = useDiscoveryCart()

  return (
    <main
      id="main-content"
      className="marketplace-page-canvas w-full flex-1 px-4 pt-8 pb-16 sm:px-6 lg:px-8"
    >
      <header className="mx-auto mb-8 w-full max-w-6xl space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          {dictionary.cartTitle}
        </h1>
        <p className="text-sm leading-6 text-muted-foreground">
          {dictionary.cartDescription}
        </p>
      </header>

      <Alert className="marketplace-card-subtle mx-auto mb-6 w-full max-w-6xl px-4 py-4">
        <Info aria-hidden="true" />
        <AlertTitle>{dictionary.cartSessionNotice}</AlertTitle>
        <AlertDescription>{dictionary.cartDisclaimer}</AlertDescription>
      </Alert>

      {items.length === 0 ? (
        <Empty className="marketplace-card-subtle mx-auto min-h-72 w-full max-w-6xl rounded-[28px] border-dashed px-6 py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ShoppingBasket aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{dictionary.cartEmptyTitle}</EmptyTitle>
            <EmptyDescription>
              {dictionary.cartEmptyDescription}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link
              href={`/${locale}/shop`}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "marketplace-secondary-action min-h-11 rounded-full no-underline"
              )}
            >
              {dictionary.cartBrowseShop}
            </Link>
          </EmptyContent>
        </Empty>
      ) : (
        <section
          aria-label={dictionary.cartTitle}
          className="mx-auto w-full max-w-6xl space-y-4"
        >
          <div className="marketplace-card-subtle overflow-hidden rounded-[28px]">
            {items.map((item, index) => (
              <article
                key={item.id}
                className={cn(
                  "grid gap-5 p-5 sm:grid-cols-[96px_minmax(0,1fr)] md:grid-cols-[132px_minmax(0,1fr)_auto]",
                  index > 0 && "border-t border-border/50"
                )}
                data-discovery-cart-item={item.id}
              >
                <div
                  className="marketplace-inset flex size-24 items-center justify-center overflow-hidden rounded-[22px] md:size-[132px]"
                  role="img"
                  aria-label={item.title}
                >
                  <PackageOpen className="size-8" aria-hidden="true" />
                </div>

                <div className="min-w-0 space-y-2">
                  <h2 className="line-clamp-2 text-lg leading-7 font-semibold text-foreground">
                    {item.title}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {item.location}
                  </p>
                </div>

                <div className="flex items-end justify-between gap-4 border-t border-border/40 pt-4 sm:col-start-2 md:col-start-auto md:flex-col md:items-end md:justify-between md:border-t-0 md:pt-0">
                  <p className="text-base font-semibold text-foreground">
                    <span className="sr-only">
                      {dictionary.priceReferenceLabel}:{" "}
                    </span>
                    {item.priceReference}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="lg"
                    className={cn(
                      "min-h-11 rounded-full text-[var(--marketplace-muted-foreground)] hover:text-[var(--marketplace-card-foreground)]",
                      MARKETPLACE_PRESS_FEEDBACK_CLASS
                    )}
                    onClick={() => removeItem(item.id)}
                  >
                    <Trash2 data-icon="inline-start" aria-hidden="true" />
                    {dictionary.cartRemove}
                  </Button>
                </div>
              </article>
            ))}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
            <Link
              href={`/${locale}/shop`}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "marketplace-secondary-action min-h-11 rounded-full no-underline"
              )}
            >
              {dictionary.cartBrowseShop}
            </Link>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="marketplace-secondary-action min-h-11 rounded-full"
              onClick={clear}
            >
              {dictionary.cartClear}
            </Button>
          </div>
        </section>
      )}
    </main>
  )
}
