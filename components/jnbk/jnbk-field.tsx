import type { ReactNode } from "react"

import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

type JNBKFieldProps = {
  id: string
  label: ReactNode
  description?: ReactNode
  error?: ReactNode
  children: ReactNode
  className?: string
}

export function JNBKField({
  id,
  label,
  description,
  error,
  children,
  className,
}: JNBKFieldProps) {
  return (
    <div data-slot="jnbk-field" className={cn("grid gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {description ? (
        <p className="text-xs text-muted-foreground">{description}</p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  )
}
