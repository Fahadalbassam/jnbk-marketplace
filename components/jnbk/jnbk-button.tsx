import type { ComponentProps } from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type JNBKButtonProps = ComponentProps<typeof Button>

export function JNBKButton({ className, ...props }: JNBKButtonProps) {
  return <Button data-slot="jnbk-button" className={cn(className)} {...props} />
}
