"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronDown, ListFilter, X } from "lucide-react"
import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Slider } from "@/components/ui/slider"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import { buildBrowseHref } from "@/features/discovery-browse/query"
import type {
  BrowseCategory,
  BrowseOption,
  ServicesBrowseQuery,
  ShopBrowseQuery,
} from "@/features/discovery-browse/types"
import { cn } from "@/lib/utils"

type BrowseFilterStripProps =
  | {
      mode: "shop"
      pathname: string
      query: ShopBrowseQuery
      categories: readonly BrowseCategory[]
      copy: BrowseCopy
      conditionOptions: readonly BrowseOption[]
      priceBounds: readonly [number, number]
      onOpenAllFilters: () => void
    }
  | {
      mode: "services"
      pathname: string
      query: ServicesBrowseQuery
      categories: readonly BrowseCategory[]
      copy: BrowseCopy
      skillOptions: readonly BrowseOption[]
      priceBounds: readonly [number, number]
      onOpenAllFilters: () => void
    }

function countActiveFilters(
  props: BrowseFilterStripProps
): number {
  let count = 0
  if (props.mode === "shop" && props.query.condition) {
    count += 1
  }
  if (props.mode === "services") {
    count += props.query.skills.length
  }
  if (props.query.minPrice !== undefined) {
    count += 1
  }
  if (props.query.maxPrice !== undefined) {
    count += 1
  }
  return count
}

export function BrowseFilterStrip(props: BrowseFilterStripProps) {
  const router = useRouter()
  const activeCount = countActiveFilters(props)
  const clearAllHref =
    props.mode === "services"
      ? `${props.pathname}?view=${props.query.view}`
      : props.pathname

  function navigate(
    updates: Readonly<Record<string, string | number | undefined>>
  ) {
    router.push(buildBrowseHref(props.pathname, props.query, updates, true))
  }

  const [priceValue, setPriceValue] = useState<[number, number]>([
    props.query.minPrice ?? props.priceBounds[0],
    props.query.maxPrice ?? props.priceBounds[1],
  ])
  const priceActive =
    props.query.minPrice !== undefined || props.query.maxPrice !== undefined

  function applyPrice() {
    const minPrice = Math.min(priceValue[0], priceValue[1])
    const maxPrice = Math.max(priceValue[0], priceValue[1])
    navigate({
      minPrice:
        minPrice === props.priceBounds[0] ? undefined : minPrice,
      maxPrice:
        maxPrice === props.priceBounds[1] ? undefined : maxPrice,
    })
  }

  return (
    <div
      className="space-y-3"
      data-browse-filter-strip=""
      data-filter-mode={props.mode}
    >
      <div
        className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {props.mode === "shop" ? (
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    "min-h-9 shrink-0 rounded-full px-3.5 text-sm",
                    props.query.condition &&
                      "border-foreground/30 bg-muted/50"
                  )}
                />
              }
            >
              {props.copy.condition}
              <ChevronDown
                data-icon="inline-end"
                className="size-3.5 opacity-60"
                aria-hidden="true"
              />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-56">
              <FieldSet>
                <FieldLegend variant="label">{props.copy.condition}</FieldLegend>
                <FieldGroup className="gap-2">
                  <Button
                    type="button"
                    variant={!props.query.condition ? "secondary" : "ghost"}
                    size="sm"
                    className="w-full justify-start rounded-lg"
                    onClick={() => navigate({ condition: undefined })}
                  >
                    {props.copy.allConditions}
                  </Button>
                  {props.conditionOptions.map((option) => (
                    <Button
                      key={option.id}
                      type="button"
                      variant={
                        props.query.condition === option.id
                          ? "secondary"
                          : "ghost"
                      }
                      size="sm"
                      className="w-full justify-start rounded-lg"
                      onClick={() => navigate({ condition: option.id })}
                    >
                      {option.label}
                    </Button>
                  ))}
                </FieldGroup>
              </FieldSet>
            </PopoverContent>
          </Popover>
        ) : (
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    "min-h-9 shrink-0 rounded-full px-3.5 text-sm",
                    props.query.skills.length > 0 &&
                      "border-foreground/30 bg-muted/50"
                  )}
                />
              }
            >
              {props.copy.skills}
              <ChevronDown
                data-icon="inline-end"
                className="size-3.5 opacity-60"
                aria-hidden="true"
              />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64">
              <FieldSet>
                <FieldLegend variant="label">{props.copy.skills}</FieldLegend>
                <FieldGroup data-slot="checkbox-group" className="gap-3">
                  {props.skillOptions.map((option) => {
                    const checked = props.query.skills.includes(option.id)
                    const checkboxId = `strip-skill-${option.id}`
                    return (
                      <Field key={option.id} orientation="horizontal">
                        <Checkbox
                          id={checkboxId}
                          checked={checked}
                          onCheckedChange={(nextChecked) => {
                            const skills = nextChecked
                              ? [...props.query.skills, option.id]
                              : props.query.skills.filter(
                                  (skill) => skill !== option.id
                                )
                            navigate({
                              skills:
                                [...new Set(skills)].sort().join(",") ||
                                undefined,
                            })
                          }}
                        />
                        <FieldLabel htmlFor={checkboxId}>
                          {option.label}
                        </FieldLabel>
                      </Field>
                    )
                  })}
                </FieldGroup>
              </FieldSet>
            </PopoverContent>
          </Popover>
        )}

        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn(
                  "min-h-9 shrink-0 rounded-full px-3.5 text-sm",
                  priceActive && "border-foreground/30 bg-muted/50"
                )}
              />
            }
          >
            {props.copy.priceRange}
            <ChevronDown
              data-icon="inline-end"
              className="size-3.5 opacity-60"
              aria-hidden="true"
            />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72">
            <FieldSet>
              <FieldLegend variant="label">{props.copy.priceRange}</FieldLegend>
              <Slider
                min={props.priceBounds[0]}
                max={props.priceBounds[1]}
                step={10}
                value={priceValue}
                onValueChange={(value) => {
                  if (Array.isArray(value) && value.length >= 2) {
                    setPriceValue([value[0] ?? 0, value[1] ?? 0])
                  }
                }}
                aria-label={props.copy.priceRange}
              />
              <div className="grid grid-cols-2 gap-2">
                <Field>
                  <FieldLabel>{props.copy.minimumPrice}</FieldLabel>
                  <Input
                    type="number"
                    min={props.priceBounds[0]}
                    max={props.priceBounds[1]}
                    value={priceValue[0]}
                    onChange={(event) => {
                      const nextValue = Number(event.target.value)
                      if (Number.isFinite(nextValue)) {
                        setPriceValue([
                          Math.min(
                            props.priceBounds[1],
                            Math.max(props.priceBounds[0], nextValue)
                          ),
                          priceValue[1],
                        ])
                      }
                    }}
                    className="min-h-9"
                  />
                </Field>
                <Field>
                  <FieldLabel>{props.copy.maximumPrice}</FieldLabel>
                  <Input
                    type="number"
                    min={props.priceBounds[0]}
                    max={props.priceBounds[1]}
                    value={priceValue[1]}
                    onChange={(event) => {
                      const nextValue = Number(event.target.value)
                      if (Number.isFinite(nextValue)) {
                        setPriceValue([
                          priceValue[0],
                          Math.min(
                            props.priceBounds[1],
                            Math.max(props.priceBounds[0], nextValue)
                          ),
                        ])
                      }
                    }}
                    className="min-h-9"
                  />
                </Field>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9 rounded-full"
                onClick={applyPrice}
              >
                {props.copy.applyPrice}
              </Button>
            </FieldSet>
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-9 shrink-0 rounded-full px-3.5"
          onClick={props.onOpenAllFilters}
          data-all-filters-trigger=""
        >
          <ListFilter aria-hidden="true" />
          {props.copy.allFilters}
          {activeCount > 0 ? (
            <Badge variant="secondary" className="ms-1 tabular-nums">
              {activeCount}
            </Badge>
          ) : null}
        </Button>
      </div>

      {activeCount > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            nativeButton={false}
            variant="ghost"
            size="sm"
            render={<Link href={clearAllHref} />}
          >
            {props.copy.clearAll}
            <X data-icon="inline-end" aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  )
}
