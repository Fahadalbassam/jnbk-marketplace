import "server-only"

import type { PhoneVerificationEvidence } from "@/lib/account/phone-verification/types"

export type PhoneVerificationEvidenceDocument = PhoneVerificationEvidence

export const PHONE_VERIFICATION_EVIDENCE_PROJECTION = {
  _id: 0,
  evidenceId: 1,
  challengeId: 1,
  ownerUserId: 1,
  purpose: 1,
  canonicalPhoneDigest: 1,
  phoneDigestVersion: 1,
  maskedPhone: 1,
  source: 1,
  credentialBinding: 1,
  status: 1,
  verifiedAt: 1,
  expiresAt: 1,
  supersededAt: 1,
  revokedAt: 1,
  providerReferenceDigest: 1,
  evidenceVersion: 1,
  purgeAfter: 1,
  version: 1,
} as const
