import type { ReactNode } from "react"

import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export function WorkspacePage({
  title,
  description,
  hideHeader = false,
  children,
}: {
  title: string
  description: string
  hideHeader?: boolean
  children: ReactNode
}) {
  return (
    <div className="mx-auto w-full max-w-[1240px] space-y-8 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      {hideHeader ? null : (
        <header className="space-y-2">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {title}
          </h1>
          <p className="max-w-3xl text-sm text-[var(--marketplace-muted-foreground)]">
            {description}
          </p>
        </header>
      )}
      {children}
    </div>
  )
}

export function WorkspaceCard({
  children,
  className,
  ...props
}: React.ComponentProps<typeof Card>) {
  return (
    <Card
      className={cn(
        "marketplace-card rounded-[6px] shadow-none! ring-0",
        className
      )}
      {...props}
    >
      {children}
    </Card>
  )
}
