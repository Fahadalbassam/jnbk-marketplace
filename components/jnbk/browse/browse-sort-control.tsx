"use client"

import { useRouter } from "next/navigation"

import { Field, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import {
  buildBrowseHref,
  resolveEffectiveSort,
} from "@/features/discovery-browse/query"
import type {
  BrowseSort,
  ServicesBrowseQuery,
  ShopBrowseQuery,
} from "@/features/discovery-browse/types"

export function BrowseSortControl({
  pathname,
  query,
  copy,
}: {
  pathname: string
  query: ShopBrowseQuery | ServicesBrowseQuery
  copy: BrowseCopy
}) {
  const router = useRouter()
  const effectiveSort = resolveEffectiveSort(query)
  const items: { value: BrowseSort; label: string }[] = [
    { value: "best-match", label: copy.bestMatch },
    { value: "newest", label: copy.newest },
    { value: "price-asc", label: copy.priceLowToHigh },
    { value: "price-desc", label: copy.priceHighToLow },
  ]

  return (
    <Field orientation="horizontal" className="w-auto items-center gap-2">
      <FieldLabel className="shrink-0">{copy.sortBy}</FieldLabel>
      <Select
        items={items}
        value={effectiveSort}
        onValueChange={(value) => {
          if (!value) {
            return
          }

          router.push(
            buildBrowseHref(
              pathname,
              query,
              { sort: value },
              true
            )
          )
        }}
      >
        <SelectTrigger className="min-h-11 w-[min(12rem,48vw)] rounded-full px-4">
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}
