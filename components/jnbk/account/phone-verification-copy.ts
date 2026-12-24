import type { Dictionary } from "@/lib/i18n/dictionary"
import type { PhoneVerificationUserError } from "@/lib/account/phone-verification/browser"

/**
 * Localized copy for account phone verification Settings + dialog.
 *
 * Lives outside `"use client"` so the security page can select it on the
 * server. Presentation only — never grants phone-verification authority.
 */
export type PhoneVerificationCopyKey = Extract<
  keyof Dictionary,
  `accountPhone${string}`
>

export type PhoneVerificationCopy = Readonly<
  Pick<Dictionary, PhoneVerificationCopyKey>
>

const COPY_KEY_PREFIX = "accountPhone"

export function selectPhoneVerificationCopy(
  dictionary: Dictionary
): PhoneVerificationCopy {
  const entries: [string, string][] = []
  for (const [key, value] of Object.entries(dictionary)) {
    if (key.startsWith(COPY_KEY_PREFIX)) entries.push([key, value])
  }
  return Object.freeze(Object.fromEntries(entries)) as PhoneVerificationCopy
}

export function phoneVerificationErrorCopy(
  copy: PhoneVerificationCopy,
  error: PhoneVerificationUserError
): string {
  switch (error) {
    case "invalid_code":
      return copy.accountPhoneErrorInvalidCode
    case "expired":
      return copy.accountPhoneErrorExpired
    case "rate_limited":
      return copy.accountPhoneErrorRateLimited
    case "validation":
      return copy.accountPhoneErrorValidation
    case "status_unavailable":
      return copy.accountPhoneStatusError
    case "provider_unavailable":
      return copy.accountPhoneErrorProviderUnavailable
  }
}

export function fillPhoneCopyTemplate(
  template: string,
  values: Readonly<Record<string, string>>
): string {
  return template.replace(/\{(\w+)\}/gu, (match, key: string) => {
    return Object.hasOwn(values, key) ? values[key]! : match
  })
}
