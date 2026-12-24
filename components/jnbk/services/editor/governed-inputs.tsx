"use client"

import { useId, useMemo } from "react"

import { Checkbox } from "@/components/ui/checkbox"
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import type { ServiceAuthoringOption } from "@/lib/services/gigs/authoring-catalog-types"
import { cn } from "@/lib/utils"

/**
 * Inputs for governed option sets published by the Service Gig release.
 *
 * A short option set renders as a Select, which needs no typing and is already
 * proven elsewhere in the dashboard. Beyond the threshold the set stops being
 * scannable, so it renders as a searchable Combobox instead. The threshold
 * matches the one the legacy workspace settled on after real use.
 */
export const SEARCHABLE_OPTION_THRESHOLD = 12

/** An option that also carries a group heading, used by the category picker. */
export type GroupedOption = ServiceAuthoringOption &
  Readonly<{ group?: string }>

function normalize(value: string): string {
  return value.toLocaleLowerCase().normalize("NFKD")
}

function optionMatches(option: GroupedOption, query: string): boolean {
  const needle = normalize(query.trim())
  if (needle === "") return true
  return (
    normalize(option.label).includes(needle) ||
    normalize(option.group ?? "").includes(needle)
  )
}

/** Searchable single-select over a large governed option set. */
export function GovernedCombobox({
  id,
  options,
  value,
  onChange,
  placeholder,
  emptyLabel,
  disabled,
  invalid,
}: {
  id: string
  options: readonly GroupedOption[]
  value: string | null
  onChange: (value: string | null) => void
  placeholder: string
  emptyLabel: string
  disabled?: boolean
  invalid?: boolean
}) {
  const selected = useMemo(
    () => options.find((option) => option.value === value) ?? null,
    [options, value]
  )

  return (
    <Combobox
      items={options}
      value={selected}
      onValueChange={(next) => onChange(next ? next.value : null)}
      isItemEqualToValue={(left, right) => left.value === right.value}
      itemToStringLabel={(option: GroupedOption) => option.label}
      filter={(option: GroupedOption, query) => optionMatches(option, query)}
      disabled={disabled}
    >
      <ComboboxInput
        id={id}
        placeholder={placeholder}
        disabled={disabled}
        showClear={selected !== null}
        aria-invalid={invalid ? true : undefined}
      />
      <ComboboxContent>
        <ComboboxEmpty>{emptyLabel}</ComboboxEmpty>
        <ComboboxList>
          <ComboboxCollection>
            {(option: GroupedOption) => (
              <ComboboxItem key={option.value} value={option}>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{option.label}</span>
                  {option.group ? (
                    <span className="truncate text-[0.6875rem] text-muted-foreground">
                      {option.group}
                    </span>
                  ) : null}
                </span>
              </ComboboxItem>
            )}
          </ComboboxCollection>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** Single-select over a governed option set, sized to the option count. */
export function GovernedSingleSelect({
  id,
  options,
  value,
  onChange,
  placeholder,
  emptyLabel,
  disabled,
  invalid,
}: {
  id: string
  options: readonly GroupedOption[]
  value: string | null
  onChange: (value: string | null) => void
  placeholder: string
  emptyLabel: string
  disabled?: boolean
  invalid?: boolean
}) {
  if (options.length > SEARCHABLE_OPTION_THRESHOLD) {
    return (
      <GovernedCombobox
        id={id}
        options={options}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        emptyLabel={emptyLabel}
        disabled={disabled}
        invalid={invalid}
      />
    )
  }

  return (
    <Select
      value={value ?? ""}
      onValueChange={(next) => onChange(next === "" ? null : next)}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        className="w-full"
        aria-invalid={invalid ? true : undefined}
      >
        {/* Base UI renders the raw option key unless the label is supplied. */}
        <SelectValue placeholder={placeholder}>
          {(selectedValue) =>
            options.find((option) => option.value === selectedValue)?.label ??
            placeholder
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Multi-select as an explicit checkbox set, scrollable when long. */
export function GovernedMultiSelect({
  id,
  options,
  values,
  onChange,
  disabled,
  maxSelections,
}: {
  id: string
  options: readonly ServiceAuthoringOption[]
  values: readonly string[]
  onChange: (values: readonly string[]) => void
  disabled?: boolean
  maxSelections?: number
}) {
  const selected = new Set(values)
  const atLimit =
    maxSelections !== undefined && selected.size >= maxSelections

  const list = (
    <div className="grid gap-2 sm:grid-cols-2" role="group" aria-labelledby={id}>
      {options.map((option) => {
        const isSelected = selected.has(option.value)
        const optionId = `${id}-${option.value}`
        return (
          <div key={option.value} className="flex items-center gap-2">
            <Checkbox
              id={optionId}
              checked={isSelected}
              disabled={disabled || (!isSelected && atLimit)}
              onCheckedChange={(checked) => {
                const next = new Set(selected)
                if (checked) next.add(option.value)
                else next.delete(option.value)
                onChange([...next])
              }}
            />
            <Label
              htmlFor={optionId}
              className="text-xs font-normal text-foreground"
            >
              {option.label}
            </Label>
          </div>
        )
      })}
    </div>
  )

  if (options.length > SEARCHABLE_OPTION_THRESHOLD) {
    return (
      <ScrollArea className="max-h-56 rounded-md border border-border p-3">
        {list}
      </ScrollArea>
    )
  }
  return list
}

/** Yes/no governed value. */
export function GovernedBoolean({
  id,
  checked,
  onChange,
  label,
  disabled,
}: {
  id: string
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <div className="flex items-center gap-3">
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
      />
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
    </div>
  )
}

/**
 * Whole-number governed value. The draft schema stores integers as strings, so
 * the raw text is kept as typed and only validated on save.
 */
export function GovernedInteger({
  id,
  value,
  onChange,
  disabled,
  invalid,
  min,
  max,
  placeholder,
  className,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  invalid?: boolean
  min?: number
  max?: number
  placeholder?: string
  className?: string
}) {
  return (
    <Input
      id={id}
      type="text"
      inputMode="numeric"
      dir="ltr"
      autoComplete="off"
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      aria-invalid={invalid ? true : undefined}
      {...(min === undefined ? {} : { "aria-valuemin": min })}
      {...(max === undefined ? {} : { "aria-valuemax": max })}
      onChange={(event) => onChange(event.target.value)}
      className={cn("max-w-40", className)}
    />
  )
}

/** Stable id helper for generated governed fields. */
export function useGovernedFieldId(prefix: string): (key: string) => string {
  const base = useId()
  return (key: string) => `${prefix}-${key}-${base}`.replace(/[^\w-]/g, "-")
}
