import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type JNBKEmptyStateProps = {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  className?: string
}

export function JNBKEmptyState({
  title,
  description,
  action,
  className,
}: JNBKEmptyStateProps) {
  return (
    <div
      data-slot="jnbk-empty-state"
      className={cn(
        "flex flex-col items-start gap-2 rounded-md border border-dashed border-border p-4",
        className
      )}
    >
      <p className="text-sm font-medium">{title}</p>
      {description ? (
        <p className="text-sm text-muted-foreground">{description}</p>
      ) : null}
      {action}
    </div>
  )
}
