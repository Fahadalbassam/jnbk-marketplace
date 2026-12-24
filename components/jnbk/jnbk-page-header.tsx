import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type JNBKPageHeaderProps = {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}

export function JNBKPageHeader({
  title,
  description,
  actions,
  className,
}: JNBKPageHeaderProps) {
  return (
    <header
      data-slot="jnbk-page-header"
      className={cn(
        "flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between",
        className
      )}
    >
      <div className="grid gap-1">
        <h1 className="text-base font-medium">{title}</h1>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </header>
  )
}
