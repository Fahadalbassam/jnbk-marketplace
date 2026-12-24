"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Spinner } from "@/components/ui/spinner"
import {
  ManagedOfferForm,
  type OfferFormMemory,
} from "@/components/jnbk/inbox/managed-offer-form"
import {
  ManagedOfferTerms,
  offerAmount,
  offerDate,
} from "@/components/jnbk/inbox/managed-offer-terms"
import {
  createPendingOfferCommand,
  executeOfferCommand,
  readOffer,
  readOfferHistory,
  type PendingOfferCommand,
} from "@/features/inbox/offers/offer-api-client"
import type {
  ManagedOfferAction,
  ManagedOfferMessageReferenceV1,
  ManagedOfferPageV1,
  ManagedOfferV1,
  OfferTermsInputV1,
} from "@/lib/contracts/services/managed-offer-v1"
import {
  getManagedOfferCopy,
  type ManagedOfferCopy,
} from "@/lib/i18n/managed-offers"
import type { Locale } from "@/lib/i18n/locales"

type ConfirmAction = Exclude<ManagedOfferAction, "edit">
type OfferContext = {
  locale: Locale
  copy: ManagedOfferCopy
  epoch: string
  load: (id: string) => Promise<ManagedOfferV1 | null>
  inspect: (id: string) => void
  refresh: () => void
  toolbar: React.ReactNode
}
const Context = React.createContext<OfferContext | null>(null)
export function offerError(code: string, copy: ManagedOfferCopy): string {
  if (code === "VERSION_CONFLICT" || code === "RESOURCE_STATE_INVALID")
    return copy.conflict
  if (code === "FEATURE_UNAVAILABLE") return copy.unavailable
  if (code === "CONTACT_POLICY_BLOCKED") return copy.paymentDiversion
  if (code === "VALIDATION_FAILED") return copy.invalid
  return copy.error
}

export function ManagedOfferWorkspace({
  conversationId,
  version,
  recoveryEpoch,
  locale,
  onRefresh,
  children,
}: {
  conversationId: string | null
  version: number
  recoveryEpoch?: number
  locale: Locale
  onRefresh: () => Promise<void>
  children: React.ReactNode
}) {
  const copy = getManagedOfferCopy(locale),
    router = useRouter()
  const [page, setPage] = React.useState<ManagedOfferPageV1 | null>(null)
  const [history, setHistory] = React.useState(false),
    [selected, setSelected] = React.useState<string | null>(null)
  const [detailRead, setDetailRead] = React.useState<{
    id: string
    epoch: string
    value: ManagedOfferV1 | null
  } | null>(null)
  const [form, setForm] = React.useState<{
    offer: ManagedOfferV1 | null
    identity: string
    memory: OfferFormMemory
  } | null>(null)
  const [formOpen, setFormOpen] = React.useState(false)
  const [confirm, setConfirm] = React.useState<{
    action: ConfirmAction
    offer: ManagedOfferV1
  } | null>(null)
  const [pending, setPending] = React.useState<{
    command: PendingOfferCommand
    action: ManagedOfferAction | "create"
  } | null>(null)
  const [busy, setBusy] = React.useState(false),
    busyRef = React.useRef(false)
  const [error, setError] = React.useState<string | null>(null),
    [notice, setNotice] = React.useState<string | null>(null)
  const [readError, setReadError] = React.useState(false),
    [loadingMore, setLoadingMore] = React.useState(false)
  const [epoch, refreshEpoch] = React.useReducer((n) => n + 1, 0)
  const cache = React.useRef(new Map<string, Promise<ManagedOfferV1 | null>>())
  const generation = React.useRef(0)
  const historyButton = React.useRef<HTMLButtonElement | null>(null)
  const opener = React.useRef<HTMLElement | null>(null)
  const inspect = React.useCallback((id: string) => {
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    setSelected(id)
  }, [])
  const restoreFocus = () =>
    opener.current?.isConnected ? opener.current : historyButton.current
  const readEpoch = `${version}:${recoveryEpoch ?? 0}:${epoch}`
  const detailLoading = Boolean(
    selected && (detailRead?.id !== selected || detailRead.epoch !== readEpoch)
  )
  // Preserve the same revision during a background refresh so focus and the
  // visible terms do not disappear. Fresh capabilities arrive with the read.
  const detail = detailRead?.id === selected ? detailRead.value : null
  const load = React.useCallback(
    (id: string) => {
      if (!conversationId) return Promise.resolve(null)
      const cacheKey = `${readEpoch}:${id}`
      let request = cache.current.get(cacheKey)
      if (!request) {
        request = readOffer(id).then((result) => {
          if (result.ok && result.value.conversationId === conversationId)
            return result.value
          if (cache.current.get(cacheKey) === request)
            cache.current.delete(cacheKey)
          return null
        })
        // A loaded transcript may contain many references. Retain a bounded read cache.
        if (cache.current.size >= 100)
          cache.current.delete(cache.current.keys().next().value!)
        cache.current.set(cacheKey, request)
      }
      return request
    },
    [conversationId, readEpoch]
  )
  const refresh = React.useCallback(() => {
    cache.current.clear()
    refreshEpoch()
  }, [])
  React.useEffect(() => {
    if (!conversationId) return
    const controller = new AbortController(),
      current = ++generation.current
    void readOfferHistory(conversationId, null, controller.signal).then(
      (result) => {
        if (controller.signal.aborted || current !== generation.current) return
        setReadError(!result.ok)
        setPage(result.ok ? result.value : null)
      }
    )
    return () => controller.abort()
  }, [conversationId, version, recoveryEpoch, epoch])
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
  }, [refresh])
  // Current capabilities are reloaded after committed activity, recovery and foregrounding.
  React.useEffect(() => {
    if (!selected) return
    let disposed = false
    void load(selected).then((value) => {
      if (!disposed) {
        setDetailRead({ id: selected, epoch: readEpoch, value })
      }
    })
    return () => {
      disposed = true
    }
  }, [selected, readEpoch, load])
  React.useEffect(() => {
    if (detail?.state !== "sent") return
    const remaining = new Date(detail.terms.expiresAt).getTime() - Date.now()
    if (remaining < 0) return
    const timer = window.setTimeout(
      refresh,
      Math.min(remaining + 100, 2147483647)
    )
    return () => window.clearTimeout(timer)
  }, [detail, refresh])
  const perform = async (request: NonNullable<typeof pending>) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setPending(request)
    setError(null)
    setNotice(null)
    const result = await executeOfferCommand(request.command)
    busyRef.current = false
    setBusy(false)
    if (!result.ok) {
      setError(
        result.uncertain ? copy.uncertain : offerError(result.code, copy)
      )
      if (!result.uncertain) {
        setPending(null)
        setConfirm(null)
        refresh()
      }
      return
    }
    setPending(null)
    setConfirm(null)
    setFormOpen(false)
    setForm(null)
    setNotice(
      request.action === "create" ||
        request.action === "edit" ||
        request.action === "revise"
        ? copy.saved
        : request.action === "send"
          ? copy.sent
          : copy.updated
    )
    refresh()
    void onRefresh()
    if (request.action === "accept" && result.value.checkoutSessionId) {
      router.push(
        `/${locale}/dashboard/services/checkout/${result.value.checkoutSessionId}`
      )
    } else {
      setHistory(false)
      setSelected(result.value.offerId)
    }
  }
  const save = (terms: OfferTermsInputV1) => {
    if (pending || busyRef.current || !form || !conversationId) return
    void perform({
      action: form.offer ? "edit" : "create",
      command: createPendingOfferCommand(
        form.offer
          ? `/api/v1/service-offers/${form.offer.offerId}/edit`
          : `/api/v1/conversations/${conversationId}/offers`,
        form.offer ? { expectedVersion: form.offer.version, terms } : { terms }
      ),
    })
  }
  const startForm = (offer: ManagedOfferV1 | null) => {
    if (pending) return
    // Closing and reopening the same form preserves private unsaved input in memory.
    const identity = offer?.offerId ?? "new"
    if (form?.identity !== identity) setForm({ offer, identity, memory: {} })
    setFormOpen(true)
    setSelected(null)
    setHistory(false)
    setError(null)
  }
  const more = async () => {
    if (!conversationId || !page?.nextCursor || loadingMore) return
    const current = generation.current
    setLoadingMore(true)
    const result = await readOfferHistory(conversationId, page.nextCursor)
    setLoadingMore(false)
    if (current !== generation.current) return
    if (!result.ok) {
      setReadError(true)
      return
    }
    setReadError(false)
    setPage((previous) =>
      previous
        ? {
            ...result.value,
            items: [
              ...previous.items,
              ...result.value.items.filter(
                (item) =>
                  !previous.items.some((old) => old.offerId === item.offerId)
              ),
            ],
          }
        : result.value
    )
  }
  const confirmText = confirm
    ? {
        send: [copy.sendConfirm, copy.sendNotice],
        withdraw: [copy.withdrawConfirm, copy.withdrawNotice],
        revise: [copy.reviseConfirm, copy.reviseNotice],
        decline: [copy.declineConfirm, copy.declineNotice],
        accept: [copy.acceptConfirm, copy.acceptNotice],
      }[confirm.action]
    : null
  const status = error ? (
    <div className="space-y-2" role="alert">
      <p>{error}</p>
      {pending && !busy ? (
        <Button variant="outline" onClick={() => void perform(pending)}>
          {copy.retry}
        </Button>
      ) : null}
      {!pending ? (
        <Button variant="outline" onClick={refresh}>
          {copy.refresh}
        </Button>
      ) : null}
    </div>
  ) : notice ? (
    <p role="status">{notice}</p>
  ) : null
  const toolbar = (
    <div
      className="shrink-0 space-y-2 border-b px-3 py-2 text-xs sm:px-4"
      data-managed-offer-toolbar
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          ref={historyButton}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setHistory(true)
            refresh()
          }}
        >
          {copy.history}
        </Button>
        {page?.canCreate ? (
          <Button
            type="button"
            size="sm"
            disabled={Boolean(pending)}
            onClick={() => startForm(null)}
          >
            {copy.create}
          </Button>
        ) : null}
        {page?.unavailableReason ? (
          <span className="text-muted-foreground">{copy.unavailable}</span>
        ) : null}
        {readError ? (
          <Button variant="ghost" size="sm" onClick={refresh}>
            {copy.refresh}
          </Button>
        ) : null}
        {busy ? <Spinner aria-label={copy.saving} /> : null}
      </div>
      {!formOpen && !confirm ? status : null}
    </div>
  )
  return (
    <Context.Provider
      value={{
        locale,
        copy,
        epoch: readEpoch,
        load,
        inspect,
        refresh,
        toolbar,
      }}
    >
      {children}
      <Dialog open={history} onOpenChange={setHistory}>
        <DialogContent
          finalFocus={() => (selected ? false : historyButton.current)}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
          showCloseButton={false}
          dir={locale === "ar" ? "rtl" : "ltr"}
        >
          <DialogHeader>
            <DialogTitle>{copy.history}</DialogTitle>
            <DialogDescription>{copy.offers}</DialogDescription>
          </DialogHeader>
          {readError ? (
            <p role="alert">{copy.readError}</p>
          ) : !page ? (
            <Spinner aria-label={copy.loading} />
          ) : page.items.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{copy.empty}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="space-y-3">
              {page.items.map((offer) => (
                <OfferSummary
                  key={offer.offerId}
                  offer={offer}
                  locale={locale}
                  onInspect={() => {
                    setHistory(false)
                    setSelected(offer.offerId)
                  }}
                />
              ))}
            </div>
          )}
          {page?.nextCursor ? (
            <Button
              variant="outline"
              disabled={loadingMore}
              onClick={() => void more()}
            >
              {copy.loadMore}
            </Button>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              {copy.close}
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
      >
        <DialogContent
          finalFocus={() => (formOpen ? false : restoreFocus())}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
          showCloseButton={false}
          dir={locale === "ar" ? "rtl" : "ltr"}
        >
          <DialogHeader>
            <DialogTitle>{copy.inspect}</DialogTitle>
            <DialogDescription>
              {detail
                ? `${copy.revision} ${detail.revision} · ${copy.states[detail.state]}`
                : copy.loading}
            </DialogDescription>
          </DialogHeader>
          {detailLoading && !detail ? (
            <Spinner aria-label={copy.loading} />
          ) : detail ? (
            <>
              {detail.state === "draft" ? (
                <Badge variant="secondary">{copy.privateDraft}</Badge>
              ) : null}
              <p
                className="text-xs [overflow-wrap:anywhere] text-muted-foreground"
                dir="auto"
              >
                {detail.author.displayName} · {detail.source.title}
              </p>
              <ManagedOfferTerms terms={detail.terms} locale={locale} />
              {detail.state === "accepted" ? (
                <p role="status">{copy.acceptedNotice}</p>
              ) : null}
              {detail.unavailableReason ? (
                <p className="text-sm text-muted-foreground">
                  {copy.unavailable}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {detail.capabilities.map((action) => (
                  <Button
                    key={action}
                    disabled={Boolean(pending) || detailLoading}
                    variant={
                      action === "accept" || action === "send"
                        ? "default"
                        : "outline"
                    }
                    className="min-h-11"
                    onClick={() =>
                      action === "edit"
                        ? startForm(detail)
                        : setConfirm({ action, offer: detail })
                    }
                  >
                    {copy[action]}
                  </Button>
                ))}
                {detail.checkoutSessionId ? (
                  <Button
                    nativeButton={false}
                    render={
                      <Link
                        href={`/${locale}/dashboard/services/checkout/${detail.checkoutSessionId}`}
                      />
                    }
                  >
                    {copy.viewCheckout}
                  </Button>
                ) : null}
              </div>
            </>
          ) : (
            <div role="alert">
              <p>{copy.readError}</p>
              <Button variant="outline" onClick={refresh}>
                {copy.refresh}
              </Button>
            </div>
          )}
          {status}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              {copy.close}
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent
          finalFocus={() => (selected ? false : historyButton.current)}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
          showCloseButton={false}
          dir={locale === "ar" ? "rtl" : "ltr"}
        >
          <DialogHeader>
            <DialogTitle>{form?.offer ? copy.edit : copy.create}</DialogTitle>
            <DialogDescription>{copy.privateDraft}</DialogDescription>
          </DialogHeader>
          {status}
          {form ? (
            <ManagedOfferForm
              key={form.identity}
              offer={form.offer}
              memory={form.memory}
              onMemoryChange={(memory) =>
                setForm((previous) =>
                  previous ? { ...previous, memory } : null
                )
              }
              locale={locale}
              disabled={Boolean(pending)}
              onSave={save}
            />
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              {copy.close}
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirm(null)
        }}
      >
        <AlertDialogContent dir={locale === "ar" ? "rtl" : "ltr"}>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmText?.[0]}</AlertDialogTitle>
            <AlertDialogDescription>{confirmText?.[1]}</AlertDialogDescription>
          </AlertDialogHeader>
          {confirm ? (
            <p
              className="text-sm font-medium [overflow-wrap:anywhere]"
              dir="auto"
            >
              {confirm.offer.terms.title} ·{" "}
              <bdi>{offerAmount(confirm.offer.terms)}</bdi>
            </p>
          ) : null}
          {status}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(pending)}>
              {copy.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={Boolean(pending)}
              onClick={() => {
                if (confirm)
                  void perform({
                    action: confirm.action,
                    command: createPendingOfferCommand(
                      `/api/v1/service-offers/${confirm.offer.offerId}/${confirm.action}`,
                      {
                        expectedVersion: confirm.offer.version,
                        snapshotHash: confirm.offer.snapshotHash,
                      }
                    ),
                  })
              }}
            >
              {busy ? copy.saving : copy.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Context.Provider>
  )
}

export function ManagedOfferToolbar() {
  return React.useContext(Context)?.toolbar ?? null
}

function OfferSummary({
  offer,
  locale,
  onInspect,
}: {
  offer: ManagedOfferV1
  locale: Locale
  onInspect: () => void
}) {
  const copy = getManagedOfferCopy(locale)
  return (
    <Card
      size="sm"
      className="min-w-0 [overflow-wrap:anywhere]"
      data-managed-offer-id={offer.offerId}
    >
      <CardHeader>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{copy.states[offer.state]}</Badge>
          <span className="text-xs text-muted-foreground">
            {copy.revision} {offer.revision}
          </span>
        </div>
        <CardTitle dir="auto">{offer.terms.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="font-semibold" dir="ltr">
          {offerAmount(offer.terms)}
        </p>
        <p>
          {copy.workDays}: {offer.terms.estimatedWorkDays}
        </p>
        <p className="text-muted-foreground">
          {copy.expiry}:{" "}
          <time dateTime={offer.terms.expiresAt}>
            {offerDate(offer.terms.expiresAt, locale)}
          </time>
        </p>
        {offer.state === "draft" ? (
          <p className="text-muted-foreground">{copy.privateDraft}</p>
        ) : null}
        {offer.state === "accepted" ? <p>{copy.acceptedNotice}</p> : null}
      </CardContent>
      <CardFooter>
        <Button variant="outline" className="min-h-11" onClick={onInspect}>
          {copy.inspect}
        </Button>
      </CardFooter>
    </Card>
  )
}

export function ManagedOfferMessageCard({
  reference,
}: {
  reference: ManagedOfferMessageReferenceV1
}) {
  const context = React.useContext(Context)
  const [loaded, setLoaded] = React.useState<{
    key: string
    offer: ManagedOfferV1 | null
  } | null>(null)
  const referenceKey = `${reference.offerId}:${reference.revision}:${reference.snapshotHash}`
  const offer = loaded?.key === referenceKey ? loaded.offer : null
  const loading = loaded?.key !== referenceKey
  const [retry, setRetry] = React.useState(0)
  const load = context?.load,
    epoch = context?.epoch
  const refresh = context?.refresh
  React.useEffect(() => {
    let disposed = false
    if (!load) return
    void load(reference.offerId).then((value) => {
      if (disposed) return
      setLoaded({
        key: referenceKey,
        offer:
          value &&
          value.revision === reference.revision &&
          value.snapshotHash === reference.snapshotHash
            ? value
            : null,
      })
    })
    return () => {
      disposed = true
    }
  }, [
    load,
    epoch,
    reference.offerId,
    reference.revision,
    reference.snapshotHash,
    retry,
    referenceKey,
  ])
  React.useEffect(() => {
    if (!offer || offer.state !== "sent") return
    const remaining = new Date(offer.terms.expiresAt).getTime() - Date.now()
    if (remaining < 0) return
    const timer = window.setTimeout(
      () => {
        refresh?.()
      },
      Math.min(remaining + 100, 2147483647)
    )
    return () => window.clearTimeout(timer)
  }, [offer, refresh])
  if (!context) return null
  if (loading && !offer)
    return (
      <div className="flex items-center gap-2 py-2">
        <Spinner aria-hidden="true" />
        {context.copy.loading}
      </div>
    )
  if (!offer)
    return (
      <div className="space-y-2 text-xs">
        <p>{context.copy.readError}</p>
        <Button
          variant="outline"
          onClick={() => {
            setRetry((n) => n + 1)
            context.inspect(reference.offerId)
          }}
        >
          {context.copy.inspect}
        </Button>
      </div>
    )
  return (
    <OfferSummary
      offer={offer}
      locale={context.locale}
      onInspect={() => context.inspect(offer.offerId)}
    />
  )
}
