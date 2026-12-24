"use client"

import type { ReactNode } from "react"

import { useDirection } from "@/components/ui/direction"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { useIsMobile } from "@/hooks/use-mobile"

/**
 * One focused editing surface for a package or an add-on.
 *
 * Desktop gets a side Sheet so the comparison table stays visible behind it;
 * mobile gets a bottom Drawer, which is reachable one-handed. The Sheet side is
 * chosen logically and mapped to the physical side the primitive expects, so
 * the panel opens from the inline end in both LTR and RTL.
 */
export function ResponsiveEditorPanel({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  footer: ReactNode
  children: ReactNode
}) {
  const isMobile = useIsMobile()
  const direction = useDirection()

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>{title}</DrawerTitle>
            {description ? (
              <DrawerDescription>{description}</DrawerDescription>
            ) : null}
          </DrawerHeader>
          <div className="flex-1 overflow-y-auto px-4 pb-4">{children}</div>
          <DrawerFooter className="flex-row justify-end gap-2 [&_button]:min-h-11">
            {footer}
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={direction === "rtl" ? "left" : "right"}
        showCloseButton={false}
        className="sm:max-w-md"
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {description ? (
            <SheetDescription>{description}</SheetDescription>
          ) : null}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-6 pb-6">{children}</div>
        <SheetFooter className="flex-row justify-end gap-2 [&_button]:min-h-11 sm:[&_button]:min-h-0">
          {footer}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
