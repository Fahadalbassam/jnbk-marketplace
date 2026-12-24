"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import * as React from "react"
import { ArrowLeft, Pin, PinOff } from "lucide-react"

import { DashboardAccountMenu } from "@/components/jnbk/dashboard/dashboard-account-menu"
import { DashboardCommandMenu } from "@/components/jnbk/dashboard/dashboard-command-menu"
import { DashboardLogoCorner } from "@/components/jnbk/dashboard/dashboard-logo-corner"
import { DashboardNavigation } from "@/components/jnbk/dashboard/dashboard-navigation"
import { LocaleControl } from "@/components/jnbk/public-header/locale-control"
import { SkipLink } from "@/components/jnbk/public-header/skip-link"
import { ThemeControl } from "@/components/jnbk/public-header/theme-control"
import {
  Sidebar,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import type { DashboardNavigationGroup } from "@/lib/navigation/dashboard-nav"
import type { ResolvedTheme } from "@/lib/theme/resolve-theme"

export type DashboardShellCopy = Pick<
  Dictionary,
  | "skipToContent"
  | "navDashboard"
  | "dashboardNavLabel"
  | "dashboardBackToPublic"
  | "dashboardPinNavigation"
  | "dashboardUnpinNavigation"
  | "dashboardOpenNavigation"
  | "dashboardCloseNavigation"
  | "dashboardOpenCommandMenu"
  | "dashboardCommandMenuTitle"
  | "dashboardCommandMenuDescription"
  | "dashboardCommandSearch"
  | "dashboardCommandEmpty"
  | "dashboardAccountMenu"
  | "dashboardSignedIn"
  | "dashboardSignOut"
  | "localeSwitchToArabic"
  | "localeSwitchToEnglish"
  | "themeSwitchToDark"
  | "themeSwitchToLight"
>

function getCurrentPageLabel(
  pathname: string,
  navigation: readonly DashboardNavigationGroup[],
  fallback: string
): string {
  let dashboardLabel: string | null = null

  for (const group of navigation) {
    const items =
      group.kind === "flat"
        ? group.items
        : group.sections.flatMap((section) => section.items)

    for (const item of items) {
      if (item.kind !== "link") {
        continue
      }

      if (item.id === "dashboard") {
        dashboardLabel = item.label
      }

      if (
        item.activeMatch === "descendants"
          ? pathname === item.href || pathname.startsWith(`${item.href}/`)
          : item.href === pathname
      ) {
        return item.label
      }
    }
  }

  return dashboardLabel ?? fallback
}

function DashboardNavigationTrigger({
  dictionary,
}: {
  dictionary: Pick<
    DashboardShellCopy,
    "dashboardOpenNavigation" | "dashboardCloseNavigation"
  >
}) {
  const { isMobile, open, openMobile } = useSidebar()
  const expanded = isMobile ? openMobile : open

  return (
    <SidebarTrigger
      className="min-h-11 min-w-11 shrink-0"
      aria-expanded={expanded}
      aria-label={
        expanded
          ? dictionary.dashboardCloseNavigation
          : dictionary.dashboardOpenNavigation
      }
    />
  )
}

function DashboardWorkspaceChrome({
  locale,
  dictionary,
  navigation,
  resolvedTheme,
  children,
}: {
  locale: Locale
  dictionary: DashboardShellCopy
  navigation: readonly DashboardNavigationGroup[]
  resolvedTheme: ResolvedTheme
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const { isMobile, open, state, setOpen, setOpenMobile } = useSidebar()
  const [sidebarPinned, setSidebarPinned] = React.useState(false)
  const isRtl = locale === "ar"
  const pageLabel = getCurrentPageLabel(
    pathname,
    navigation,
    dictionary.navDashboard
  )

  return (
    <>
      <Sidebar
        side={isRtl ? "right" : "left"}
        dir={isRtl ? "rtl" : "ltr"}
        collapsible="icon"
        onMouseLeave={() => {
          if (!isMobile && !sidebarPinned) {
            setOpen(false)
          }
        }}
        data-dashboard-sidebar=""
      >
        <SidebarHeader
          className="h-12 shrink-0 justify-center border-b border-sidebar-border p-1.5"
          onClick={(event) => {
            if (isMobile && (event.target as Element).closest("a")) {
              setOpenMobile(false)
            }
          }}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <DashboardLogoCorner
              locale={locale}
              label={dictionary.navDashboard}
              expanded={isMobile || state === "expanded"}
            />
            {isMobile ? (
              <DashboardNavigationTrigger dictionary={dictionary} />
            ) : null}
          </div>
        </SidebarHeader>
        <DashboardNavigation
          groups={navigation}
          tooltipSide={isRtl ? "left" : "right"}
          label={dictionary.dashboardNavLabel}
        />
        <SidebarFooter className="border-t border-sidebar-border p-1.5">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                type="button"
                aria-pressed={sidebarPinned}
                data-dashboard-pin=""
                onClick={() => {
                  setSidebarPinned((value) => {
                    const nextPinned = !value
                    if (!isMobile && nextPinned && !open) {
                      setOpen(true)
                    }
                    return nextPinned
                  })
                }}
                tooltip={{
                  children: sidebarPinned
                    ? dictionary.dashboardUnpinNavigation
                    : dictionary.dashboardPinNavigation,
                  side: isRtl ? "left" : "right",
                }}
                className="min-h-11 gap-3 px-3 text-sm group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:p-3! group-data-[collapsible=icon]:[&>span]:hidden"
              >
                {sidebarPinned ? (
                  <PinOff aria-hidden="true" className="size-5!" />
                ) : (
                  <Pin aria-hidden="true" className="size-5!" />
                )}
                <span>
                  {sidebarPinned
                    ? dictionary.dashboardUnpinNavigation
                    : dictionary.dashboardPinNavigation}
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                render={
                  <Link
                    href={`/${locale}`}
                    onClick={() => {
                      if (isMobile) {
                        setOpenMobile(false)
                      }
                    }}
                  />
                }
                tooltip={{
                  children: dictionary.dashboardBackToPublic,
                  side: isRtl ? "left" : "right",
                }}
                className="min-h-11 gap-3 px-3 text-sm group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:p-3! group-data-[collapsible=icon]:[&>span]:hidden"
              >
                <ArrowLeft
                  aria-hidden="true"
                  className="size-5! rtl:rotate-180"
                />
                <span>{dictionary.dashboardBackToPublic}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset
        id="main-content"
        data-dashboard-main=""
        className="marketplace-page-canvas min-h-0 min-w-0 overflow-hidden"
      >
        <header
          data-dashboard-header=""
          className="flex h-12 shrink-0 items-center gap-1 border-b border-border bg-[var(--marketplace-card)] px-2 sm:gap-2 sm:px-3"
        >
          <DashboardNavigationTrigger dictionary={dictionary} />
          <div
            data-dashboard-page-context=""
            className="flex min-w-0 items-center gap-2 text-foreground"
          >
            <span className="hidden shrink-0 text-xs font-semibold tracking-wide text-[var(--marketplace-muted-foreground)] sm:inline">
              JNBK
            </span>
            <span
              aria-hidden="true"
              className="hidden text-[var(--marketplace-border-strong)] sm:inline"
            >
              /
            </span>
            <span className="truncate text-sm font-medium">{pageLabel}</span>
          </div>
          <div className="ms-auto flex shrink-0 items-center">
            <DashboardCommandMenu
              dictionary={dictionary}
              navigation={navigation}
              direction={isRtl ? "rtl" : "ltr"}
            />
            <LocaleControl locale={locale} dictionary={dictionary} />
            <ThemeControl
              dictionary={dictionary}
              resolvedTheme={resolvedTheme}
            />
            <DashboardAccountMenu
              dictionary={dictionary}
              navigation={navigation}
            />
          </div>
        </header>
        <div
          data-dashboard-scroll-region=""
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {children}
        </div>
      </SidebarInset>
    </>
  )
}

export function DashboardWorkspaceShell({
  locale,
  dictionary,
  navigation,
  resolvedTheme,
  children,
}: {
  locale: Locale
  dictionary: DashboardShellCopy
  navigation: readonly DashboardNavigationGroup[]
  resolvedTheme: ResolvedTheme
  children: React.ReactNode
}) {
  const isRtl = locale === "ar"

  return (
    <SidebarProvider
      defaultOpen={false}
      dir={isRtl ? "rtl" : "ltr"}
      data-jnbk-workspace=""
      className="h-dvh min-h-0 overflow-hidden"
      style={
        {
          "--sidebar-width": "16rem",
          "--sidebar-width-icon": "3.5rem",
        } as React.CSSProperties
      }
    >
      <SkipLink dictionary={dictionary} />
      <DashboardWorkspaceChrome
        locale={locale}
        dictionary={dictionary}
        navigation={navigation}
        resolvedTheme={resolvedTheme}
      >
        {children}
      </DashboardWorkspaceChrome>
    </SidebarProvider>
  )
}
