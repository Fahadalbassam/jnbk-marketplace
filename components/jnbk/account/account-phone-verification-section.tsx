"use client"

import { Smartphone } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { AccountUserText } from "@/components/jnbk/account/account-user-text"
import { JNBKFormSection } from "@/components/jnbk/jnbk-form-section"
import { PhoneVerificationDialog } from "@/components/jnbk/account/phone-verification-dialog"
import type { PhoneVerificationCopy } from "@/components/jnbk/account/phone-verification-copy"
import {
  fillPhoneCopyTemplate,
  phoneVerificationErrorCopy,
} from "@/components/jnbk/account/phone-verification-copy"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { usePhoneVerification } from "@/hooks/use-phone-verification"
import { formatDate } from "@/lib/i18n/messages"
import type { Locale } from "@/lib/i18n/locales"

export function AccountPhoneVerificationSection({
  locale,
  copy,
}: {
  locale: Locale
  copy: PhoneVerificationCopy
}) {
  const controller = usePhoneVerification()
  const [dialogOpen, setDialogOpen] = useState(false)

  useEffect(() => {
    void controller.loadStatus()
    // Load canonical account phone status once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only fetch
  }, [])

  const status = controller.status
  const masked =
    status?.status === "VERIFIED"
      ? status.maskedPhone
      : status?.status === "PENDING"
        ? status.pendingMaskedPhone
        : undefined
  const verifiedAt =
    status?.status === "VERIFIED" && status.verifiedAt
      ? formatDate(locale, new Date(status.verifiedAt))
      : null

  function handleVerified() {
    void controller.loadStatus({ silent: true })
  }

  function handleRetryStatus() {
    void controller.loadStatus().then((result) => {
      if (!result && controller.error) {
        toast.error(phoneVerificationErrorCopy(copy, controller.error))
      }
    })
  }

  return (
    <>
      <div className="flex gap-3 border-b border-[var(--marketplace-border)] py-4">
        <Smartphone aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <JNBKFormSection title={copy.accountPhoneSectionTitle}>
          {controller.statusLoading && !status ? (
            <div className="grid gap-2" aria-busy="true">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-11 w-32" />
              <span className="sr-only">{copy.accountPhoneStatusLoading}</span>
            </div>
          ) : controller.error && !status ? (
            <div className="grid gap-3">
              <p className="text-sm text-muted-foreground">
                {phoneVerificationErrorCopy(copy, controller.error)}
              </p>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-h-11 w-fit"
                onClick={handleRetryStatus}
              >
                {copy.accountPhoneRetry}
              </Button>
            </div>
          ) : status?.status === "VERIFIED" ? (
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {masked ? (
                  <AccountUserText className="text-sm">{masked}</AccountUserText>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {copy.accountPhoneVerified}
                  </p>
                )}
                <Badge variant="default">{copy.accountPhoneVerified}</Badge>
              </div>
              {verifiedAt ? (
                <p className="text-xs text-muted-foreground">
                  {fillPhoneCopyTemplate(copy.accountPhoneVerifiedOn, {
                    date: verifiedAt,
                  })}
                </p>
              ) : null}
            </div>
          ) : status?.status === "PENDING" ? (
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {masked ? (
                  <AccountUserText className="text-sm">{masked}</AccountUserText>
                ) : null}
                <Badge variant="secondary">{copy.accountPhonePending}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {status.retryAfterSeconds
                  ? fillPhoneCopyTemplate(copy.accountPhoneRetryAfterSeconds, {
                      seconds: String(status.retryAfterSeconds),
                    })
                  : copy.accountPhoneRetryUnavailable}
              </p>
              {controller.canSend ? (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="min-h-11 w-fit"
                  onClick={() => setDialogOpen(true)}
                >
                  {copy.accountPhoneVerifyAction}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-3">
              <p className="text-sm text-muted-foreground">
                {copy.accountPhoneNotVerified}
              </p>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-h-11 w-fit"
                onClick={() => setDialogOpen(true)}
              >
                {copy.accountPhoneVerifyAction}
              </Button>
            </div>
          )}
        </JNBKFormSection>
      </div>

      <PhoneVerificationDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        reason="account_security"
        copy={copy}
        controller={controller}
        onVerified={handleVerified}
      />
    </>
  )
}
