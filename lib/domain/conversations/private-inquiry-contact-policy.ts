import {
  createContactContentPolicy,
  type ContactContentPolicy,
} from "@/lib/domain/services/gigs/contact-policy"
import { validatePrivateInquiryPaymentDiversion } from "@/lib/domain/conversations/private-inquiry-payment-diversion"
import type { ServiceGigValidationIssue } from "@/lib/domain/services/gigs/issues"

/** OD-047 B1 private inquiry: deliberate contact allowed; payment diversion blocked. */
export const PRIVATE_INQUIRY_B1_CONTACT_POLICY: ContactContentPolicy =
  createContactContentPolicy(
    Object.freeze({
      version: "private-inquiry-b1-v1",
      approval: "approved",
      maximumScannedCodePoints: 8_000,
      blockPhone: false,
      blockEmail: false,
      blockUrls: false,
      blockSocialHandles: false,
      blockMessagingHandles: false,
      blockPaymentRedirects: true,
    })
  )

export const PRIVATE_INQUIRY_CONTACT_POLICIES: readonly ContactContentPolicy[] =
  Object.freeze([PRIVATE_INQUIRY_B1_CONTACT_POLICY])

export function findPrivateInquiryContactPolicy(
  version: string
): ContactContentPolicy | null {
  return (
    PRIVATE_INQUIRY_CONTACT_POLICIES.find(
      (policy) => policy.version === version
    ) ?? null
  )
}

export function validatePrivateInquiryMessageBody(
  body: string,
  environment: "production" | "development" | "test"
): readonly ServiceGigValidationIssue[] {
  void environment
  return validatePrivateInquiryPaymentDiversion(body)
}
