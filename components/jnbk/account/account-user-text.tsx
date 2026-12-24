import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type AccountUserTextProps = {
  children: ReactNode
  className?: string
  as?: "span" | "p" | "div"
}

export function AccountUserText({
  children,
  className,
  as: Tag = "span",
}: AccountUserTextProps) {
  return (
    <Tag dir="auto" className={cn("unicode-bidi-plaintext", className)}>
      {children}
    </Tag>
  )
}
