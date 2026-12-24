"use client"

/* eslint-disable @next/next/no-html-link-for-pages -- Auth0 logout is a GET side effect and must use a non-prefetched full-document navigation. */

import Link from "next/link"
import { LayoutDashboard, LogOut, Settings, UserRound } from "lucide-react"

import { SignInAction } from "@/components/jnbk/public-header/sign-in-action"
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
import { getBrowseCopy } from "@/features/discovery-browse/copy"
import type { ViewerPresentation } from "@/features/viewer/types"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

export function ViewerAction({
  viewer,
  locale,
  dictionary,
  signInHref,
}: {
  viewer: ViewerPresentation
  locale: Locale
  dictionary: Dictionary
  signInHref: string
}) {
  if (viewer.status === "guest") {
    return <SignInAction signInHref={signInHref} dictionary={dictionary} />
  }

  if (viewer.status === "unavailable") {
    // Authentication is disabled for this environment. Do not surface internal
    // availability wording in the public navbar.
    return null
  }

  const copy = getBrowseCopy(locale)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="min-h-11 min-w-11 rounded-full"
            aria-label={copy.accountMenu}
          />
        }
      >
        <Avatar size="sm">
          <AvatarFallback>
            <UserRound aria-hidden="true" />
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{copy.signedIn}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href={`/${locale}/dashboard`} />}>
            <LayoutDashboard aria-hidden="true" />
            {dictionary.navDashboard}
          </DropdownMenuItem>
          <DropdownMenuItem
            render={<Link href={`/${locale}/dashboard/settings`} />}
          >
            <Settings aria-hidden="true" />
            {dictionary.navSettings}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            render={<a href="/auth/logout" data-auth-logout="" />}
          >
            <LogOut aria-hidden="true" />
            {copy.signOut}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
