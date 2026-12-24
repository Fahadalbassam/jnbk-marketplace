import "server-only"

import type { PhoneVerificationPurpose } from "@/lib/account/phone-verification/phone"
import type { PhoneVerificationChannel } from "@/lib/account/phone-verification/types"

export type AuthenticaResponseParseCategory =
  | "accepted"
  | "missing_discriminator"
  | "wrong_discriminator_type"
  | "contradictory_discriminator"
  | "unsupported_content_type"
  | "invalid_json"
  | "structure_limit"
  | "empty_body"
  | "response_url_mismatch"

/** Development-only sanitized provider response shape; never includes prose values. */
export type AuthenticaProviderDevelopmentDiagnostic = Readonly<{
  providerHttpStatus: number
  providerContentType: string | null
  topLevelFieldNames: readonly string[]
  topLevelFieldTypes: Readonly<Record<string, string>>
  successDiscriminatorName: string | null
  successDiscriminatorValue: boolean | null
  responseParseCategory: AuthenticaResponseParseCategory
}>

type PhoneOtpProtocolErrorResult = Readonly<{
  outcome: "provider_protocol_error"
  developmentDiagnostic?: AuthenticaProviderDevelopmentDiagnostic
}>

export type PhoneOtpSendResult =
  | Readonly<{ outcome: "accepted"; providerReference?: string }>
  | Readonly<{ outcome: "validation_rejected" }>
  | Readonly<{ outcome: "rate_limited"; retryAfterSeconds?: number }>
  | Readonly<{ outcome: "provider_unavailable" }>
  | Readonly<{ outcome: "provider_configuration_error" }>
  | PhoneOtpProtocolErrorResult
  | Readonly<{ outcome: "ambiguous_result" }>

export type PhoneOtpVerifyResult =
  | Readonly<{ outcome: "verified"; providerReference?: string }>
  | Readonly<{ outcome: "validation_rejected" }>
  | Readonly<{ outcome: "invalid_code" }>
  | Readonly<{ outcome: "expired" }>
  | Readonly<{ outcome: "rate_limited"; retryAfterSeconds?: number }>
  | Readonly<{ outcome: "provider_unavailable" }>
  | Readonly<{ outcome: "provider_configuration_error" }>
  | PhoneOtpProtocolErrorResult
  | Readonly<{ outcome: "ambiguous_result" }>

export type PhoneOtpProvider = Readonly<{
  providerName: string
  availability: "available" | "disabled" | "misconfigured"
  sendOtp(input: Readonly<{
    challengeId: string
    canonicalPhone: string
    channel: PhoneVerificationChannel
    purpose: PhoneVerificationPurpose
  }>): Promise<PhoneOtpSendResult>
  verifyOtp(input: Readonly<{
    challengeId: string
    canonicalPhone: string
    otp: string
    purpose: PhoneVerificationPurpose
  }>): Promise<PhoneOtpVerifyResult>
}>
