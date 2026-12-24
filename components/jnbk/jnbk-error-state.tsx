import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type JNBKErrorStateProps = {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  className?: string
}

export function JNBKErrorState({
  title,
  description,
  action,
  className,
}: JNBKErrorStateProps) {
  return (
    <div
      data-slot="jnbk-error-state"
      role="alert"
      className={cn(
        "flex flex-col items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-4",
        className
      )}
    >
      <p className="text-sm font-medium text-destructive">{title}</p>
      {description ? (
        <p className="text-sm text-muted-foreground">{description}</p>
      ) : null}
      {action}
    </div>
  )
}
