import "server-only"

import { randomUUID } from "node:crypto"

import type { Db, MongoClient } from "mongodb"

import type { PhoneVerificationApplicationDependencies } from "@/lib/account/phone-verification/application"
import { createAuthenticaPhoneOtpProvider } from "@/lib/account/phone-verification/authentica-provider"
import type { PhoneOtpProvider } from "@/lib/account/phone-verification/provider"
import {
  bindMongoPhoneVerificationTransactionRunner,
  createMongoPhoneVerificationAuthority,
} from "@/lib/account/phone-verification/mongo-authority"
import { createMongoPhoneVerificationLimiter } from "@/lib/account/phone-verification/rate-limit"
import type { PhoneCredentialBinding } from "@/lib/account/phone-verification/types"
import type { AppConfig } from "@/lib/config/schema"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { PhoneVerificationAuditRepository } from "@/lib/db/repositories/phone-verification-audit.repository"
import { PhoneVerificationChallengeRepository } from "@/lib/db/repositories/phone-verification-challenge.repository"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import type { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import type { UserRepository } from "@/lib/db/repositories/user.repository"
import {
  decryptFieldValue,
  encryptFieldValue,
  fingerprintFieldValueWithContext,
} from "@/lib/security/field-encryption"

const PHONE_DIGEST_CONTEXT = Object.freeze({
  domain: "account_phone_verification",
  digestVersion: 1,
})
const PHONE_PROVIDER_REFERENCE_CONTEXT = Object.freeze({
  domain: "account_phone_verification_provider_reference",
  digestVersion: 1,
})
const PHONE_WEB_SESSION_CONTEXT = Object.freeze({
  domain: "account_phone_verification_web_session",
  digestVersion: 1,
})

export type AccountPhoneVerificationRuntime = Readonly<{
  application: PhoneVerificationApplicationDependencies
  credentialBinding: PhoneCredentialBinding
}>

export type AccountPhoneVerificationRuntimeDependencies = Readonly<{
  /** Test/diagnostic provider leaf; production constructs Authentica by default. */
  provider?: PhoneOtpProvider
}>

/** Production runtime with one config-gated Authentica HTTP boundary. */
export function createAccountPhoneVerificationRuntime(
  input: Readonly<{
    client: MongoClient
    db: Db
    config: AppConfig
    repositoryContext: RepositoryContext
    webSessionRef: string
    users: Pick<UserRepository, "findByUserId">
    idempotency: Pick<
      UnsafeCommandIdempotencyRepository,
      "findByScope" | "claim" | "complete" | "markTerminal" | "markUncertain"
    >
  }>,
  dependencies: AccountPhoneVerificationRuntimeDependencies = {}
): AccountPhoneVerificationRuntime {
  const credentialBinding = Object.freeze({
    type: "WEB_SESSION" as const,
    referenceDigest: fingerprintFieldValueWithContext(
      input.webSessionRef,
      PHONE_WEB_SESSION_CONTEXT
    ),
  })
  const digest = (value: string) =>
    fingerprintFieldValueWithContext(value, PHONE_DIGEST_CONTEXT)
  const authority = createMongoPhoneVerificationAuthority(
    input.repositoryContext,
    {
      users: input.users,
      challenges: new PhoneVerificationChallengeRepository({ db: input.db }),
      evidence: new PhoneVerificationEvidenceRepository({ db: input.db }),
      idempotency: input.idempotency,
      audit: new PhoneVerificationAuditRepository({ db: input.db }),
      runTransaction: bindMongoPhoneVerificationTransactionRunner(input.client),
      credentialBinding,
      decrypt: decryptFieldValue,
      digest,
      createId: randomUUID,
    }
  )

  return Object.freeze({
    credentialBinding,
    application: Object.freeze({
      authority,
      provider:
        dependencies.provider ??
        createAuthenticaPhoneOtpProvider(input.config.authentica, {
          developmentDiagnosticsEnabled:
            input.config.runtime?.appEnv === "development",
        }),
      limiter: createMongoPhoneVerificationLimiter({
        db: input.db,
        keyMaterial: input.config.requestSecurity.rateLimitKeyMaterial,
      }),
      now: () => new Date(),
      createId: randomUUID,
      digest,
      encrypt: encryptFieldValue,
      digestProviderReference: (value: string) =>
        fingerprintFieldValueWithContext(
          value,
          PHONE_PROVIDER_REFERENCE_CONTEXT
        ),
    }),
  })
}
