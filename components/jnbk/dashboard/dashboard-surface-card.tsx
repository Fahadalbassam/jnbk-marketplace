import type { ReactNode } from "react"

import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { cn } from "@/lib/utils"

export const dashboardMetricCardClass =
  "marketplace-card-subtle flex h-full flex-col rounded-[6px] border-0 shadow-none! max-md:[&_[data-slot=card-title]]:text-xl"

export const dashboardPanelCardClass =
  "marketplace-card flex h-full flex-col rounded-[6px] border-0 shadow-none!"

export function DashboardMetricCard({
  label,
  value,
  children,
  className,
}: Readonly<{
  label: ReactNode
  value: ReactNode
  children?: ReactNode
  className?: string
}>) {
  return (
    <WorkspaceCard className={cn(dashboardMetricCardClass, className)}>
      <CardHeader className="space-y-1.5 pb-2">
        <CardDescription className="text-xs font-medium max-md:text-[11px]">
          {label}
        </CardDescription>
        <CardTitle className="text-2xl font-semibold tracking-tight tabular-nums">
          {value}
        </CardTitle>
      </CardHeader>
      {children ? (
        <CardContent className="mt-auto pt-0">{children}</CardContent>
      ) : null}
    </WorkspaceCard>
  )
}

export function DashboardPanelCard({
  children,
  className,
  ...props
}: React.ComponentProps<typeof WorkspaceCard>) {
  return (
    <WorkspaceCard
      className={cn(dashboardPanelCardClass, className)}
      {...props}
    >
      {children}
    </WorkspaceCard>
  )
}
