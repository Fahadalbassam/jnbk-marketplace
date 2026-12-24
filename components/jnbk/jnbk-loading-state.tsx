import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

type JNBKLoadingStateProps = {
  label?: string
  className?: string
}

export function JNBKLoadingState({
  label = "Loading",
  className,
}: JNBKLoadingStateProps) {
  return (
    <div
      data-slot="jnbk-loading-state"
      role="status"
      aria-live="polite"
      className={cn("grid gap-2", className)}
    >
      <span className="sr-only">{label}</span>
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-4 w-64" />
      <Skeleton className="h-4 w-52" />
    </div>
  )
}
