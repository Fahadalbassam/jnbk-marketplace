"use client"

import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

export type DashboardSignInDialogProps = Readonly<{
  title: string
  description: string
  signInLabel: string
  backLabel: string
  signInHref: string
  homeHref: string
}>

export function DashboardSignInDialog({
  title,
  description,
  signInLabel,
  backLabel,
  signInHref,
  homeHref,
}: DashboardSignInDialogProps) {
  const router = useRouter()

  return (
    <Dialog
      open
      modal
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          router.replace(homeHref)
        }
      }}
    >
      <DialogContent
        aria-modal="true"
        initialFocus
        showCloseButton={false}
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle render={<h1 />}>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose
            render={
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-h-11 w-full sm:w-auto"
              />
            }
          >
            {backLabel}
          </DialogClose>
          <Button
            nativeButton={false}
            render={<a href={signInHref} />}
            size="lg"
            className="min-h-11 w-full sm:w-auto"
          >
            {signInLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
