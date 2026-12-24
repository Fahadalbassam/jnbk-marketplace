import { readFileSync } from "node:fs"

import { useState } from "react"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AccountPhoneVerificationSection } from "@/components/jnbk/account/account-phone-verification-section"
import { PhoneVerificationDialog } from "@/components/jnbk/account/phone-verification-dialog"
import {
  selectPhoneVerificationCopy,
  type PhoneVerificationCopy,
} from "@/components/jnbk/account/phone-verification-copy"
import { usePhoneVerification } from "@/hooks/use-phone-verification"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import type { Locale } from "@/lib/i18n/locales"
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

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

const MASKED = "+9665****1234"
const FULL = "+966512345678"
const CONTINUE = /continue verification/i

type Envelope = Readonly<{
  status?: number
  data?: unknown
  error?: Readonly<{ code: string; message?: string }>
  headers?: HeadersInit
  /** Holds the response until this settles, so a request stays in flight. */
  heldUntil?: Promise<void>
}>

let getQueue: Envelope[]
let sendQueue: Envelope[]
let verifyQueue: Envelope[]
let lastGet: Envelope
let fetchCalls: Array<Readonly<{ url: string; method: string; body?: string }>>

function envelopeResponse(item: Envelope): Response {
  const status = item.status ?? (item.error ? 422 : 200)
  const body = item.error
    ? {
        error: {
          code: item.error.code,
          message: item.error.message ?? "internal",
          requestId: "req_1",
        },
      }
    : { data: item.data }
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...item.headers,
    },
  })
}

function take(queue: Envelope[], fallback: Envelope): Envelope {
  return queue.shift() ?? fallback
}

function takeGet(): Envelope {
  const next = getQueue.shift()
  if (next) lastGet = next
  return lastGet
}

beforeEach(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverMock)
  document.elementFromPoint = () => null
  getQueue = []
  sendQueue = []
  verifyQueue = []
  lastGet = { data: { status: "UNVERIFIED", canSend: true } }
  fetchCalls = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      fetchCalls.push({
        url,
        method: (init?.method ?? "GET").toUpperCase(),
        body: typeof init?.body === "string" ? init.body : undefined,
      })
      const item =
        url === ACCOUNT_PHONE_VERIFICATION_SEND_PATH
          ? take(sendQueue, {
              error: { code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE" },
              status: 503,
            })
          : url === ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH
            ? take(verifyQueue, {
                error: { code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE" },
                status: 503,
              })
            : url === ACCOUNT_PHONE_VERIFICATION_STATUS_PATH
              ? takeGet()
              : { error: { code: "REQUEST_INVALID" }, status: 400 }
      if (item.heldUntil) await item.heldUntil
      return envelopeResponse(item)
    })
  )
})

afterEach(async () => {
  document.documentElement.dir = "ltr"
  // input-otp schedules mirror-selection timers; flush before teardown.
  await new Promise((resolve) => setTimeout(resolve, 50))
  vi.unstubAllGlobals()
})

async function fillOtp(value: string) {
  const input = await waitFor(() => {
    const node =
      document.querySelector<HTMLInputElement>("[data-input-otp]") ??
      document.querySelector<HTMLInputElement>(
        "input[autocomplete='one-time-code']"
      ) ??
      document.querySelector<HTMLInputElement>(
        "[data-input-otp-container] input"
      )
    expect(node).not.toBeNull()
    return node as HTMLInputElement
  })
  input.focus()
  await userEvent.clear(input)
  await userEvent.type(input, value, { delay: null })
  return input
}

async function renderSection(locale: Locale = "en") {
  const dictionary = await getDictionary(locale)
  const copy = selectPhoneVerificationCopy(dictionary)
  const view = render(
    <div dir={locale === "ar" ? "rtl" : "ltr"}>
      <AccountPhoneVerificationSection locale={locale} copy={copy} />
    </div>
  )
  return { ...view, copy, dictionary }
}

function DialogHarness({
  copy,
  open,
  onVerified,
  onOpenChange,
}: {
  copy: PhoneVerificationCopy
  open: boolean
  onVerified?: () => void
  onOpenChange?: (open: boolean) => void
}) {
  const controller = usePhoneVerification()
  return (
    <PhoneVerificationDialog
      open={open}
      onOpenChange={onOpenChange ?? (() => undefined)}
      reason="account_security"
      copy={copy}
      controller={controller}
      onVerified={onVerified}
    />
  )
}

describe("P1.1 Settings phone section", () => {
  it("shows unverified state and opens the shared dialog", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    const { copy } = await renderSection("en")
    expect(
      await screen.findByText(copy.accountPhoneNotVerified)
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: copy.accountPhoneVerifyAction })
    ).toBeInTheDocument()
    expect(screen.queryByText(CONTINUE)).not.toBeInTheDocument()
    expect(screen.queryByText(/change phone/i)).not.toBeInTheDocument()

    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneVerifyAction })
    )
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAttribute("data-verification-reason", "account_security")
    expect(dialog).toHaveAttribute("data-slot", "dialog-content")
    expect(
      screen.getByPlaceholderText(copy.accountPhoneFieldPlaceholder)
    ).toHaveAttribute("type", "tel")
  })

  it("shows pending state from the real GET contract without resume", async () => {
    getQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 90,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    const { copy } = await renderSection("en")
    expect(await screen.findByText(MASKED)).toBeInTheDocument()
    expect(screen.getByText(copy.accountPhonePending)).toBeInTheDocument()
    expect(screen.getByText(/Try again in 90 seconds/)).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: copy.accountPhoneVerifyAction })
    ).not.toBeInTheDocument()
    expect(screen.queryByText(CONTINUE)).not.toBeInTheDocument()
    expect(screen.queryByText(FULL)).not.toBeInTheDocument()
  })

  it("shows verified masked phone, badge, optional date, and no change action", async () => {
    getQueue.push({
      data: {
        status: "VERIFIED",
        canSend: false,
        maskedPhone: MASKED,
        verifiedAt: "2026-08-22T10:00:00.000Z",
      },
    })
    const { copy } = await renderSection("en")
    expect(await screen.findByText(MASKED)).toBeInTheDocument()
    expect(screen.getByText(copy.accountPhoneVerified)).toBeInTheDocument()
    expect(screen.queryByText(FULL)).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /change/i })).not.toBeInTheDocument()
    expect(screen.queryByText(copy.accountPhoneVerifyAction)).not.toBeInTheDocument()
    expect(document.body.textContent).toMatch(/Verified /)
  })

  it("does not expose a full phone when the payload is unsafe", async () => {
    getQueue.push({
      data: {
        status: "VERIFIED",
        canSend: false,
        maskedPhone: FULL,
      },
    })
    await renderSection("en")
    await waitFor(() => {
      expect(screen.queryByText(FULL)).not.toBeInTheDocument()
    })
  })

  it("renders Arabic copy in RTL", async () => {
    document.documentElement.dir = "rtl"
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    const { copy } = await renderSection("ar")
    expect(
      await screen.findByText(copy.accountPhoneNotVerified)
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: copy.accountPhoneVerifyAction })
    ).toBeInTheDocument()
    expect(screen.getByText(copy.accountPhoneNotVerified).closest("div[dir='rtl']")).toBeTruthy()
  })
})

describe("P1.1 phone verification dialog", () => {
  it("loads status, supports SEND, Input OTP, invalid OTP, and canonical GET before success", async () => {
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
      error: { code: "PHONE_VERIFICATION_INVALID_CODE" },
      status: 422,
    })

    const onVerified = vi.fn()
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    render(<DialogHarness copy={copy} open onVerified={onVerified} />)

    const phone = await screen.findByPlaceholderText(
      copy.accountPhoneFieldPlaceholder
    )
    expect(phone).toHaveAttribute("inputmode", "tel")
    expect(phone).toHaveAttribute("autocomplete", "tel")
    await userEvent.type(phone, "0512345678")
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneSend })
    )

    await waitFor(() => {
      expect(
        document.querySelector("[data-slot='input-otp-group']")
      ).not.toBeNull()
    })
    expect(onVerified).not.toHaveBeenCalled()
    expect(fetchCalls.some((call) => call.url.includes("authentica"))).toBe(
      false
    )

    const verifyButton = await screen.findByRole("button", {
      name: copy.accountPhoneVerify,
    })
    expect(verifyButton).toBeDisabled()
    await fillOtp("123456")
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: copy.accountPhoneVerify })
      ).not.toBeDisabled()
    })
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneVerify })
    )
    expect(
      await screen.findByText(copy.accountPhoneErrorInvalidCode)
    ).toBeInTheDocument()
    expect(onVerified).not.toHaveBeenCalled()
    expect(
      fetchCalls.filter((call) => call.url === ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH)
        .length
    ).toBeGreaterThanOrEqual(1)
  })

  it("calls onVerified only after canonical GET returns VERIFIED", async () => {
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
      data: {
        status: "VERIFIED",
        canSend: false,
        maskedPhone: MASKED,
      },
    })

    const onVerified = vi.fn()
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    render(<DialogHarness copy={copy} open onVerified={onVerified} />)

    const phone = await screen.findByPlaceholderText(
      copy.accountPhoneFieldPlaceholder
    )
    await userEvent.type(phone, "0512345678")
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneSend })
    )
    await waitFor(() => {
      expect(
        document.querySelector("[data-slot='input-otp-group']")
      ).not.toBeNull()
    })
    getQueue.push({
      data: {
        status: "VERIFIED",
        canSend: false,
        maskedPhone: MASKED,
        verifiedAt: "2026-08-23T00:01:00.000Z",
      },
    })
    await fillOtp("654321")
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneVerify })
    )
    await waitFor(() => {
      expect(onVerified).toHaveBeenCalledTimes(1)
    })
    const verifyIndex = fetchCalls.findIndex(
      (call) => call.url === ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH
    )
    const getAfterVerify = fetchCalls
      .slice(verifyIndex)
      .filter((call) => call.url === ACCOUNT_PHONE_VERIFICATION_STATUS_PATH)
    expect(getAfterVerify.length).toBeGreaterThanOrEqual(1)
    expect(
      fetchCalls.some((call) =>
        /publish|checkout|payment|listing|\/services/i.test(call.url)
      )
    ).toBe(false)
  })

  it("does not call onVerified when POST verify succeeds but GET is not VERIFIED", async () => {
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

    const onVerified = vi.fn()
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    render(<DialogHarness copy={copy} open onVerified={onVerified} />)
    const phone = await screen.findByPlaceholderText(
      copy.accountPhoneFieldPlaceholder
    )
    await userEvent.type(phone, "0512345678")
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneSend })
    )
    await waitFor(() => {
      expect(
        document.querySelector("[data-slot='input-otp-group']")
      ).not.toBeNull()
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
    await fillOtp("654321")
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneVerify })
    )
    expect(
      await screen.findByText(copy.accountPhoneErrorProviderUnavailable)
    ).toBeInTheDocument()
    expect(onVerified).not.toHaveBeenCalled()
  })

  it("shows already-verified state without sending another OTP", async () => {
    getQueue.push({
      data: {
        status: "VERIFIED",
        canSend: false,
        maskedPhone: MASKED,
      },
    })
    const onVerified = vi.fn()
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    render(<DialogHarness copy={copy} open onVerified={onVerified} />)
    expect(
      await screen.findByRole("heading", {
        name: copy.accountPhoneDialogVerifiedTitle,
      })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: copy.accountPhoneSend })
    ).not.toBeInTheDocument()
    expect(onVerified).not.toHaveBeenCalled()
    expect(
      fetchCalls.some((call) => call.url === ACCOUNT_PHONE_VERIFICATION_SEND_PATH)
    ).toBe(false)
  })

  it("maps SEND failures and prevents duplicate in-flight clicks", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    // A fixed delay would let the first request finish before the second click
    // on a busy machine, and that click would then be a legitimate new send.
    let releaseSend = () => {}
    const heldUntil = new Promise<void>((resolve) => {
      releaseSend = resolve
    })
    sendQueue.push({
      error: { code: "PHONE_VERIFICATION_RATE_LIMITED" },
      status: 429,
      headers: { "Retry-After": "30" },
      heldUntil,
    })
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    render(<DialogHarness copy={copy} open />)
    const phone = await screen.findByPlaceholderText(
      copy.accountPhoneFieldPlaceholder
    )
    await userEvent.type(phone, "0512345678")
    const send = await screen.findByRole("button", { name: copy.accountPhoneSend })
    await userEvent.click(send)
    await userEvent.click(send)
    releaseSend()
    expect(
      await screen.findByText(copy.accountPhoneErrorRateLimited)
    ).toBeInTheDocument()
    expect(
      fetchCalls.filter((call) => call.url === ACCOUNT_PHONE_VERIFICATION_SEND_PATH)
    ).toHaveLength(1)
  })

  it("maps SEND validation and provider-unavailable copy without raw diagnostics", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    render(<DialogHarness copy={copy} open />)
    const phone = await screen.findByPlaceholderText(
      copy.accountPhoneFieldPlaceholder
    )
    await userEvent.type(phone, "123")
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneSend })
    )
    expect(
      await screen.findByText(copy.accountPhoneErrorValidation)
    ).toBeInTheDocument()
    expect(screen.queryByText(/Authentica/)).not.toBeInTheDocument()
    expect(screen.queryByText("PHONE_INVALID")).not.toBeInTheDocument()

    await userEvent.clear(phone)
    await userEvent.type(phone, "0512345678")
    sendQueue.push({
      error: {
        code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE",
        message: "provider timeout",
      },
      status: 503,
    })
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneSend })
    )
    expect(
      await screen.findByText(copy.accountPhoneErrorProviderUnavailable)
    ).toBeInTheDocument()
    expect(screen.queryByText(/provider timeout/)).not.toBeInTheDocument()
  })

  it("gates resend on server canSend and does not persist OTP or phone", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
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
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    const { unmount } = render(<DialogHarness copy={copy} open />)
    const phone = await screen.findByPlaceholderText(
      copy.accountPhoneFieldPlaceholder
    )
    await userEvent.type(phone, "0512345678")
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneSend })
    )
    await waitFor(() => {
      expect(
        document.querySelector("[data-slot='input-otp-group']")
      ).not.toBeNull()
    })
    expect(
      screen.queryByRole("button", { name: copy.accountPhoneResend })
    ).not.toBeInTheDocument()
    expect(window.location.search).not.toContain("0512345678")
    expect(window.location.href).not.toContain("0512345678")
    unmount()
  })

  it("closes the dialog without leaving OTP in the document", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    function CloseHarness() {
      const controller = usePhoneVerification()
      const [open, setOpen] = useState(true)
      return (
        <PhoneVerificationDialog
          open={open}
          onOpenChange={setOpen}
          reason="account_security"
          copy={copy}
          controller={controller}
        />
      )
    }
    render(<CloseHarness />)
    expect(
      await screen.findByRole("dialog", { name: copy.accountPhoneDialogTitle })
    ).toBeInTheDocument()
    await userEvent.click(
      screen.getAllByRole("button", { name: copy.accountPhoneDialogClose })[0]
    )
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
    expect(document.querySelector("[data-slot='input-otp']")).toBeNull()
  })

  it("reopens the in-memory OTP challenge after close without persisting it", async () => {
    getQueue.push({ data: { status: "UNVERIFIED", canSend: true } })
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
    const dictionary = await getDictionary("en")
    const copy = selectPhoneVerificationCopy(dictionary)
    function ResumeHarness() {
      const controller = usePhoneVerification()
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen
          </button>
          <PhoneVerificationDialog
            open={open}
            onOpenChange={setOpen}
            reason="account_security"
            copy={copy}
            controller={controller}
          />
        </>
      )
    }
    render(<ResumeHarness />)
    const phone = await screen.findByPlaceholderText(
      copy.accountPhoneFieldPlaceholder
    )
    await userEvent.type(phone, "0512345678")
    await userEvent.click(
      screen.getByRole("button", { name: copy.accountPhoneSend })
    )
    await waitFor(() => {
      expect(
        document.querySelector("[data-slot='input-otp-group']")
      ).not.toBeNull()
    })
    await userEvent.click(
      screen.getAllByRole("button", { name: copy.accountPhoneDialogClose })[0]
    )
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
    expect(document.querySelector("[data-input-otp]")).toBeNull()
    getQueue.push({
      data: {
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 300,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      },
    })
    await userEvent.click(screen.getByRole("button", { name: "Reopen" }))
    await waitFor(() => {
      expect(
        document.querySelector("[data-slot='input-otp-group']")
      ).not.toBeNull()
    })
    const otpAfterReopen =
      document.querySelector<HTMLInputElement>("[data-input-otp]")
    expect(otpAfterReopen?.value ?? "").toBe("")
    expect(window.location.search).not.toContain("challenge")
    expect(window.location.href).not.toContain("challenge_ok")
  })
})

describe("P1.1 source invariants", () => {
  it("uses shadcn primitives and does not persist secrets or wire future domains", () => {
    const dialog = readFileSync(
      "components/jnbk/account/phone-verification-dialog.tsx",
      "utf8"
    )
    const hook = readFileSync("hooks/use-phone-verification.ts", "utf8")
    const section = readFileSync(
      "components/jnbk/account/account-phone-verification-section.tsx",
      "utf8"
    )
    const browser = readFileSync(
      "lib/account/phone-verification/browser.ts",
      "utf8"
    )
    expect(dialog).toContain('@/components/ui/dialog')
    expect(dialog).toContain('@/components/ui/field')
    expect(dialog).toContain('@/components/ui/input')
    expect(dialog).toContain('@/components/ui/input-otp')
    expect(dialog).toContain('@/components/ui/button')
    expect(dialog).toContain('@/components/ui/alert')
    expect(dialog).toContain('@/components/ui/spinner')
    expect(section).toContain('@/components/ui/badge')
    expect(dialog).not.toContain("localStorage")
    expect(hook).not.toContain("localStorage")
    expect(section).not.toContain("localStorage")
    expect(browser).not.toContain("localStorage")
    expect(dialog).not.toContain("sessionStorage")
    expect(hook).not.toContain("sessionStorage")
    expect(section).not.toContain("sessionStorage")
    expect(dialog).not.toContain("/api/v1/account/services")
    expect(hook).not.toContain("/api/v1/account/services")
    expect(section).not.toContain("/api/v1/account/services")
    expect(section).toContain('reason="account_security"')
    expect(section).not.toContain('reason="service_publication"')
    expect(section).not.toContain('reason="listing_publication"')
    expect(section).not.toContain('reason="checkout"')
  })
})
