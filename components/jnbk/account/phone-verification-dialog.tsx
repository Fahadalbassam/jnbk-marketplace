"use client"

import { useEffect, useId, useState } from "react"
import { REGEXP_ONLY_DIGITS } from "input-otp"
import { CircleAlert, CircleCheck } from "lucide-react"

import type { PhoneVerificationCopy } from "@/components/jnbk/account/phone-verification-copy"
import {
  fillPhoneCopyTemplate,
  phoneVerificationErrorCopy,
} from "@/components/jnbk/account/phone-verification-copy"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import type { PhoneVerificationController } from "@/hooks/use-phone-verification"
import {
  ACCOUNT_PHONE_SMS_OTP_LENGTH,
  type PhoneVerificationDialogReason,
} from "@/lib/account/phone-verification/browser"

export type PhoneVerificationDialogProps = Readonly<{
  open: boolean
  onOpenChange: (open: boolean) => void
  reason: PhoneVerificationDialogReason
  copy: PhoneVerificationCopy
  controller: PhoneVerificationController
  onVerified?: () => void
}>

export function PhoneVerificationDialog({
  open,
  onOpenChange,
  controller,
  ...props
}: PhoneVerificationDialogProps) {
  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      // Keep in-memory challengeId so this page session can reopen OTP.
      // Do not persist it. Reload/navigation still cannot resume because GET
      // pending does not expose challengeId.
      controller.clearError()
    }
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {open ? (
        <PhoneVerificationDialogBody controller={controller} {...props} />
      ) : null}
    </Dialog>
  )
}

function PhoneVerificationDialogBody({
  reason,
  copy,
  controller,
  onVerified,
}: Omit<PhoneVerificationDialogProps, "open" | "onOpenChange">) {
  const phoneFieldId = useId()
  const [phone, setPhone] = useState("")
  const [otp, setOtp] = useState("")
  const { loadStatus } = controller

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const status = controller.status
  const showOtp =
    Boolean(controller.challengeId) && status?.status !== "VERIFIED"
  const alreadyVerified = status?.status === "VERIFIED"
  const pendingWithoutResume =
    status?.status === "PENDING" &&
    !controller.challengeId &&
    !controller.canSend
  const errorMessage = controller.error
    ? phoneVerificationErrorCopy(copy, controller.error)
    : null
  const retryHint =
    !controller.canSend && controller.retryAfterSeconds
      ? fillPhoneCopyTemplate(copy.accountPhoneRetryAfterSeconds, {
          seconds: String(controller.retryAfterSeconds),
        })
      : !controller.canSend && status?.status === "PENDING"
        ? copy.accountPhoneRetryUnavailable
        : null

  async function handleSend() {
    const result = await controller.sendCode(phone)
    if (result === "verified") {
      setOtp("")
      onVerified?.()
    }
    if (result === "pending") {
      setOtp("")
    }
  }

  async function handleVerify() {
    const ok = await controller.verifyCode(otp)
    if (ok) {
      setOtp("")
      onVerified?.()
    }
  }

  async function handleResend() {
    setOtp("")
    const result = await controller.sendCode(phone)
    if (result === "verified") {
      onVerified?.()
    }
  }

  const title = alreadyVerified
    ? copy.accountPhoneDialogVerifiedTitle
    : copy.accountPhoneDialogTitle
  const description = alreadyVerified
    ? copy.accountPhoneDialogVerifiedDescription
    : showOtp
      ? copy.accountPhoneOtpDescription
      : pendingWithoutResume
        ? copy.accountPhoneDialogPendingDescription
        : copy.accountPhoneDialogDescription

  return (
    <DialogContent
        aria-modal="true"
        className="sm:max-w-sm"
        data-verification-reason={reason}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {controller.statusLoading ? (
          <div className="grid gap-2" aria-busy="true">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-11 w-full" />
            <span className="sr-only">{copy.accountPhoneStatusLoading}</span>
          </div>
        ) : (
          <FieldGroup>
            {errorMessage ? (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            ) : null}

            {alreadyVerified ? (
              <Alert>
                <CircleCheck />
                <AlertTitle>{copy.accountPhoneSuccessTitle}</AlertTitle>
                <AlertDescription>
                  {status.maskedPhone ?? copy.accountPhoneSuccessDescription}
                </AlertDescription>
              </Alert>
            ) : null}

            {!alreadyVerified && pendingWithoutResume ? (
              <Alert>
                <AlertTitle>{copy.accountPhoneDialogPendingTitle}</AlertTitle>
                <AlertDescription>
                  {status.pendingMaskedPhone ??
                    copy.accountPhoneDialogPendingDescription}
                </AlertDescription>
              </Alert>
            ) : null}

            {!alreadyVerified && !showOtp && !pendingWithoutResume ? (
              <Field>
                <FieldLabel htmlFor={phoneFieldId}>
                  {copy.accountPhoneFieldLabel}
                </FieldLabel>
                <Input
                  id={phoneFieldId}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder={copy.accountPhoneFieldPlaceholder}
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  className="h-11 min-h-11"
                  aria-invalid={controller.error === "validation"}
                  disabled={controller.sending}
                />
                <FieldDescription>
                  {copy.accountPhoneFieldDescription}
                </FieldDescription>
              </Field>
            ) : null}

            {showOtp ? (
              <Field>
                <FieldLabel>{copy.accountPhoneOtpLabel}</FieldLabel>
                <div dir="ltr">
                  <InputOTP
                    maxLength={ACCOUNT_PHONE_SMS_OTP_LENGTH}
                    pattern={REGEXP_ONLY_DIGITS}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={otp}
                    onChange={setOtp}
                    disabled={controller.verifying}
                    aria-label={copy.accountPhoneOtpLabel}
                    containerClassName="justify-center"
                  >
                    <InputOTPGroup>
                      {Array.from(
                        { length: ACCOUNT_PHONE_SMS_OTP_LENGTH },
                        (_, index) => (
                          <InputOTPSlot
                            key={index}
                            index={index}
                            className="size-11 text-sm"
                          />
                        )
                      )}
                    </InputOTPGroup>
                  </InputOTP>
                </div>
                {controller.pendingMaskedPhone ? (
                  <FieldDescription>
                    {controller.pendingMaskedPhone}
                  </FieldDescription>
                ) : (
                  <FieldDescription>
                    {copy.accountPhoneOtpDescription}
                  </FieldDescription>
                )}
              </Field>
            ) : null}

            {retryHint ? (
              <p className="text-xs/relaxed text-muted-foreground">
                {retryHint}
              </p>
            ) : null}
          </FieldGroup>
        )}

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
            {copy.accountPhoneDialogClose}
          </DialogClose>
          {!alreadyVerified && !controller.statusLoading && showOtp ? (
            <>
              {controller.canSend ? (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="min-h-11 w-full sm:w-auto"
                  disabled={controller.sending || controller.verifying}
                  onClick={() => void handleResend()}
                >
                  {controller.sending ? <Spinner /> : null}
                  {copy.accountPhoneResend}
                </Button>
              ) : null}
              <Button
                type="button"
                size="lg"
                className="min-h-11 w-full sm:w-auto"
                disabled={
                  controller.verifying ||
                  controller.sending ||
                  otp.length !== ACCOUNT_PHONE_SMS_OTP_LENGTH
                }
                onClick={() => void handleVerify()}
                aria-busy={controller.verifying}
              >
                {controller.verifying ? <Spinner /> : null}
                {controller.verifying
                  ? copy.accountPhoneVerifying
                  : copy.accountPhoneVerify}
              </Button>
            </>
          ) : null}
          {!alreadyVerified &&
          !controller.statusLoading &&
          !showOtp &&
          !pendingWithoutResume ? (
            <Button
              type="button"
              size="lg"
              className="min-h-11 w-full sm:w-auto"
              disabled={controller.sending || phone.trim().length === 0}
              onClick={() => void handleSend()}
              aria-busy={controller.sending}
            >
              {controller.sending ? <Spinner /> : null}
              {controller.sending
                ? copy.accountPhoneSending
                : copy.accountPhoneSend}
            </Button>
          ) : null}
        </DialogFooter>
    </DialogContent>
  )
}
