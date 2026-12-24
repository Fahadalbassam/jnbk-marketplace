"use client"

import Link from "next/link"
import { PackageOpen, ShoppingCart } from "lucide-react"
import { useState } from "react"

import { Button, buttonVariants } from "@/components/ui/button"
import { MARKETPLACE_PRESS_FEEDBACK_CLASS } from "@/components/jnbk/marketplace/press-feedback"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useDiscoveryCart } from "@/features/discovery-cart/cart-provider"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

/**
 * Compact legacy SiteHeader cart presentation, reimplemented with the current
 * shadcn/Base UI Popover and the bounded discovery-cart state.
 */
export function DiscoveryCartButton({
  locale,
  dictionary,
  className,
}: {
  locale: Locale
  dictionary: Dictionary
  className?: string
}) {
  const { count, items } = useDiscoveryCart()
  const [open, setOpen] = useState(false)
  const countLabel = dictionary.cartCountLabel.replace("{count}", String(count))

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "relative h-11 w-11 shrink-0 rounded-md text-foreground hover:bg-muted/50 hover:text-foreground",
              MARKETPLACE_PRESS_FEEDBACK_CLASS,
              className
            )}
            aria-label={countLabel}
            data-header-cart-trigger=""
          />
        }
      >
        <ShoppingCart aria-hidden="true" />
        {count > 0 ? (
          <span
            className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-semibold text-background tabular-nums"
            data-cart-count={count}
            aria-hidden="true"
          >
            {count}
          </span>
        ) : null}
      </PopoverTrigger>

      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={8}
        className="marketplace-popover w-[min(20rem,calc(100vw-1.5rem))] gap-4 p-4"
        data-header-cart-popover=""
      >
        {count === 0 ? (
          <>
            <PopoverHeader>
              <PopoverTitle>{dictionary.cartEmptyTitle}</PopoverTitle>
              <PopoverDescription>
                {dictionary.cartEmptyDescription}
              </PopoverDescription>
            </PopoverHeader>
            <Link
              href={`/${locale}/shop`}
              onClick={() => setOpen(false)}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "h-10 w-full text-foreground no-underline"
              )}
            >
              {dictionary.cartBrowseShop}
            </Link>
          </>
        ) : (
          <>
            <PopoverHeader>
              <PopoverTitle>{dictionary.navCart}</PopoverTitle>
              <PopoverDescription>{countLabel}</PopoverDescription>
            </PopoverHeader>
            <ul className="space-y-3">
              {items.slice(0, 3).map((item) => (
                <li key={item.id} className="flex items-center gap-3">
                  <div
                    className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted/30 text-muted-foreground"
                    role="img"
                    aria-label={item.title}
                  >
                    <PackageOpen className="size-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {item.title}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-muted-foreground">
                      {item.priceReference}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <Link
              href={`/${locale}/cart`}
              onClick={() => setOpen(false)}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "h-10 w-full text-foreground no-underline"
              )}
            >
              {dictionary.viewCart}
            </Link>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
