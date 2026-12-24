import "server-only"

import type {
  PhoneOtpProvider,
  PhoneOtpSendResult,
  PhoneOtpVerifyResult,
} from "@/lib/account/phone-verification/provider"

export type FakePhoneOtpProvider = PhoneOtpProvider &
  Readonly<{
    calls: {
      send: Array<Parameters<PhoneOtpProvider["sendOtp"]>[0]>
      verify: Array<
        Omit<Parameters<PhoneOtpProvider["verifyOtp"]>[0], "otp"> &
          Readonly<{ otpPresent: boolean }>
      >
    }
  }>

export function createFakePhoneOtpProvider(input: Readonly<{
  sendResults?: readonly PhoneOtpSendResult[]
  verifyResults?: readonly PhoneOtpVerifyResult[]
}> = {}): FakePhoneOtpProvider {
  const sendResults = [...(input.sendResults ?? [{ outcome: "accepted" as const }])]
  const verifyResults = [
    ...(input.verifyResults ?? [{ outcome: "verified" as const }]),
  ]
  const calls: FakePhoneOtpProvider["calls"] = { send: [], verify: [] }

  return Object.freeze({
    providerName: "fake-phone-otp",
    availability: "available",
    calls,
    async sendOtp(request) {
      calls.send.push(Object.freeze({ ...request }))
      return sendResults.shift() ?? { outcome: "ambiguous_result" }
    },
    async verifyOtp(request) {
      calls.verify.push(
        Object.freeze({
          challengeId: request.challengeId,
          canonicalPhone: request.canonicalPhone,
          purpose: request.purpose,
          otpPresent: request.otp.length > 0,
        })
      )
      return verifyResults.shift() ?? { outcome: "ambiguous_result" }
    },
  })
}
