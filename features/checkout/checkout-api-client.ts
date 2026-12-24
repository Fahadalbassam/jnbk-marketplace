import { z } from "zod"
import {
  checkoutCommandResultSchema,
  checkoutPreparationSchema,
  managedCheckoutV2Schema,
  createCheckoutRequestSchema,
  type PublicationSelectionV1,
} from "@/lib/contracts/services/managed-checkout-v2"
import {
  managedOfferCommandResultV1Schema,
  offerActionRequestSchema,
} from "@/lib/contracts/services/managed-offer-v1"
import {
  read,
  parseResponse,
  type PendingOfferCommand,
  type OfferApiResult,
} from "@/features/inbox/offers/offer-api-client"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"
const resultSchema = z.union([
  checkoutCommandResultSchema,
  managedOfferCommandResultV1Schema,
])
export function readSharedCheckout(id: string, signal?: AbortSignal) {
  return read(
    `/api/v1/checkout-sessions/${encodeURIComponent(id)}?representation=2`,
    managedCheckoutV2Schema,
    signal
  )
}
export function prepareCheckout(
  selection: PublicationSelectionV1,
  signal?: AbortSignal
) {
  const q = new URLSearchParams({
    sourceToken: selection.sourceToken,
    packageId: selection.packageId,
  })
  selection.extraKeys.forEach((key) => q.append("extraKey", key))
  return read(
    `/api/v1/services/${selection.serviceId}/checkout-selection?${q}`,
    checkoutPreparationSchema,
    signal
  )
}
export function newCheckoutCommand(
  selection: PublicationSelectionV1
): PendingOfferCommand {
  return Object.freeze({
    path: "/api/v1/checkout-sessions",
    idempotencyKey: crypto.randomUUID(),
    body: JSON.stringify(
      createCheckoutRequestSchema.parse({
        ...selection,
        intentId: crypto.randomUUID(),
      })
    ),
  })
}
export async function executeCheckoutCommand(
  command: PendingOfferCommand
): Promise<OfferApiResult<z.infer<typeof resultSchema>>> {
  if (
    !/^\/api\/v1\/checkout-sessions(?:\/[a-f0-9-]+\/cancel)?$/u.test(
      command.path
    )
  )
    return { ok: false, code: "VALIDATION_FAILED", uncertain: false }
  try {
    const signal = AbortSignal.timeout(15000),
      csrf = await getBrowserMutationCsrfHeader(signal)
    return await parseResponse(
      await fetch(command.path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        signal,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Idempotency-Key": command.idempotencyKey,
          ...csrf,
        },
        body: command.body,
      }),
      resultSchema,
      true
    )
  } catch {
    return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN", uncertain: true }
  }
}
const pendingSchema = z
  .object({
    path: z.literal("/api/v1/checkout-sessions"),
    idempotencyKey: z.uuid(),
    body: z.string().max(8000),
  })
  .strict()
export function restorePendingCheckout(
  raw: string | null,
  serviceId: string
): PendingOfferCommand | null {
  try {
    if (!raw || raw.length > 10000) return null
    const pending = pendingSchema.parse(JSON.parse(raw)),
      selection = createCheckoutRequestSchema.parse(JSON.parse(pending.body))
    return selection.serviceId === serviceId ? Object.freeze(pending) : null
  } catch {
    return null
  }
}
export function restorePendingCheckoutCancellation(
  raw: string | null,
  sessionId: string
): PendingOfferCommand | null {
  try {
    if (!raw || raw.length > 10000) return null
    const pending = pendingSchema
      .extend({
        path: z.literal(`/api/v1/checkout-sessions/${sessionId}/cancel`),
      })
      .parse(JSON.parse(raw))
    offerActionRequestSchema.parse(JSON.parse(pending.body))
    return Object.freeze(pending)
  } catch {
    return null
  }
}
