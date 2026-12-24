import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type JNBKFormSectionProps = {
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  className?: string
}

export function JNBKFormSection({
  title,
  description,
  children,
  className,
}: JNBKFormSectionProps) {
  return (
    <section
      data-slot="jnbk-form-section"
      className={cn("grid gap-4", className)}
    >
      <div className="grid gap-1">
        <h2 className="text-sm font-medium">{title}</h2>
        {description ? (
          <p className="text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="grid gap-4">{children}</div>
    </section>
  )
}
