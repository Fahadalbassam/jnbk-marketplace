"use client"

import * as React from "react"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import {
  ManagedOfferTerms,
  offerDate,
} from "@/components/jnbk/inbox/managed-offer-terms"
import { offerError } from "@/components/jnbk/inbox/managed-offer-workspace"
import {
  createPendingOfferCommand,
  type PendingOfferCommand,
} from "@/features/inbox/offers/offer-api-client"
import type { ManagedCheckoutV2 } from "@/lib/contracts/services/managed-checkout-v2"
import {
  executeCheckoutCommand,
  readSharedCheckout,
  restorePendingCheckoutCancellation,
} from "@/features/checkout/checkout-api-client"
import { PublishedCheckoutTerms } from "@/components/jnbk/checkout/published-checkout-terms"
import { CheckoutRequirementsStatus } from "@/components/jnbk/checkout/requirements-workspace"
import { getServiceCheckoutCopy } from "@/lib/i18n/service-checkout"
import { getManagedOfferCopy } from "@/lib/i18n/managed-offers"
import type { Locale } from "@/lib/i18n/locales"
import { ServiceFulfillmentSummary } from "@/components/jnbk/checkout/service-fulfillment-summary"

export function ManagedCheckoutSummary({
  sessionId,
  locale,
}: {
  sessionId: string
  locale: Locale
}) {
  const copy = getManagedOfferCopy(locale)
  const selectionCopy = getServiceCheckoutCopy(locale)
  const [loaded, setLoaded] = React.useState<{
    id: string
    epoch: number
    value: ManagedCheckoutV2 | null
  } | null>(null)
  const [epoch, refresh] = React.useReducer((n) => n + 1, 0)
  const loading = loaded?.id !== sessionId || loaded.epoch !== epoch
  const representation = !loading ? loaded.value : null
  const checkout =
    representation?.sourceKind === "custom_offer"
      ? representation.checkout
      : representation
  const direct = checkout && "sourceKind" in checkout ? checkout : null
  const [confirm, setConfirm] = React.useState(false),
    [error, setError] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState<PendingOfferCommand | null>(
      null
    ),
    [busy, setBusy] = React.useState(false)
  const busyRef = React.useRef(false)
  const storageKey = `jnbk.checkout.cancel.v1.${sessionId}`
  const [commandsReady, setCommandsReady] = React.useState(false)
  React.useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      let restored: PendingOfferCommand | null = null
      try {
        restored = restorePendingCheckoutCancellation(
          sessionStorage.getItem(storageKey),
          sessionId
        )
      } catch {
        /* Creation requires storage before sending. */
      }
      setPending(restored)
      if (restored) setError(copy.uncertain)
      setCommandsReady(true)
    })
    return () => {
      active = false
    }
  }, [sessionId, storageKey, copy.uncertain])
  React.useEffect(() => {
    const controller = new AbortController()
    void readSharedCheckout(sessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setLoaded({
        id: sessionId,
        epoch,
        value: result.ok ? result.value : null,
      })
    })
    return () => controller.abort()
  }, [sessionId, epoch])
  React.useEffect(() => {
    const focus = () => {
      if (document.visibilityState === "visible") refresh()
    }
    window.addEventListener("focus", focus)
    document.addEventListener("visibilitychange", focus)
    return () => {
      window.removeEventListener("focus", focus)
      document.removeEventListener("visibilitychange", focus)
    }
  }, [])
  React.useEffect(() => {
    if (checkout?.state !== "draft") return
    const remaining = new Date(checkout.expiresAt).getTime() - Date.now()
    if (remaining < 0) return
    const timer = window.setTimeout(
      refresh,
      Math.min(remaining + 100, 2147483647)
    )
    return () => window.clearTimeout(timer)
  }, [checkout])
  const cancel = async (command: PendingOfferCommand) => {
    if (busyRef.current || !commandsReady) return
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(command))
    } catch {
      setError(copy.readError)
      return
    }
    busyRef.current = true
    setBusy(true)
    setPending(command)
    setError(null)
    const result = await executeCheckoutCommand(command)
    busyRef.current = false
    setBusy(false)
    if (!result.ok) {
      setError(
        result.uncertain
          ? copy.uncertain
          : direct
            ? selectionCopy.error
            : offerError(result.code, copy)
      )
      if (!result.uncertain) {
        try {
          sessionStorage.removeItem(storageKey)
        } catch {
          /* A retained completed request is safe to replay. */
        }
        setPending(null)
        setConfirm(false)
        refresh()
      }
      return
    }
    try {
      sessionStorage.removeItem(storageKey)
    } catch {
      /* A retained completed request is safe to replay. */
    }
    setPending(null)
    setConfirm(false)
    refresh()
  }
  const status = error ? (
    <div role="alert" className="space-y-2">
      <p>{error}</p>
      {pending ? (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => void cancel(pending)}
        >
          {copy.retry}
        </Button>
      ) : null}
    </div>
  ) : null
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4" data-managed-checkout>
      {loading ? (
        <Spinner aria-label={copy.loading} />
      ) : !checkout ? (
        <div role="alert" className="space-y-3">
          <p>{selectionCopy.readError}</p>
          <Button variant="outline" onClick={refresh}>
            {copy.refresh}
          </Button>
        </div>
      ) : (
        <>
          <Button
            nativeButton={false}
            variant="outline"
            render={
              <Link
                role="link"
                href={
                  direct
                    ? `/${locale}/services/${direct.source.serviceId}#service-selection`
                    : `/${locale}/dashboard/messages?conversation=${"conversationId" in checkout ? checkout.conversationId : ""}`
                }
                onClick={(event) => {
                  if (!direct) return
                  try {
                    sessionStorage.removeItem(
                      `jnbk.checkout.command.v1.${direct.source.serviceId}`
                    )
                  } catch {
                    event.preventDefault()
                    setError(copy.readError)
                  }
                }}
              />
            }
          >
            {direct ? selectionCopy.newSelection : copy.back}
          </Button>
          <Card>
            <CardHeader>
              <CardTitle>{copy.checkout}</CardTitle>
              <Badge variant="secondary">
                {checkout.state === "draft"
                  ? copy.checkoutDraft
                  : checkout.state === "cancelled"
                    ? copy.checkoutCancelled
                    : copy.checkoutExpired}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-5">
              <ServiceFulfillmentSummary
                mode={checkout.terms.fulfillmentMode}
                readiness={
                  representation && "fulfillment" in representation
                    ? representation.fulfillment.readiness
                    : undefined
                }
                locale={locale}
              />
              <p>
                {direct ? selectionCopy.selectionFrozen : copy.acceptedNotice}
              </p>
              <p className="text-muted-foreground">{copy.checkoutNotice}</p>
              <CheckoutRequirementsStatus
                key={`${sessionId}-${checkout.state}`}
                sessionId={sessionId}
                locale={locale}
              />
              <p className="text-sm [overflow-wrap:anywhere]" dir="auto">
                {checkout.provider.displayName} · {checkout.source.title}
              </p>
              <p className="text-xs text-muted-foreground">
                {direct ? selectionCopy.source : copy.revision}{" "}
                {direct
                  ? direct.source.publicationRevision
                  : "revision" in checkout
                    ? checkout.revision
                    : null}
              </p>
              {direct ? (
                <PublishedCheckoutTerms terms={direct.terms} locale={locale} />
              ) : "offerId" in checkout ? (
                <ManagedOfferTerms terms={checkout.terms} locale={locale} />
              ) : null}
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[copy.fees, copy.tax, copy.total].map((label) => (
                  <React.Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>{copy.notAvailable}</dd>
                  </React.Fragment>
                ))}
                <dt>{copy.checkoutExpiry}</dt>
                <dd>
                  <time dateTime={checkout.expiresAt}>
                    {offerDate(checkout.expiresAt, locale)}
                  </time>
                </dd>
              </dl>
              {checkout.canCancel ? (
                <AlertDialog
                  open={confirm}
                  onOpenChange={(open) => {
                    if (!pending) setConfirm(open)
                  }}
                >
                  <AlertDialogTrigger
                    render={
                      <Button
                        variant="outline"
                        disabled={!commandsReady || Boolean(pending)}
                      />
                    }
                  >
                    {copy.cancelCheckout}
                  </AlertDialogTrigger>
                  <AlertDialogContent dir={locale === "ar" ? "rtl" : "ltr"}>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {copy.cancelCheckoutConfirm}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {direct
                          ? selectionCopy.cancelNotice
                          : copy.cancelCheckoutNotice}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    {status}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={Boolean(pending)}>
                        {copy.cancel}
                      </AlertDialogCancel>
                      <AlertDialogAction
                        disabled={Boolean(pending)}
                        onClick={() =>
                          void cancel(
                            createPendingOfferCommand(
                              `/api/v1/checkout-sessions/${checkout.sessionId}/cancel`,
                              {
                                expectedVersion: checkout.version,
                                snapshotHash: checkout.snapshotHash,
                              }
                            )
                          )
                        }
                      >
                        {busy ? copy.saving : copy.confirm}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null}
            </CardContent>
          </Card>
        </>
      )}
      {!confirm || !checkout?.canCancel ? status : null}
    </div>
  )
}
