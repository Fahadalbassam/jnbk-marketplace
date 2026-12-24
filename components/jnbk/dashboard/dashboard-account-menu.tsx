"use client"

/* eslint-disable @next/next/no-html-link-for-pages -- Auth0 logout must remain a full-document navigation. */

import Link from "next/link"
import {
  CircleUserRound,
  LayoutDashboard,
  LogOut,
  Settings,
  UserRound,
  type LucideIcon,
} from "lucide-react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { DashboardNavigationGroup } from "@/lib/navigation/dashboard-nav"

type AccountMenuLinkId = "dashboard" | "profile" | "settings"

const ACCOUNT_MENU_ICONS: Readonly<Record<AccountMenuLinkId, LucideIcon>> = {
  dashboard: LayoutDashboard,
  profile: CircleUserRound,
  settings: Settings,
}

function findNavigationLink(
  navigation: readonly DashboardNavigationGroup[],
  id: AccountMenuLinkId
): { href: string; label: string } | null {
  for (const group of navigation) {
    if (group.kind === "flat") {
      const item = group.items.find((candidate) => candidate.id === id)

      if (item?.kind === "link") {
        return { href: item.href, label: item.label }
      }
      continue
    }

    if (group.id === "settings" && id === "settings") {
      const overview = group.sections
        .flatMap((section) => section.items)
        .find(
          (candidate): candidate is Extract<typeof candidate, { kind: "link" }> =>
            candidate.kind === "link" && candidate.id === "settings"
        )

      if (overview) {
        return { href: overview.href, label: group.label }
      }
    }
  }

  return null
}

export function DashboardAccountMenu({
  dictionary,
  navigation,
}: {
  dictionary: Pick<
    Dictionary,
    "dashboardAccountMenu" | "dashboardSignedIn" | "dashboardSignOut"
  >
  navigation: readonly DashboardNavigationGroup[]
}) {
  const accountLinks = (["dashboard", "profile", "settings"] as const).flatMap(
    (id) => {
      const item = findNavigationLink(navigation, id)
      return item ? [{ ...item, id, Icon: ACCOUNT_MENU_ICONS[id] }] : []
    }
  )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="min-h-11 min-w-11 rounded-full"
            aria-label={dictionary.dashboardAccountMenu}
          />
        }
      >
        <Avatar size="sm">
          <AvatarFallback>
            <UserRound aria-hidden="true" />
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{dictionary.dashboardSignedIn}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {accountLinks.map(({ id, href, label, Icon }) => (
            <DropdownMenuItem key={id} render={<Link href={href} />}>
              <Icon aria-hidden="true" />
              {label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            render={<a href="/auth/logout" data-auth-logout="" />}
          >
            <LogOut aria-hidden="true" />
            {dictionary.dashboardSignOut}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
