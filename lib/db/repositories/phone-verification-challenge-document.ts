import "server-only"

import type { PhoneVerificationChallenge } from "@/lib/account/phone-verification/types"

export type PhoneVerificationChallengeDocument = PhoneVerificationChallenge

export const PHONE_VERIFICATION_CHALLENGE_PROJECTION = {
  _id: 0,
  challengeId: 1,
  ownerUserId: 1,
  purpose: 1,
  canonicalPhoneDigest: 1,
  phoneDigestVersion: 1,
  restrictedPhone: 1,
  maskedPhone: 1,
  channel: 1,
  credentialBinding: 1,
  status: 1,
  createdAt: 1,
  expiresAt: 1,
  resendAfter: 1,
  attemptCount: 1,
  maxAttempts: 1,
  verificationAttemptId: 1,
  consumedAt: 1,
  terminalAt: 1,
  supersededAt: 1,
  providerReferenceDigest: 1,
  purgeAfter: 1,
  version: 1,
} as const
