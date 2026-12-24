import type { z } from "zod"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"
import {
  managedOfferCommandResultV1Schema,
  managedOfferPageV1Schema,
  managedOfferV1Schema,
  managedCheckoutV1Schema,
  type ManagedOfferCommandResultV1,
} from "@/lib/contracts/services/managed-offer-v1"

export type OfferApiResult<T> =
  { ok: true; value: T } | { ok: false; code: string; uncertain: boolean }
export type PendingOfferCommand = Readonly<{
  path: string
  idempotencyKey: string
  body: string
}>
export function createPendingOfferCommand(
  path: string,
  body: unknown
): PendingOfferCommand {
  if (
    !/^\/api\/v1\/(?:conversations\/[a-f0-9-]+\/offers|service-offers\/[a-f0-9-]+\/(?:edit|send|withdraw|revise|decline|accept)|checkout-sessions\/[a-f0-9-]+\/cancel)$/u.test(
      path
    )
  )
    throw new TypeError("Invalid offer command path")
  return Object.freeze({
    path,
    idempotencyKey: crypto.randomUUID(),
    body: JSON.stringify(body),
  })
}
export async function parseResponse<T>(
  response: Response,
  schema: z.ZodType<T>,
  mutation: boolean
): Promise<OfferApiResult<T>> {
  let payload: { data?: unknown; error?: { code?: unknown } }
  try {
    payload = await response.json()
  } catch {
    return { ok: false, code: "UNAVAILABLE", uncertain: mutation }
  }
  if (!response.ok || !payload || typeof payload !== "object") {
    const code =
      typeof payload?.error?.code === "string"
        ? payload.error.code
        : "UNAVAILABLE"
    return {
      ok: false,
      code,
      uncertain:
        mutation &&
        (code === "WRITE_OUTCOME_UNCERTAIN" ||
          (response.status >= 500 && code !== "FEATURE_UNAVAILABLE")),
    }
  }
  const parsed = schema.safeParse(payload.data)
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, code: "UNAVAILABLE", uncertain: mutation }
}
export async function read<T>(
  path: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal
): Promise<OfferApiResult<T>> {
  try {
    return await parseResponse(
      await fetch(path, {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
          : AbortSignal.timeout(15000),
      }),
      schema,
      false
    )
  } catch {
    return { ok: false, code: "UNAVAILABLE", uncertain: false }
  }
}
export function readOffer(id: string, signal?: AbortSignal) {
  return read(
    `/api/v1/service-offers/${encodeURIComponent(id)}`,
    managedOfferV1Schema,
    signal
  )
}
export function readOfferHistory(
  id: string,
  cursor: string | null = null,
  signal?: AbortSignal
) {
  return read(
    `/api/v1/conversations/${encodeURIComponent(id)}/offers${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    managedOfferPageV1Schema,
    signal
  )
}
export function readCheckout(id: string, signal?: AbortSignal) {
  return read(
    `/api/v1/checkout-sessions/${encodeURIComponent(id)}`,
    managedCheckoutV1Schema,
    signal
  )
}
export async function executeOfferCommand(
  command: PendingOfferCommand
): Promise<OfferApiResult<ManagedOfferCommandResultV1>> {
  try {
    const signal = AbortSignal.timeout(15000),
      csrf = await getBrowserMutationCsrfHeader(signal)
    const response = await fetch(command.path, {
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
    })
    return await parseResponse(
      response,
      managedOfferCommandResultV1Schema,
      true
    )
  } catch {
    return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN", uncertain: true }
  }
}
