"use client"

import Link from "next/link"
import type { ReactNode } from "react"

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import { buildBrowseHref } from "@/features/discovery-browse/query"
import type {
  ServicesBrowseQuery,
  ServicesView,
} from "@/features/discovery-browse/types"

export function ServicesViewTabs({
  pathname,
  query,
  copy,
  children,
}: {
  pathname: string
  query: ServicesBrowseQuery
  copy: BrowseCopy
  children: ReactNode
}) {
  const viewHref = (view: ServicesView) =>
    buildBrowseHref(
      pathname,
      query,
      { view },
      true
    )

  return (
    <Tabs value={query.view} data-services-view-tabs="">
      <TabsList variant="line" aria-label={`${copy.services} / ${copy.providers}`}>
        <TabsTrigger
          value="services"
          nativeButton={false}
          render={<Link href={viewHref("services")} />}
        >
          {copy.servicesView}
        </TabsTrigger>
        <TabsTrigger
          value="providers"
          nativeButton={false}
          render={<Link href={viewHref("providers")} />}
        >
          {copy.providersView}
        </TabsTrigger>
      </TabsList>
      <TabsContent value={query.view} className="pt-5">
        {children}
      </TabsContent>
    </Tabs>
  )
}
