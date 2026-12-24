import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { usePhoneVerification } from "@/hooks/use-phone-verification"
import {
  ACCOUNT_PHONE_VERIFICATION_SEND_PATH,
  ACCOUNT_PHONE_VERIFICATION_STATUS_PATH,
  ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH,
} from "@/lib/account/phone-verification/browser"

vi.mock("@/lib/security/browser-csrf", () => ({
  getBrowserMutationCsrfHeader: vi.fn(async () =>
    Object.freeze({ "X-JNBK-CSRF": "csrf-token" })
  ),
}))

const MASKED = "+9665****1234"

type Envelope = Readonly<{
  status?: number
  data?: unknown
  error?: Readonly<{ code: string }>
  headers?: HeadersInit
  delayMs?: number
}>

let getQueue: Envelope[]
let sendQueue: Envelope[]
let verifyQueue: Envelope[]
let lastGet: Envelope
let fetchCalls: string[]

function json(item: Envelope): Response {
  const status = item.status ?? (item.error ? 422 : 200)
  const body = item.error
    ? { error: { code: item.error.code, message: "internal", requestId: "r" } }
    : { data: item.data }
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...item.headers },
  })
}

beforeEach(() => {
  getQueue = []
  sendQueue = []
  verifyQueue = []
  lastGet = { data: { status: "UNVERIFIED", canSend: true } }
  fetchCalls = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      fetchCalls.push(`${init?.method ?? "GET"} ${url}`)
      let item: Envelope
      if (url === ACCOUNT_PHONE_VERIFICATION_SEND_PATH) {
        item = sendQueue.shift() ?? {
          error: { code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE" },
          status: 503,
        }
      } else if (url === ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH) {
        item = verifyQueue.shift() ?? {
          error: { code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE" },
          status: 503,
        }
      } else if (url === ACCOUNT_PHONE_VERIFICATION_STATUS_PATH) {
        const next = getQueue.shift()
        if (next) lastGet = next
        item = lastGet
      } else {
        item = { error: { code: "REQUEST_INVALID" }, status: 400 }
      }
      if (item.delayMs) {
        await new Promise((resolve) => setTimeout(resolve, item.delayMs))
      }
      return json(item)
    })
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("usePhoneVerification", () => {
  it("loads canonical status", async () => {
    getQueue.push({
      data: {
        status: "VERIFIED",
        canSend: false,
        maskedPhone: MASKED,
      },
    })
    const { result } = renderHook(() => usePhoneVerification())
    await act(async () => {
      await result.current.loadStatus()
    })
    expect(result.current.status).toMatchObject({
      status: "VERIFIED",
      maskedPhone: MASKED,
    })
  })

  it("prevents duplicate in-flight SEND requests", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    sendQueue.push({
      delayMs: 40,
      data: {
        status: "PENDING",
        canSend: false,
        challengeId: "challenge_ok",
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 300,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    const { result } = renderHook(() => usePhoneVerification())
    await act(async () => {
      await result.current.loadStatus()
    })
    let first: Promise<"pending" | "verified" | false>
    let second: Promise<"pending" | "verified" | false>
    await act(async () => {
      first = result.current.sendCode("0512345678")
      second = result.current.sendCode("0512345678")
      await Promise.all([first, second])
    })
    expect(await first!).toBe("pending")
    expect(await second!).toBe(false)
    expect(
      fetchCalls.filter((call) => call.includes(ACCOUNT_PHONE_VERIFICATION_SEND_PATH))
    ).toHaveLength(1)
  })

  it("requires canonical GET VERIFIED after a successful VERIFY POST", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    sendQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        challengeId: "challenge_ok",
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 300,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    verifyQueue.push({
      data: { status: "VERIFIED", canSend: false, maskedPhone: MASKED },
    })
    const { result } = renderHook(() => usePhoneVerification())
    await act(async () => {
      await result.current.loadStatus()
      await result.current.sendCode("0512345678")
    })
    getQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 30,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    let verified = true
    await act(async () => {
      verified = await result.current.verifyCode("123456")
    })
    expect(verified).toBe(false)
    expect(result.current.error).toBe("provider_unavailable")
    expect(result.current.status?.status).not.toBe("VERIFIED")

    verifyQueue.push({
      data: { status: "VERIFIED", canSend: false, maskedPhone: MASKED },
    })
    getQueue.push({
      data: {
        status: "VERIFIED",
        canSend: false,
        maskedPhone: MASKED,
        verifiedAt: "2026-08-23T00:01:00.000Z",
      },
    })
    await act(async () => {
      verified = await result.current.verifyCode("123456")
    })
    expect(verified).toBe(true)
    expect(result.current.status?.status).toBe("VERIFIED")
    const verifyIndex = fetchCalls.findIndex((call) =>
      call.includes(ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH)
    )
    expect(
      fetchCalls
        .slice(verifyIndex)
        .some((call) => call.includes(ACCOUNT_PHONE_VERIFICATION_STATUS_PATH))
    ).toBe(true)
  })

  it("does not SEND while GET says canSend is false", async () => {
    getQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 90,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    const { result } = renderHook(() => usePhoneVerification())
    await act(async () => {
      await result.current.loadStatus()
      await result.current.sendCode("0512345678")
    })
    expect(
      fetchCalls.filter((call) => call.includes(ACCOUNT_PHONE_VERIFICATION_SEND_PATH))
    ).toHaveLength(0)
    expect(result.current.canSend).toBe(false)
  })

  it("maps SEND rate-limit and expired VERIFY without exposing provider text", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    sendQueue.push({
      error: { code: "PHONE_VERIFICATION_RATE_LIMITED" },
      status: 429,
      headers: { "Retry-After": "20" },
    })
    const { result } = renderHook(() => usePhoneVerification())
    await act(async () => {
      await result.current.loadStatus()
      await result.current.sendCode("0512345678")
    })
    expect(result.current.error).toBe("rate_limited")
    expect(result.current.retryAfterSeconds).toBe(20)

    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    sendQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        challengeId: "challenge_ok",
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 300,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    verifyQueue.push({
      error: { code: "PHONE_VERIFICATION_EXPIRED" },
      status: 409,
    })
    await act(async () => {
      await result.current.sendCode("0512345678")
      await result.current.verifyCode("123456")
    })
    expect(result.current.error).toBe("expired")
    expect(result.current.challengeId).toBeNull()
  })

  it("clears ephemeral challenge state", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    sendQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        challengeId: "challenge_ok",
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 300,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    const { result } = renderHook(() => usePhoneVerification())
    await act(async () => {
      await result.current.loadStatus()
      await result.current.sendCode("0512345678")
    })
    expect(result.current.challengeId).toBe("challenge_ok")
    act(() => {
      result.current.clearError()
    })
    expect(result.current.challengeId).toBe("challenge_ok")
    act(() => {
      result.current.clearEphemeral()
    })
    expect(result.current.challengeId).toBeNull()
  })

  it("keeps an in-memory challenge across PENDING GET and drops it when GET is not PENDING", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    sendQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        challengeId: "challenge_ok",
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 300,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    const { result } = renderHook(() => usePhoneVerification())
    await act(async () => {
      await result.current.loadStatus()
      await result.current.sendCode("0512345678")
    })
    getQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 240,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    await act(async () => {
      await result.current.loadStatus({ silent: true })
    })
    expect(result.current.challengeId).toBe("challenge_ok")
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    await act(async () => {
      await result.current.loadStatus({ silent: true })
    })
    expect(result.current.challengeId).toBeNull()
  })
})
