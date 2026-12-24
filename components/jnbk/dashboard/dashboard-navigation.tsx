"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import * as React from "react"
import {
  Bell,
  BriefcaseBusiness,
  ChevronRight,
  CircleUserRound,
  LayoutDashboard,
  Mail,
  MapPin,
  Settings,
  ShieldCheck,
  ShoppingBag,
  type LucideIcon,
} from "lucide-react"

import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  type DashboardNavigationCollapsibleGroup,
  type DashboardNavigationGroup,
  type DashboardNavigationItem,
  type DashboardNavigationLinkItem,
} from "@/lib/navigation/dashboard-nav"
import { isDashboardNavigationItemActive } from "@/lib/navigation/dashboard-nav-matching"

const ICONS: Readonly<Record<string, LucideIcon>> = {
  dashboard: LayoutDashboard,
  profile: CircleUserRound,
  settings: Settings,
  security: ShieldCheck,
  addresses: MapPin,
  notifications: Bell,
  messages: Mail,
  shop: ShoppingBag,
  services: BriefcaseBusiness,
}

function NavigationStatus({
  item,
  tooltipSide,
  nested = false,
}: {
  item: Extract<DashboardNavigationItem, { kind: "status" }>
  tooltipSide: "left" | "right"
  nested?: boolean
}) {
  const Icon = ICONS[item.icon] ?? LayoutDashboard
  const accessibleLabel = `${item.label}: ${item.availabilityLabel}`

  if (nested) {
    return (
      <SidebarMenuSubItem>
        <div
          role="note"
          tabIndex={0}
          aria-label={accessibleLabel}
          data-dashboard-navigation-status=""
          className="flex min-h-7 min-w-0 items-center gap-2 rounded-md px-2 text-xs text-sidebar-foreground/70 focus-visible:ring-2"
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          <span className="shrink-0 text-[0.625rem]">
            {item.availabilityLabel}
          </span>
        </div>
      </SidebarMenuSubItem>
    )
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={
          <div
            role="note"
            tabIndex={0}
            aria-label={accessibleLabel}
            data-dashboard-navigation-status=""
          />
        }
        tooltip={{
          children: accessibleLabel,
          side: tooltipSide,
        }}
        className="min-h-11 cursor-default gap-3 px-3 text-sm group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:p-3! group-data-[collapsible=icon]:[&>span]:hidden"
      >
        <Icon aria-hidden="true" className="size-5!" />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        <span className="shrink-0 text-[0.625rem] text-sidebar-foreground/65">
          {item.availabilityLabel}
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function NavigationLink({
  item,
  pathname,
  tooltipSide,
  isMobile,
  setOpenMobile,
  nested = false,
}: {
  item: DashboardNavigationLinkItem
  pathname: string
  tooltipSide: "left" | "right"
  isMobile: boolean
  setOpenMobile: (open: boolean) => void
  nested?: boolean
}) {
  const active = isDashboardNavigationItemActive(pathname, item)
  const Icon = ICONS[item.icon] ?? LayoutDashboard
  const onClick = () => {
    if (isMobile) {
      setOpenMobile(false)
    }
  }

  if (nested) {
    return (
      <SidebarMenuSubItem>
        <SidebarMenuSubButton
          render={
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={onClick}
            />
          }
          isActive={active}
          data-dashboard-navigation-leaf=""
        >
          <Icon aria-hidden="true" />
          <span>{item.label}</span>
        </SidebarMenuSubButton>
      </SidebarMenuSubItem>
    )
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={
          <Link
            href={item.href}
            aria-current={active ? "page" : undefined}
            onClick={onClick}
          />
        }
        isActive={active}
        tooltip={{
          children: item.label,
          side: tooltipSide,
        }}
        className="min-h-11 gap-3 px-3 text-sm group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:p-3! group-data-[collapsible=icon]:[&>span]:hidden"
      >
        <Icon aria-hidden="true" className="size-5!" />
        <span>{item.label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function NavigationItem({
  item,
  pathname,
  tooltipSide,
  isMobile,
  setOpenMobile,
  nested = false,
}: {
  item: DashboardNavigationItem
  pathname: string
  tooltipSide: "left" | "right"
  isMobile: boolean
  setOpenMobile: (open: boolean) => void
  nested?: boolean
}) {
  return item.kind === "status" ? (
    <NavigationStatus item={item} tooltipSide={tooltipSide} nested={nested} />
  ) : (
    <NavigationLink
      item={item}
      pathname={pathname}
      tooltipSide={tooltipSide}
      isMobile={isMobile}
      setOpenMobile={setOpenMobile}
      nested={nested}
    />
  )
}

function CollapsibleNavigationGroup({
  group,
  pathname,
  tooltipSide,
  isMobile,
  sidebarState,
  setOpen,
  setOpenMobile,
}: {
  group: DashboardNavigationCollapsibleGroup
  pathname: string
  tooltipSide: "left" | "right"
  isMobile: boolean
  sidebarState: "expanded" | "collapsed"
  setOpen: (open: boolean) => void
  setOpenMobile: (open: boolean) => void
}) {
  const active = group.sections.some((section) =>
    section.items.some(
      (item) =>
        item.kind === "link" && isDashboardNavigationItemActive(pathname, item)
    )
  )
  const [open, setGroupOpen] = React.useState(active)

  const handleParentClick = () => {
    if (!isMobile && sidebarState === "collapsed") {
      setOpen(true)
      setGroupOpen(true)
      return
    }

    setGroupOpen((value) => !value)
  }
  const GroupIcon = ICONS[group.icon] ?? LayoutDashboard

  return (
    <Collapsible
      open={open}
      onOpenChange={setGroupOpen}
      data-dashboard-navigation-group={group.id}
    >
      <SidebarMenuItem>
        <SidebarMenuButton
          type="button"
          aria-expanded={open}
          aria-controls={`dashboard-navigation-${group.id}-content`}
          onClick={handleParentClick}
          isActive={active}
          tooltip={{ children: group.label, side: tooltipSide }}
          className="min-h-11 gap-3 px-3 text-sm group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:p-3! group-data-[collapsible=icon]:[&>span]:hidden group-data-[collapsible=icon]:[&>svg:last-child]:hidden"
          data-dashboard-navigation-parent=""
        >
          <GroupIcon aria-hidden="true" className="size-5!" />
          <span className="min-w-0 flex-1 truncate">{group.label}</span>
          <ChevronRight
            aria-hidden="true"
            className={`ms-auto size-4 shrink-0 transition-transform ${open ? "rotate-90" : "rtl:rotate-180"}`}
          />
        </SidebarMenuButton>
        <CollapsibleContent
          id={`dashboard-navigation-${group.id}-content`}
          data-dashboard-navigation-content=""
        >
          <SidebarMenuSub>
            {group.sections.map((section) => (
              <React.Fragment key={section.id}>
                {section.label ? (
                  <SidebarMenuSubItem>
                    <div
                      className="px-2 pt-2 pb-1 text-[0.625rem] font-medium tracking-wider text-sidebar-foreground/55 uppercase"
                      data-dashboard-navigation-section=""
                    >
                      {section.label}
                    </div>
                  </SidebarMenuSubItem>
                ) : null}
                {section.items.map((item) => (
                  <NavigationItem
                    key={item.id}
                    item={item}
                    pathname={pathname}
                    tooltipSide={tooltipSide}
                    isMobile={isMobile}
                    setOpenMobile={setOpenMobile}
                    nested
                  />
                ))}
              </React.Fragment>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  )
}

export function DashboardNavigation({
  groups,
  tooltipSide,
  label,
}: {
  groups: readonly DashboardNavigationGroup[]
  tooltipSide: "left" | "right"
  label: string
}) {
  const pathname = usePathname()
  const { isMobile, state, setOpen, setOpenMobile } = useSidebar()

  return (
    <SidebarContent role="navigation" aria-label={label}>
      {groups.map((group) => (
        <SidebarGroup key={group.id} className="px-1.5">
          {group.kind === "flat" && group.label ? (
            <SidebarGroupLabel className="text-[0.6875rem] font-medium tracking-wider uppercase">
              {group.label}
            </SidebarGroupLabel>
          ) : null}
          <SidebarGroupContent>
            <SidebarMenu>
              {group.kind === "collapsible" ? (
                <CollapsibleNavigationGroup
                  key={`${group.id}:${pathname}`}
                  group={group}
                  pathname={pathname}
                  tooltipSide={tooltipSide}
                  isMobile={isMobile}
                  sidebarState={state}
                  setOpen={setOpen}
                  setOpenMobile={setOpenMobile}
                />
              ) : (
                group.items.map((item) => (
                  <NavigationItem
                    key={item.id}
                    item={item}
                    pathname={pathname}
                    tooltipSide={tooltipSide}
                    isMobile={isMobile}
                    setOpenMobile={setOpenMobile}
                  />
                ))
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </SidebarContent>
  )
}
