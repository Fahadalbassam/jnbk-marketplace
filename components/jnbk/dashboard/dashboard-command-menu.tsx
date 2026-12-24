"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Search } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type {
  DashboardNavigationGroup,
  DashboardNavigationLinkItem,
} from "@/lib/navigation/dashboard-nav"

export type DashboardCommandCopy = Pick<
  Dictionary,
  | "dashboardOpenCommandMenu"
  | "dashboardCommandMenuTitle"
  | "dashboardCommandMenuDescription"
  | "dashboardCommandSearch"
  | "dashboardCommandEmpty"
>

type DashboardCommandGroup = Readonly<{
  id: DashboardNavigationGroup["id"]
  label: string | null
  items: readonly DashboardNavigationLinkItem[]
}>

/**
 * Project the command menu from the same server-authorized navigation model as
 * the rail. Status rows and omitted capabilities never become searchable.
 */
export function getDashboardCommandGroups(
  navigation: readonly DashboardNavigationGroup[]
): readonly DashboardCommandGroup[] {
  return navigation.flatMap((group) => {
    const items =
      group.kind === "flat"
        ? group.items
        : group.sections.flatMap((section) => section.items)
    const links = items.filter(
      (item): item is DashboardNavigationLinkItem => item.kind === "link"
    )

    return links.length > 0
      ? [
          Object.freeze({
            id: group.id,
            label: group.label,
            items: Object.freeze(links),
          }),
        ]
      : []
  })
}

export function DashboardCommandMenu({
  dictionary,
  navigation,
  direction,
}: {
  dictionary: DashboardCommandCopy
  navigation: readonly DashboardNavigationGroup[]
  direction: "ltr" | "rtl"
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const groups = React.useMemo(
    () => getDashboardCommandGroups(navigation),
    [navigation]
  )

  React.useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setOpen((current) => !current)
      }
    }

    document.addEventListener("keydown", handleKeyDown)
    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [])

  function navigate(href: string) {
    setOpen(false)
    router.push(href)
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-11 gap-2 px-2"
        aria-label={dictionary.dashboardOpenCommandMenu}
        aria-keyshortcuts="Meta+K Control+K"
        data-dashboard-command-trigger=""
        onClick={() => setOpen(true)}
      >
        <Search aria-hidden="true" />
        <span className="hidden lg:inline">
          {dictionary.dashboardCommandSearch}
        </span>
        <kbd
          aria-hidden="true"
          className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground xl:inline"
        >
          Ctrl K
        </kbd>
      </Button>

      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title={dictionary.dashboardCommandMenuTitle}
        description={dictionary.dashboardCommandMenuDescription}
        className="sm:max-w-lg"
      >
        <Command dir={direction}>
          <CommandInput placeholder={dictionary.dashboardCommandSearch} />
          <CommandList>
            <CommandEmpty>{dictionary.dashboardCommandEmpty}</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.id} heading={group.label ?? undefined}>
                {group.items.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`${group.label ?? ""} ${item.label}`.trim()}
                    onSelect={() => navigate(item.href)}
                  >
                    {item.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}
