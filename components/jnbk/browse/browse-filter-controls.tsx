"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { X } from "lucide-react"
import { useState } from "react"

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
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import { buildBrowseHref } from "@/features/discovery-browse/query"
import type {
  BrowseCategory,
  BrowseOption,
  ServicesBrowseQuery,
  ShopBrowseQuery,
} from "@/features/discovery-browse/types"

type BrowseFilterControlsProps =
  | {
      mode: "shop"
      instance: "sheet"
      pathname: string
      query: ShopBrowseQuery
      categories: readonly BrowseCategory[]
      copy: BrowseCopy
      conditionOptions: readonly BrowseOption[]
      priceBounds: readonly [number, number]
    }
  | {
      mode: "services"
      instance: "sheet"
      pathname: string
      query: ServicesBrowseQuery
      categories: readonly BrowseCategory[]
      copy: BrowseCopy
      skillOptions: readonly BrowseOption[]
      priceBounds: readonly [number, number]
    }

function optionLabel(
  options: readonly BrowseOption[],
  id: string | undefined
): string | undefined {
  return options.find((option) => option.id === id)?.label
}

function taxonomyLabel(
  categories: readonly BrowseCategory[],
  categoryId: string | undefined,
  subcategoryId: string | undefined
): { category?: string; subcategory?: string } {
  const category = categories.find((item) => item.id === categoryId)
  return {
    category: category?.label,
    subcategory: category?.subcategories.find(
      (item) => item.id === subcategoryId
    )?.label,
  }
}

function StatefulBrowseFilterControls(props: BrowseFilterControlsProps) {
  const router = useRouter()
  const [priceValue, setPriceValue] = useState<[number, number]>([
    props.query.minPrice ?? props.priceBounds[0],
    props.query.maxPrice ?? props.priceBounds[1],
  ])
  const idPrefix = `${props.mode}-sheet`

  const taxonomy = taxonomyLabel(
    props.categories,
    props.query.category,
    props.query.subcategory
  )

  function navigate(
    updates: Readonly<Record<string, string | number | undefined>>
  ) {
    router.push(buildBrowseHref(props.pathname, props.query, updates, true))
  }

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

  const activeFilters: {
    key: string
    label: string
    href: string
  }[] = []

  if (taxonomy.category) {
    activeFilters.push({
      key: "category",
      label: taxonomy.category,
      href: buildBrowseHref(
        props.pathname,
        props.query,
        { category: undefined, subcategory: undefined },
        true
      ),
    })
  }
  if (taxonomy.subcategory) {
    activeFilters.push({
      key: "subcategory",
      label: taxonomy.subcategory,
      href: buildBrowseHref(
        props.pathname,
        props.query,
        { subcategory: undefined },
        true
      ),
    })
  }
  if (props.mode === "shop" && props.query.condition) {
    activeFilters.push({
      key: "condition",
      label:
        optionLabel(props.conditionOptions, props.query.condition) ??
        props.query.condition,
      href: buildBrowseHref(
        props.pathname,
        props.query,
        { condition: undefined },
        true
      ),
    })
  }
  if (props.mode === "services") {
    for (const skill of props.query.skills) {
      activeFilters.push({
        key: `skill-${skill}`,
        label: optionLabel(props.skillOptions, skill) ?? skill,
        href: buildBrowseHref(
          props.pathname,
          props.query,
          {
            skills:
              props.query.skills.filter((item) => item !== skill).join(",") ||
              undefined,
          },
          true
        ),
      })
    }
  }
  if (props.query.minPrice !== undefined) {
    activeFilters.push({
      key: "minPrice",
      label: `${props.copy.minimumPrice}: ${props.query.minPrice}`,
      href: buildBrowseHref(
        props.pathname,
        props.query,
        { minPrice: undefined },
        true
      ),
    })
  }
  if (props.query.maxPrice !== undefined) {
    activeFilters.push({
      key: "maxPrice",
      label: `${props.copy.maximumPrice}: ${props.query.maxPrice}`,
      href: buildBrowseHref(
        props.pathname,
        props.query,
        { maxPrice: undefined },
        true
      ),
    })
  }

  const clearAllHref =
    props.mode === "services"
      ? `${props.pathname}?view=${props.query.view}`
      : props.pathname

  return (
    <div
      className="space-y-5"
      data-browse-filters={props.instance}
      data-filter-mode={props.mode}
    >
      {props.mode === "shop" ? (
        <Field>
          <FieldLabel>{props.copy.condition}</FieldLabel>
          <Select
            items={[
              { label: props.copy.allConditions, value: "all" },
              ...props.conditionOptions.map((option) => ({
                label: option.label,
                value: option.id,
              })),
            ]}
            value={props.query.condition ?? "all"}
            onValueChange={(value) =>
              navigate({
                condition:
                  value === "all" ? undefined : (value ?? undefined),
              })
            }
          >
            <SelectTrigger className="min-h-11 w-full rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                <SelectItem value="all">{props.copy.allConditions}</SelectItem>
                {props.conditionOptions.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      ) : (
        <FieldSet>
          <FieldLegend variant="label">{props.copy.skills}</FieldLegend>
          <FieldGroup data-slot="checkbox-group" className="gap-3">
            {props.skillOptions.map((option) => {
              const checked = props.query.skills.includes(option.id)
              const checkboxId = `${idPrefix}-skill-${option.id}`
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
                          [...new Set(skills)].sort().join(",") || undefined,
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
      )}

      <Separator />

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
            <FieldLabel htmlFor={`${idPrefix}-min-price`}>
              {props.copy.minimumPrice}
            </FieldLabel>
            <Input
              id={`${idPrefix}-min-price`}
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
              className="min-h-11"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-max-price`}>
              {props.copy.maximumPrice}
            </FieldLabel>
            <Input
              id={`${idPrefix}-max-price`}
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
              className="min-h-11"
            />
          </Field>
        </div>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="min-h-11 rounded-full"
          onClick={applyPrice}
        >
          {props.copy.applyPrice}
        </Button>
      </FieldSet>

      {activeFilters.length > 0 ? (
        <>
          <Separator />
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold">{props.copy.activeFilters}</p>
              <Button
                nativeButton={false}
                variant="ghost"
                size="sm"
                render={<Link href={clearAllHref} />}
              >
                {props.copy.clearAll}
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeFilters.map((filter) => (
                <Button
                  key={filter.key}
                  nativeButton={false}
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  render={<Link href={filter.href} />}
                >
                  {filter.label}
                  <X data-icon="inline-end" aria-hidden="true" />
                  <span className="sr-only">{props.copy.clear}</span>
                </Button>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

export function BrowseFilterControls(props: BrowseFilterControlsProps) {
  const stateKey = [
    props.mode,
    props.instance,
    props.query.minPrice ?? "",
    props.query.maxPrice ?? "",
    props.query.category ?? "",
    props.query.subcategory ?? "",
    props.mode === "shop"
      ? (props.query.condition ?? "")
      : props.query.skills.join(","),
  ].join(":")

  return <StatefulBrowseFilterControls key={stateKey} {...props} />
}
