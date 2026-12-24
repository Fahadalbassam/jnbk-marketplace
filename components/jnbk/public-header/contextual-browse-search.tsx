"use client"

import {
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react"
import { useRouter } from "next/navigation"
import { Search } from "lucide-react"

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import { buildBrowseHref } from "@/features/discovery-browse/query"
import type { BrowseSearchSuggestion } from "@/features/discovery-browse/suggestions"
import type {
  ServicesBrowseQuery,
  ShopBrowseQuery,
} from "@/features/discovery-browse/types"
import { cn } from "@/lib/utils"

export type ContextualBrowseSearchProps = {
  mode: "shop" | "services" | "providers"
  pathname: string
  query: ShopBrowseQuery | ServicesBrowseQuery
  copy: BrowseCopy
  suggestions: readonly BrowseSearchSuggestion[]
  onOpenAllFilters?: () => void
  variant?: "inline" | "banner"
}

export function ContextualBrowseSearch({
  mode,
  pathname,
  query,
  copy,
  suggestions,
  onOpenAllFilters,
  variant = "banner",
}: ContextualBrowseSearchProps) {
  const router = useRouter()
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(query.q)
  const isInline = variant === "inline"

  const placeholder =
    mode === "shop"
      ? copy.searchShopPlaceholder
      : mode === "providers"
        ? copy.searchProvidersPlaceholder
        : copy.searchServicesPlaceholder

  const filteredSuggestions = useMemo(() => {
    if (!value.trim()) {
      return suggestions
    }

    const needle = value.trim().toLocaleLowerCase()
    return suggestions
      .filter(
        (item) =>
          item.title.toLocaleLowerCase().includes(needle) ||
          item.category?.toLocaleLowerCase().includes(needle) ||
          item.meta?.toLocaleLowerCase().includes(needle)
      )
      .slice(0, 6)
  }, [suggestions, value])

  function submitSearch(event?: FormEvent) {
    event?.preventDefault()
    setOpen(false)
    const trimmed = value.trim()
    router.push(
      buildBrowseHref(pathname, query, { q: trimmed || undefined }, true)
    )
  }

  const searchField = (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        nativeButton={false}
        render={<div className="w-full min-w-0" />}
      >
        <form role="search" onSubmit={submitSearch} className="w-full min-w-0">
          <InputGroup
            className={cn(
              "rounded-full border border-border bg-background shadow-none dark:bg-background",
              isInline ? "h-8 max-h-8" : "h-11"
            )}
          >
            <InputGroupAddon>
              <Search
                className={cn(
                  "opacity-50",
                  isInline ? "size-3.5" : "size-4"
                )}
                aria-hidden="true"
              />
            </InputGroupAddon>
            <InputGroupInput
              ref={inputRef}
              id={`${mode}-contextual-search`}
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-label={placeholder}
              value={value}
              onChange={(event) => {
                setValue(event.target.value)
                setOpen(true)
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault()
                  setOpen(false)
                  inputRef.current?.blur()
                }
              }}
              placeholder={placeholder}
              className={cn(
                "rounded-full bg-transparent text-foreground",
                isInline ? "text-xs" : "text-sm"
              )}
              maxLength={80}
            />
            {!isInline ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  type="submit"
                  size="icon-sm"
                  aria-label={copy.applySearch}
                >
                  <Search aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
        </form>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={8}
        className="w-[var(--anchor-width)] gap-0 p-0"
      >
        <Command shouldFilter={false}>
          <CommandList id={listId} className="max-h-72">
            {filteredSuggestions.length === 0 ? (
              <CommandEmpty>
                {mode === "shop"
                  ? copy.noShopResults
                  : mode === "providers"
                    ? copy.noProviderResults
                    : copy.noServiceResults}
              </CommandEmpty>
            ) : (
              <CommandGroup heading={copy.search}>
                {filteredSuggestions.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={item.id}
                    onSelect={() => {
                      setOpen(false)
                      router.push(item.href)
                    }}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      {item.initials ? (
                        <span
                          className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border/70 text-xs font-medium text-muted-foreground"
                          aria-hidden="true"
                        >
                          {item.initials}
                        </span>
                      ) : null}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {item.title}
                        </span>
                        {item.category ? (
                          <span className="block truncate text-muted-foreground">
                            {item.category}
                          </span>
                        ) : null}
                      </span>
                      {item.meta ? (
                        <span className="shrink-0 text-muted-foreground">
                          {item.meta}
                        </span>
                      ) : null}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <Separator />
            <CommandGroup>
              <CommandItem
                value="view-all-results"
                onSelect={() => submitSearch()}
              >
                {copy.viewAllResults}
              </CommandItem>
              {onOpenAllFilters ? (
                <CommandItem
                  value="all-filters"
                  onSelect={() => {
                    setOpen(false)
                    onOpenAllFilters()
                  }}
                >
                  {copy.allFilters}
                </CommandItem>
              ) : null}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )

  if (isInline) {
    return (
      <div
        className="w-full min-w-0"
        data-contextual-browse-search=""
        data-search-mode={mode}
        data-search-variant="inline"
      >
        {searchField}
      </div>
    )
  }

  return (
    <div
      className="sticky top-16 z-30 border-b border-border/70 bg-background supports-[backdrop-filter]:bg-background/95 supports-[backdrop-filter]:backdrop-blur-sm"
      data-contextual-browse-search=""
      data-search-mode={mode}
      data-search-variant="banner"
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-3 sm:px-6 lg:px-8">
        {searchField}
      </div>
    </div>
  )
}
