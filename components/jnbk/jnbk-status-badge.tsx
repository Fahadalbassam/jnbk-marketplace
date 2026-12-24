import type { ComponentProps } from "react"

import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

const statusVariantMap = {
  active: "default",
  pending: "secondary",
  inactive: "outline",
  error: "destructive",
} as const

type JNBKStatus = keyof typeof statusVariantMap

type JNBKStatusBadgeProps = Omit<ComponentProps<typeof Badge>, "variant"> & {
  status: JNBKStatus
}

export function JNBKStatusBadge({
  status,
  className,
  ...props
}: JNBKStatusBadgeProps) {
  return (
    <Badge
      data-slot="jnbk-status-badge"
      variant={statusVariantMap[status]}
      className={cn(className)}
      {...props}
    />
  )
}
