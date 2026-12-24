"use client"

import { useRef, useState, type ReactNode } from "react"
import { Rows3, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import { getDirection, type Locale } from "@/lib/i18n/locales"

function LocalizedSheetClose({ label }: { label: string }) {
  return (
    <SheetClose
      render={
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-4 end-4 min-h-11 min-w-11"
          aria-label={label}
        />
      }
    >
      <X aria-hidden="true" />
    </SheetClose>
  )
}

export function MobileCategorySheet({
  locale,
  copy,
  closeLabel,
  categoryContent,
}: {
  locale: Locale
  copy: BrowseCopy
  closeLabel: string
  categoryContent: ReactNode
}) {
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const categoryTriggerRef = useRef<HTMLButtonElement>(null)
  const side = getDirection(locale) === "rtl" ? "left" : "right"

  return (
    <div className="lg:hidden" data-browse-mobile-controls="">
      <Sheet
        open={categoriesOpen}
        onOpenChange={(open) => {
          setCategoriesOpen(open)
          if (!open) {
            categoryTriggerRef.current?.focus()
          }
        }}
      >
        <SheetTrigger
          render={
            <Button
              ref={categoryTriggerRef}
              variant="outline"
              size="lg"
              className="min-h-11 rounded-full px-4"
            />
          }
        >
          <Rows3 aria-hidden="true" />
          {copy.categories}
        </SheetTrigger>
        <SheetContent
          side={side}
          showCloseButton={false}
          className="w-[min(100vw-1rem,22rem)] overflow-y-auto"
        >
          <SheetHeader>
            <SheetTitle>{copy.categories}</SheetTitle>
            <SheetDescription>{copy.browseCategories}</SheetDescription>
          </SheetHeader>
          <LocalizedSheetClose label={closeLabel} />
          <div className="px-6 pb-8">{categoryContent}</div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

export function BrowseFiltersSheet({
  locale,
  copy,
  closeLabel,
  open,
  onOpenChange,
  children,
}: {
  locale: Locale
  copy: BrowseCopy
  closeLabel: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  const side = getDirection(locale) === "rtl" ? "left" : "right"

  return (
    <Sheet open={open} onOpenChange={onOpenChange} data-browse-filters-sheet="">
      <SheetContent
        side={side}
        showCloseButton={false}
        className="w-[min(100vw-1rem,24rem)] overflow-y-auto"
      >
        <SheetHeader>
          <SheetTitle>{copy.filters}</SheetTitle>
          <SheetDescription>{copy.activeFilters}</SheetDescription>
        </SheetHeader>
        <LocalizedSheetClose label={closeLabel} />
        <div className="px-6 pb-8">{children}</div>
      </SheetContent>
    </Sheet>
  )
}
