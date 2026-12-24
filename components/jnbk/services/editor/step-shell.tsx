"use client"

import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/**
 * Consistent section and action layout shared by every wizard step, so the
 * heading rhythm, spacing and button placement never drift between steps.
 */
export function StepSection({
  title,
  description,
  bordered,
  children,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  bordered?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        "space-y-6 px-4 py-6 sm:px-6",
        bordered && "border-t border-[var(--marketplace-border)]",
        className
      )}
    >
      <header className="space-y-1">
        <h2 className="text-base font-medium text-foreground">{title}</h2>
        {description ? (
          <p className="text-xs text-muted-foreground">{description}</p>
        ) : null}
      </header>
      {children}
    </section>
  )
}

/** Footer row for the step's Back / Save controls. */
export function StepActions({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="step-actions"
      // Phones get a comfortable target height; desktop keeps its density.
      className="flex flex-col-reverse gap-3 border-t border-[var(--marketplace-border)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 [&_button]:min-h-11 sm:[&_button]:min-h-0"
    >
      {children}
    </div>
  )
}
