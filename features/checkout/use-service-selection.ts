"use client"
import * as React from "react"
import { useRouter } from "next/navigation"
import type { ServiceDetailViewModel } from "@/components/jnbk/marketplace/public-service-detail-model"
import {
  publicationSelectionSchema,
  type CheckoutPreparationV1,
} from "@/lib/contracts/services/managed-checkout-v2"
import {
  newCheckoutCommand,
  prepareCheckout,
  executeCheckoutCommand,
  restorePendingCheckout,
} from "./checkout-api-client"
import type { PendingOfferCommand } from "@/features/inbox/offers/offer-api-client"
import type { Locale } from "@/lib/i18n/locales"

export function useServiceSelection(
  source: NonNullable<ServiceDetailViewModel["selection"]>,
  access: string,
  locale: Locale
) {
  const router = useRouter(),
    storageKey = `jnbk.checkout.command.v1.${source.serviceId}`
  const [packageId, setPackageId] = React.useState(
    source.packages[0]?.packageId ?? ""
  )
  const [extraKeys, setExtraKeys] = React.useState<string[]>([])
  const [pending, setPending] = React.useState<PendingOfferCommand | null>(null)
  const [ready, setReady] = React.useState(false),
    [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null),
    [loaded, setLoaded] = React.useState<{
      selection: string
      value: CheckoutPreparationV1 | null
      error: string | null
    } | null>(null)
  const busyRef = React.useRef(false)
  const selection = publicationSelectionSchema.safeParse({
    serviceId: source.serviceId,
    sourceToken: source.sourceToken,
    packageId,
    extraKeys,
  })
  const serialized = selection.success ? JSON.stringify(selection.data) : ""
  React.useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      let restored: PendingOfferCommand | null = null
      try {
        restored = restorePendingCheckout(
          sessionStorage.getItem(storageKey),
          source.serviceId
        )
      } catch {
        /* Storage is optional until a command is created. */
      }
      if (restored) {
        setPending(restored)
        setError("WRITE_OUTCOME_UNCERTAIN")
        const body = JSON.parse(restored.body)
        setPackageId(body.packageId)
        setExtraKeys(body.extraKeys)
      }
      setReady(true)
    })
    return () => {
      active = false
    }
  }, [source.serviceId, storageKey])
  React.useEffect(() => {
    if (!serialized || access !== "eligible" || !ready || pending) return
    const controller = new AbortController()
    void prepareCheckout(JSON.parse(serialized), controller.signal).then(
      (result) => {
        if (!controller.signal.aborted)
          setLoaded({
            selection: serialized,
            value: result.ok ? result.value : null,
            error: result.ok ? null : result.code,
          })
      }
    )
    return () => controller.abort()
  }, [serialized, access, ready, pending])
  const current = loaded?.selection === serialized ? loaded : null
  const changePackage = (id: string) => {
    if (!pending && !busyRef.current) {
      setPackageId(id)
      setExtraKeys([])
      setError(null)
    }
  }
  const toggleExtra = (key: string, checked: boolean) => {
    if (!pending && !busyRef.current) {
      setExtraKeys((keys) =>
        checked
          ? [...new Set([...keys, key])].sort()
          : keys.filter((k) => k !== key)
      )
      setError(null)
    }
  }
  const submit = async () => {
    if (busyRef.current || !ready || access !== "eligible") return
    if (
      !pending &&
      (!selection.success ||
        current?.value?.availability !== "available" ||
        !current.value.terms)
    )
      return
    if (!pending && !selection.success) return
    const command =
      pending ?? (selection.success ? newCheckoutCommand(selection.data) : null)
    if (!command) return
    // Persist only bounded selection references/intent/key, before sending. If this
    // cannot be done, fail locally so reload cannot accidentally start a new command.
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(command))
    } catch {
      setError("UNAVAILABLE")
      return
    }
    busyRef.current = true
    setBusy(true)
    setPending(command)
    setError(null)
    const outcome = await executeCheckoutCommand(command)
    busyRef.current = false
    setBusy(false)
    if (!outcome.ok) {
      setError(outcome.uncertain ? "WRITE_OUTCOME_UNCERTAIN" : outcome.code)
      if (!outcome.uncertain) {
        setPending(null)
        try {
          sessionStorage.removeItem(storageKey)
        } catch {
          /* Retained failed reference is safe to retry. */
        }
      }
      return
    }
    if (!("sessionId" in outcome.value)) {
      setError("WRITE_OUTCOME_UNCERTAIN")
      return
    }
    // Retain the command through navigation/reload. Only the summary's explicit
    // new-selection action clears it; browser Back can recover this same intent.
    router.push(
      `/${locale}/dashboard/services/checkout/${outcome.value.sessionId}`
    )
  }
  return {
    packageId,
    extraKeys,
    pending,
    ready,
    busy,
    error: error ?? current?.error ?? null,
    preparation: current?.value ?? null,
    sizingTerms: loaded?.value?.terms ?? null,
    loading: ready && access === "eligible" && !pending && !current,
    changePackage,
    toggleExtra,
    submit,
    canCreate:
      ready &&
      !busy &&
      access === "eligible" &&
      !pending &&
      error !== "VERSION_CONFLICT" &&
      current?.value?.availability === "available" &&
      !!current.value.terms,
  }
}
