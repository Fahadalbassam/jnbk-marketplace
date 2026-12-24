import "server-only"

import { createHash, randomBytes, randomUUID } from "node:crypto"
import { createInterface } from "node:readline/promises"

import type { Db, MongoClient } from "mongodb"

import {
  loadAccountPhoneVerificationStatus,
  startPhoneVerification,
  verifyPhoneVerification,
  type LoadAccountPhoneVerificationStatusResult,
  type PhoneVerificationApplicationDependencies,
  type PhoneVerificationCommandContext,
  type StartPhoneVerificationResult,
  type VerifyPhoneVerificationResult,
} from "@/lib/account/phone-verification/application"
import {
  ACCOUNT_PRIMARY_PHONE_PURPOSE,
  maskSaudiAccountPhone,
  normalizeSaudiAccountPhone,
  phoneDigestInput,
} from "@/lib/account/phone-verification/phone"
import type { PhoneOtpProvider } from "@/lib/account/phone-verification/provider"
import { createAccountPhoneVerificationRuntime } from "@/lib/account/phone-verification/runtime"
import type { PhoneCredentialBinding } from "@/lib/account/phone-verification/types"
import {
  isValidPhoneVerificationChallenge,
  isValidPhoneVerificationEvidence,
} from "@/lib/account/phone-verification/validation"
import { generateWebSessionRef } from "@/lib/auth/web-session-reference"
import { loadConfig } from "@/lib/config/load-config"
import {
  AUTHENTICA_PRODUCTION_BASE_URL,
  type AuthenticaConfig,
} from "@/lib/config/authentica-schema"
import type { AppConfig } from "@/lib/config/schema"
import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"
import { closeMongo, connectMongo } from "@/lib/db/client"
import { isUuidV4, type InternalUserId } from "@/lib/db/object-id"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { PhoneVerificationChallengeRepository } from "@/lib/db/repositories/phone-verification-challenge.repository"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { deriveClientNetwork } from "@/lib/security/request-origin/trusted-proxy"

const LIVE_FLAG = "--live-authentica" as const
const DEVELOPMENT_DATABASE = "jnbk_v2_dev" as const
const PLACEHOLDER_ACTOR =
  "00000000-0000-4000-8000-000000000000" as InternalUserId

function createSafeContextId(kind: "request" | "correlation"): string {
  return `p1c-${kind}-${randomUUID()}`
}

export type LiveProofPreflight = Readonly<{
  args: readonly string[]
  interactive: boolean
  appEnv?: string
  database?: string
  authenticaBaseUrl?: string
  authenticaApiKeyPresent: boolean
}>

export type LiveProofPreflightFailure =
  | "LIVE_FLAG_REQUIRED"
  | "UNEXPECTED_ARGUMENT"
  | "INTERACTIVE_TERMINAL_REQUIRED"
  | "APP_ENV_DEVELOPMENT_REQUIRED"
  | "DEVELOPMENT_DATABASE_REQUIRED"
  | "PRODUCTION_DATABASE_REFUSED"
  | "AUTHENTICA_LIVE_BASE_URL_MISMATCH"
  | "AUTHENTICA_API_KEY_MISSING"

export function validateAuthenticaLiveProofPreflight(
  input: LiveProofPreflight
): LiveProofPreflightFailure | null {
  if (!input.args.includes(LIVE_FLAG)) return "LIVE_FLAG_REQUIRED"
  if (input.args.length !== 1 || input.args[0] !== LIVE_FLAG) {
    return "UNEXPECTED_ARGUMENT"
  }
  if (!input.interactive) return "INTERACTIVE_TERMINAL_REQUIRED"
  if (input.appEnv !== "development") {
    return "APP_ENV_DEVELOPMENT_REQUIRED"
  }
  if (input.database === "jnbk_v2_prod") {
    return "PRODUCTION_DATABASE_REFUSED"
  }
  if (input.database !== DEVELOPMENT_DATABASE) {
    return "DEVELOPMENT_DATABASE_REQUIRED"
  }
  if (input.authenticaBaseUrl !== AUTHENTICA_PRODUCTION_BASE_URL) {
    return "AUTHENTICA_LIVE_BASE_URL_MISMATCH"
  }
  if (!input.authenticaApiKeyPresent) return "AUTHENTICA_API_KEY_MISSING"
  return null
}

export type LiveProofAccount = Readonly<{
  ownerUserId: InternalUserId
  securityVersion: number
}>

type AccountResolutionCode =
  | "ACCOUNT_IDENTITY_INVALID"
  | "ACCOUNT_IDENTITY_NOT_RESOLVED"
  | "ACCOUNT_IDENTITY_AMBIGUOUS"
  | "ACCOUNT_STATE_DENIED"
  | "DEPENDENCY_UNAVAILABLE"

type AccountResolutionResult =
  | Readonly<{ ok: true; account: LiveProofAccount }>
  | Readonly<{ ok: false; code: AccountResolutionCode }>

type RuntimePreparationResult =
  | Readonly<{ ok: true }>
  | Readonly<{
      ok: false
      code: "RUNTIME_UNAVAILABLE" | "PROVIDER_CONFIGURATION_ERROR"
    }>

export type LiveProofProviderObservationState =
  | "NOT_ENTERED"
  | "ENTERED_NO_TYPED_RESULT"
  | "TYPED_RESULT_RETURNED"

export type LiveProofProviderObservation = Readonly<{
  send: LiveProofProviderObservationState
  verify: LiveProofProviderObservationState
}>

export type LiveProofFailureStage =
  | "PRE_PROVIDER_LOCAL_FAILURE"
  | "PROVIDER_DISPATCH_UNCERTAIN"
  | "POST_PROVIDER_PERSIST_UNCERTAIN"

export type LiveProofOperation = "SEND" | "VERIFY"

export type LiveProofPersistenceProof = Readonly<{
  evidenceCurrent: boolean
  challengeVerified: boolean
  exactDigestBinding: boolean
  otpMaterialStored: boolean
  auditWritten: boolean
  providerSendCalls: number
  providerVerifyCalls: number
  providerProfileUnchanged: boolean
  servicePublishGrantUnchanged: boolean
  servicePublicationStateUnchanged: boolean
  shopListingStateUnchanged: boolean
}>

export type LiveProofRegressionBaseline = Readonly<{
  providerProfileDigest: string
  servicePublishGrantDigest: string
  serviceStateDigest: string
  servicePublicationDigest: string
  shopListingDigest: string
}>

export type AuthenticaLiveProofOperations = Readonly<{
  readProviderObservation(): LiveProofProviderObservation
  resolveAccount(identityLinkId: string): Promise<AccountResolutionResult>
  prepareRuntime(account: LiveProofAccount): Promise<RuntimePreparationResult>
  captureRegressionBaseline(
    account: LiveProofAccount
  ): Promise<LiveProofRegressionBaseline>
  start(
    account: LiveProofAccount,
    canonicalPhone: string
  ): Promise<StartPhoneVerificationResult>
  verify(
    account: LiveProofAccount,
    challengeId: string,
    otp: string
  ): Promise<VerifyPhoneVerificationResult>
  loadStatus(
    account: LiveProofAccount
  ): Promise<LoadAccountPhoneVerificationStatusResult>
  inspectPersistence(
    input: Readonly<{
      account: LiveProofAccount
      challengeId: string
      otp: string
      regressionBaseline: LiveProofRegressionBaseline
      statusMaskedPhone?: string
    }>
  ): Promise<LiveProofPersistenceProof>
}>

export type AuthenticaLiveProofIo = Readonly<{
  interactive: boolean
  readAccountIdentity(): Promise<string>
  readPhone(): Promise<string>
  confirmRealSms(): Promise<string>
  readOtpHidden(): Promise<string>
  writeLine(line: string): void
}>

export type AuthenticaLiveProofSummary = Readonly<{
  provider: "authentica"
  providerEnvironment: "production"
  jnbkEnvironment: "development"
  database: "jnbk_v2_dev"
  send: "success"
  verify: "success"
  status: "VERIFIED"
  evidenceCurrent: true
  auditWritten: true
  providerActivated: false
  servicePublishGranted: false
  servicePublished: false
  shopChanged: false
}>

export type AuthenticaLiveProofRunResult =
  | Readonly<{ ok: true; summary: AuthenticaLiveProofSummary }>
  | Readonly<{
      ok: false
      code: string
      operation?: LiveProofOperation
      failureStage?: LiveProofFailureStage
    }>

type LiveProofFailureDiagnostic = Readonly<{
  operation: LiveProofOperation
  failureStage: LiveProofFailureStage
}>

type UncertainOperationClassification =
  | "OBSERVED_STAGE"
  | "PROVIDER_RESULT_AMBIGUOUS"
  | "PROTOCOL_RESULT"

function stop(
  io: AuthenticaLiveProofIo,
  code: string,
  diagnostic?: LiveProofFailureDiagnostic
): Extract<AuthenticaLiveProofRunResult, { ok: false }> {
  io.writeLine(`LIVE_PROOF_STOP: ${code}`)
  if (diagnostic) {
    io.writeLine(`LIVE_PROOF_OPERATION: ${diagnostic.operation}`)
    io.writeLine(`LIVE_PROOF_FAILURE_STAGE: ${diagnostic.failureStage}`)
  }
  return Object.freeze({ ok: false, code, ...diagnostic })
}

function observedProviderState(
  operations: AuthenticaLiveProofOperations,
  operation: LiveProofOperation
): LiveProofProviderObservationState {
  try {
    const observation = operations.readProviderObservation()
    const state = operation === "SEND" ? observation.send : observation.verify
    if (
      state === "NOT_ENTERED" ||
      state === "ENTERED_NO_TYPED_RESULT" ||
      state === "TYPED_RESULT_RETURNED"
    ) {
      return state
    }
  } catch {
    // Diagnostic observation is best-effort and never exposes its failure.
  }
  // Once an unsafe operation has begun, missing diagnostic state must never be
  // used to claim that provider dispatch was impossible or make retry safe.
  return "ENTERED_NO_TYPED_RESULT"
}

function classifyUncertainOperationStage(
  operations: AuthenticaLiveProofOperations,
  operation: LiveProofOperation,
  classification: UncertainOperationClassification = "OBSERVED_STAGE"
): LiveProofFailureDiagnostic {
  const state = observedProviderState(operations, operation)
  const failureStage: LiveProofFailureStage =
    classification === "PROVIDER_RESULT_AMBIGUOUS"
      ? "PROVIDER_DISPATCH_UNCERTAIN"
      : state === "NOT_ENTERED"
      ? "PRE_PROVIDER_LOCAL_FAILURE"
      : state === "ENTERED_NO_TYPED_RESULT" ||
          classification === "PROTOCOL_RESULT"
        ? "PROVIDER_DISPATCH_UNCERTAIN"
        : "POST_PROVIDER_PERSIST_UNCERTAIN"
  return Object.freeze({ operation, failureStage })
}

function stopUncertainOperation(
  io: AuthenticaLiveProofIo,
  operations: AuthenticaLiveProofOperations,
  operation: LiveProofOperation,
  code: string,
  classification: UncertainOperationClassification = "OBSERVED_STAGE"
): Extract<AuthenticaLiveProofRunResult, { ok: false }> {
  return stop(
    io,
    code,
    classifyUncertainOperationStage(
      operations,
      operation,
      classification
    )
  )
}

function classifyApplicationFailure(code: string): string {
  switch (code) {
    case "PHONE_VERIFICATION_PROVIDER_REJECTED":
      return "VALIDATION_REJECTED"
    case "PHONE_VERIFICATION_RATE_LIMITED":
      return "RATE_LIMITED"
    case "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE":
      return "PROVIDER_UNAVAILABLE"
    case "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR":
      return "PROVIDER_PROTOCOL_ERROR"
    case "PHONE_VERIFICATION_AMBIGUOUS_RESULT":
      return "AMBIGUOUS_RESULT"
    case "PHONE_CHANGE_REQUIRES_STEP_UP":
    case "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND":
    case "PHONE_VERIFICATION_EXPIRED":
    case "PHONE_VERIFICATION_INVALID_CODE":
    case "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED":
    case "IDEMPOTENCY_CONFLICT":
    case "REQUEST_INVALID":
    case "DEPENDENCY_UNAVAILABLE":
    case "WRITE_OUTCOME_UNCERTAIN":
    case "PHONE_REQUIRED":
    case "PHONE_INVALID":
      return code
    default:
      return "DEPENDENCY_UNAVAILABLE"
  }
}

function proofIsComplete(proof: LiveProofPersistenceProof): boolean {
  return (
    proof.evidenceCurrent &&
    proof.challengeVerified &&
    proof.exactDigestBinding &&
    !proof.otpMaterialStored &&
    proof.auditWritten &&
    proof.providerSendCalls === 1 &&
    proof.providerVerifyCalls === 1 &&
    proof.providerProfileUnchanged &&
    proof.servicePublishGrantUnchanged &&
    proof.servicePublicationStateUnchanged &&
    proof.shopListingStateUnchanged
  )
}

/**
 * Interactive orchestration only. All provider protocol, account truth,
 * challenge transitions, persistence, rate limits, and audit remain owned by
 * the injected production P1 runtime.
 */
export async function runAuthenticaPhoneLiveProof(
  input: Readonly<{
    preflight: LiveProofPreflight
    io: AuthenticaLiveProofIo
    operations: AuthenticaLiveProofOperations
  }>
): Promise<AuthenticaLiveProofRunResult> {
  const preflightFailure = validateAuthenticaLiveProofPreflight({
    ...input.preflight,
    interactive: input.io.interactive,
  })
  if (preflightFailure) return stop(input.io, preflightFailure)

  input.io.writeLine("PREFLIGHT: PASS")
  input.io.writeLine("JNBK_ENVIRONMENT: development")
  input.io.writeLine(`DATABASE: ${DEVELOPMENT_DATABASE}`)
  input.io.writeLine("AUTHENTICA_ENVIRONMENT: production")
  input.io.writeLine(`AUTHENTICA_BASE_URL: ${AUTHENTICA_PRODUCTION_BASE_URL}`)

  let accountIdentity: string
  try {
    accountIdentity = await input.io.readAccountIdentity()
  } catch {
    return stop(input.io, "ACCOUNT_INPUT_ABORTED")
  }
  let resolved: AccountResolutionResult
  try {
    resolved = await input.operations.resolveAccount(accountIdentity.trim())
  } catch {
    return stop(input.io, "DEPENDENCY_UNAVAILABLE")
  } finally {
    accountIdentity = ""
  }
  if (!resolved.ok) return stop(input.io, resolved.code)
  input.io.writeLine("ACCOUNT_RESOLVED: YES")

  let prepared: RuntimePreparationResult
  try {
    prepared = await input.operations.prepareRuntime(resolved.account)
  } catch {
    return stop(input.io, "RUNTIME_UNAVAILABLE")
  }
  if (!prepared.ok) return stop(input.io, prepared.code)

  let phoneInput: string
  try {
    phoneInput = await input.io.readPhone()
  } catch {
    return stop(input.io, "PHONE_INPUT_ABORTED")
  }
  const normalized = normalizeSaudiAccountPhone(phoneInput.trim())
  phoneInput = ""
  if (!normalized.ok) return stop(input.io, normalized.code)
  let canonicalPhone = normalized.canonicalPhone
  const maskedPhone = maskSaudiAccountPhone(canonicalPhone)
  input.io.writeLine(`PHONE: ${maskedPhone}`)

  let confirmation: string
  try {
    confirmation = await input.io.confirmRealSms()
  } catch {
    return stop(input.io, "CONFIRMATION_ABORTED")
  }
  const confirmed = confirmation.trim().toLocaleLowerCase("en-US") === "y"
  confirmation = ""
  if (!confirmed) return stop(input.io, "REAL_SMS_DECLINED")

  let regressionBaseline: LiveProofRegressionBaseline
  try {
    regressionBaseline =
      await input.operations.captureRegressionBaseline(resolved.account)
  } catch {
    return stop(input.io, "REGRESSION_BASELINE_UNAVAILABLE")
  }

  let sent: StartPhoneVerificationResult
  try {
    sent = await input.operations.start(resolved.account, canonicalPhone)
  } catch {
    canonicalPhone = ""
    return stopUncertainOperation(
      input.io,
      input.operations,
      "SEND",
      "WRITE_OUTCOME_UNCERTAIN"
    )
  }
  if (!sent.ok) {
    const code = classifyApplicationFailure(sent.code)
    canonicalPhone = ""
    if (
      sent.code === "WRITE_OUTCOME_UNCERTAIN" ||
      sent.code === "DEPENDENCY_UNAVAILABLE" ||
      sent.code === "PHONE_VERIFICATION_AMBIGUOUS_RESULT" ||
      sent.code === "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
    ) {
      return stopUncertainOperation(
        input.io,
        input.operations,
        "SEND",
        code,
        sent.code === "PHONE_VERIFICATION_AMBIGUOUS_RESULT"
          ? "PROVIDER_RESULT_AMBIGUOUS"
          : sent.code === "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
            ? "PROTOCOL_RESULT"
            : "OBSERVED_STAGE"
      )
    }
    return stop(input.io, code)
  }
  if (sent.outcome === "VERIFIED") {
    canonicalPhone = ""
    return stop(input.io, "ALREADY_VERIFIED_NO_SMS")
  }
  if (!sent.providerCalled) {
    canonicalPhone = ""
    return stop(input.io, "SMS_NOT_DISPATCHED_REPLAY")
  }
  if (sent.challenge.maskedPhone !== maskedPhone) {
    canonicalPhone = ""
    return stop(input.io, "POST_SEND_PROOF_FAILED")
  }

  const challengeId = sent.challenge.challengeId
  canonicalPhone = ""
  input.io.writeLine("SMS_SEND_RESULT: SUCCESS")
  input.io.writeLine(`PHONE: ${maskedPhone}`)
  input.io.writeLine("OTP_PROMPT_READY")

  let otp: string
  try {
    otp = await input.io.readOtpHidden()
  } catch {
    return stop(input.io, "OTP_INPUT_ABORTED")
  }

  let verified: VerifyPhoneVerificationResult
  try {
    verified = await input.operations.verify(resolved.account, challengeId, otp)
  } catch {
    otp = ""
    return stopUncertainOperation(
      input.io,
      input.operations,
      "VERIFY",
      "WRITE_OUTCOME_UNCERTAIN"
    )
  }
  if (!verified.ok) {
    otp = ""
    const code = classifyApplicationFailure(verified.code)
    if (
      verified.code === "WRITE_OUTCOME_UNCERTAIN" ||
      verified.code === "DEPENDENCY_UNAVAILABLE" ||
      verified.code === "PHONE_VERIFICATION_AMBIGUOUS_RESULT" ||
      verified.code === "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
    ) {
      return stopUncertainOperation(
        input.io,
        input.operations,
        "VERIFY",
        code,
        verified.code === "PHONE_VERIFICATION_AMBIGUOUS_RESULT"
          ? "PROVIDER_RESULT_AMBIGUOUS"
          : verified.code === "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
            ? "PROTOCOL_RESULT"
            : "OBSERVED_STAGE"
      )
    }
    return stop(input.io, code)
  }
  if (verified.maskedPhone !== maskedPhone) {
    otp = ""
    return stop(input.io, "POST_VERIFY_PROOF_FAILED")
  }

  let status: LoadAccountPhoneVerificationStatusResult
  try {
    status = await input.operations.loadStatus(resolved.account)
  } catch {
    otp = ""
    return stop(input.io, "POST_VERIFY_PROOF_FAILED")
  }
  if (!status.ok) {
    otp = ""
    return stop(input.io, "POST_VERIFY_PROOF_FAILED")
  }
  if (
    status.value.status !== "VERIFIED" ||
    status.value.maskedPhone !== maskedPhone
  ) {
    otp = ""
    return stop(input.io, "POST_VERIFY_PROOF_FAILED")
  }

  let proof: LiveProofPersistenceProof
  try {
    proof = await input.operations.inspectPersistence({
      account: resolved.account,
      challengeId,
      otp,
      regressionBaseline,
      statusMaskedPhone: status.value.maskedPhone,
    })
  } catch {
    otp = ""
    return stop(input.io, "POST_VERIFY_PROOF_FAILED")
  }
  otp = ""
  if (!proofIsComplete(proof)) {
    return stop(input.io, "POST_VERIFY_PROOF_FAILED")
  }

  input.io.writeLine("PHONE_VERIFICATION_STATUS: VERIFIED")
  input.io.writeLine(`PHONE: ${maskedPhone}`)
  input.io.writeLine("EVIDENCE: CURRENT")
  input.io.writeLine("CHALLENGE_STATE: VERIFIED")
  input.io.writeLine("EXACT_DIGEST_BINDING: YES")
  input.io.writeLine("AUDIT: WRITTEN")
  input.io.writeLine("OTP_MATERIAL_STORED: NO")
  input.io.writeLine(
    "PRIVATE_SERVICE_DRAFT_PHONE_REQUIRED: NO (FOCUSED_REGRESSION_GATE)"
  )
  input.io.writeLine("PROVIDER_ACTIVATED: NO (OWNER_STATE_UNCHANGED)")
  input.io.writeLine(
    "SERVICE_PUBLISH_GRANTED: NO (OWNER_STATE_UNCHANGED)"
  )
  input.io.writeLine("SERVICE_PUBLISHED: NO (OWNER_STATE_UNCHANGED)")
  input.io.writeLine("SHOP_CHANGED: NO (OWNER_STATE_UNCHANGED)")
  input.io.writeLine("PAYMENT_CALL: NO (NO_CLIENT_IN_EXECUTION_PATH)")
  input.io.writeLine("OTO_CALL: NO (NO_CLIENT_IN_EXECUTION_PATH)")
  input.io.writeLine("R2_CALL: NO (NO_CLIENT_IN_EXECUTION_PATH)")
  input.io.writeLine("REFUND_EXECUTED: NO (NO_CLIENT_IN_EXECUTION_PATH)")
  input.io.writeLine("SETTLEMENT_EXECUTED: NO (NO_CLIENT_IN_EXECUTION_PATH)")
  input.io.writeLine(`PROVIDER_SEND_CALLS: ${proof.providerSendCalls}`)
  input.io.writeLine(`PROVIDER_VERIFY_CALLS: ${proof.providerVerifyCalls}`)

  const summary: AuthenticaLiveProofSummary = Object.freeze({
    provider: "authentica",
    providerEnvironment: "production",
    jnbkEnvironment: "development",
    database: DEVELOPMENT_DATABASE,
    send: "success",
    verify: "success",
    status: "VERIFIED",
    evidenceCurrent: true,
    auditWritten: true,
    providerActivated: false,
    servicePublishGranted: false,
    servicePublished: false,
    shopChanged: false,
  })
  input.io.writeLine(JSON.stringify(summary))
  return Object.freeze({ ok: true, summary })
}

type TerminalReadStream = NodeJS.ReadStream &
  Readonly<{
    isTTY: true
    isRaw?: boolean
  }>

class HiddenInputError extends Error {
  constructor() {
    super("Hidden input was not completed")
    this.name = "HiddenInputError"
  }
}

/** Raw-mode, no-echo OTP input for a real TTY. */
export function readHiddenOtpFromTerminal(
  input: TerminalReadStream,
  output: NodeJS.WriteStream,
  prompt = "Enter OTP: "
): Promise<string> {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== "function") {
    return Promise.reject(new HiddenInputError())
  }

  output.write(prompt)
  const wasRaw = input.isRaw === true
  const wasFlowing = input.readableFlowing === true
  let value = ""

  return new Promise<string>((resolve, reject) => {
    let settled = false
    const finish = (result?: string, error?: Error) => {
      if (settled) return
      settled = true
      input.off("data", onData)
      input.off("end", onEnd)
      input.off("error", onError)
      try {
        input.setRawMode(wasRaw)
      } catch {
        error ??= new HiddenInputError()
      }
      if (!wasFlowing) input.pause()
      output.write("\n")
      value = ""
      if (error) reject(error)
      else resolve(result ?? "")
    }
    const onEnd = () => finish(undefined, new HiddenInputError())
    const onError = () => finish(undefined, new HiddenInputError())
    const onData = (chunk: Buffer | string) => {
      const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : chunk
      for (const character of text) {
        if (character === "\u0003" || character === "\u001b") {
          finish(undefined, new HiddenInputError())
          return
        }
        if (character === "\r" || character === "\n") {
          const result = value
          finish(result)
          return
        }
        if (character === "\u0008" || character === "\u007f") {
          value = value.slice(0, -1)
          continue
        }
        if (!/^[\x21-\x7E]$/u.test(character) || value.length >= 64) {
          finish(undefined, new HiddenInputError())
          return
        }
        value += character
      }
    }

    input.on("data", onData)
    input.once("end", onEnd)
    input.once("error", onError)
    try {
      input.setRawMode(true)
      input.resume()
    } catch {
      finish(undefined, new HiddenInputError())
    }
  })
}

export function createTerminalLiveProofIo(
  input: NodeJS.ReadStream = process.stdin,
  output: NodeJS.WriteStream = process.stdout
): AuthenticaLiveProofIo {
  const interactive = input.isTTY === true && output.isTTY === true
  const readVisible = async (prompt: string): Promise<string> => {
    if (!interactive) throw new HiddenInputError()
    const reader = createInterface({ input, output, terminal: true })
    try {
      return await reader.question(prompt)
    } finally {
      reader.close()
    }
  }

  return Object.freeze({
    interactive,
    readAccountIdentity: () =>
      readVisible("JNBK development identity-link reference: "),
    readPhone: () => readVisible("Real Saudi phone: "),
    confirmRealSms: () =>
      readVisible("This sends one real Authentica SMS. Continue? [y/N] "),
    readOtpHidden: () =>
      readHiddenOtpFromTerminal(input as TerminalReadStream, output),
    writeLine: (line) => {
      output.write(`${line}\n`)
    },
  })
}

function sameAccount(left: LiveProofAccount, right: LiveProofAccount): boolean {
  return (
    left.ownerUserId === right.ownerUserId &&
    left.securityVersion === right.securityVersion
  )
}

function createCountedProvider(provider: PhoneOtpProvider) {
  let sendCalls = 0
  let verifyCalls = 0
  let sendObservation: LiveProofProviderObservationState = "NOT_ENTERED"
  let verifyObservation: LiveProofProviderObservationState = "NOT_ENTERED"
  const guarded: PhoneOtpProvider = Object.freeze({
    providerName: provider.providerName,
    availability: provider.availability,
    async sendOtp(request) {
      if (sendCalls >= 1) return { outcome: "provider_protocol_error" }
      sendCalls += 1
      sendObservation = "ENTERED_NO_TYPED_RESULT"
      const result = await provider.sendOtp(request)
      sendObservation = "TYPED_RESULT_RETURNED"
      return result
    },
    async verifyOtp(request) {
      if (verifyCalls >= 1) return { outcome: "provider_protocol_error" }
      verifyCalls += 1
      verifyObservation = "ENTERED_NO_TYPED_RESULT"
      const result = await provider.verifyOtp(request)
      verifyObservation = "TYPED_RESULT_RETURNED"
      return result
    },
  })
  return Object.freeze({
    provider: guarded,
    counts: () => Object.freeze({ sendCalls, verifyCalls }),
    observation: (): LiveProofProviderObservation =>
      Object.freeze({ send: sendObservation, verify: verifyObservation }),
  })
}

const OTP_FIELD_PATTERN =
  /(?:^|[_-])otp(?:$|[_-])|verification[_-]?code|code[_-]?(?:hash|digest)|one[_-]?time[_-]?pass/iu

function containsOtpMaterial(
  value: unknown,
  otp: string,
  state: { nodes: number } = { nodes: 0 },
  depth = 0
): boolean {
  state.nodes += 1
  if (state.nodes > 512 || depth > 12) return true
  if (typeof value === "string") return value === otp
  if (!value || typeof value !== "object" || value instanceof Date) {
    return false
  }
  if (Array.isArray(value)) {
    return value.some((item) =>
      containsOtpMaterial(item, otp, state, depth + 1)
    )
  }
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (OTP_FIELD_PATTERN.test(key)) return true
    if (containsOtpMaterial(item, otp, state, depth + 1)) return true
  }
  return false
}

function digestRegressionProjection(value: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("base64url")
}

const REGRESSION_SNAPSHOT_MAX_DOCUMENTS = 1_000
const REGRESSION_SNAPSHOT_MAX_TIME_MS = 5_000

async function readBoundedRegressionProjection(
  db: Db,
  collectionName: string,
  filter: Readonly<Record<string, unknown>>,
  projection: Readonly<Record<string, 1>>
): Promise<readonly unknown[]> {
  const documents = await db
    .collection(collectionName)
    .find(filter, { projection })
    .sort({ _id: 1 })
    .limit(REGRESSION_SNAPSHOT_MAX_DOCUMENTS + 1)
    .maxTimeMS(REGRESSION_SNAPSHOT_MAX_TIME_MS)
    .toArray()
  if (documents.length > REGRESSION_SNAPSHOT_MAX_DOCUMENTS) {
    throw new TypeError("Regression proof scope exceeds the safe bound")
  }
  return documents
}

async function countAtMostTwo(
  db: Db,
  collectionName: string,
  filter: Readonly<Record<string, unknown>>
): Promise<number> {
  const matches = await db
    .collection(collectionName)
    .find(filter, { projection: { _id: 1 } })
    .limit(2)
    .maxTimeMS(REGRESSION_SNAPSHOT_MAX_TIME_MS)
    .toArray()
  return matches.length
}

async function captureOwnerRegressionBaseline(
  db: Db,
  ownerUserId: InternalUserId
): Promise<LiveProofRegressionBaseline> {
  const [
    providerProfiles,
    servicePublishGrants,
    services,
    servicePublications,
    shopListings,
  ] = await Promise.all([
    readBoundedRegressionProjection(
      db,
      "provider_profiles",
      { userId: ownerUserId },
      {
        _id: 1,
        state: 1,
        publicVisibility: 1,
        verificationTier: 1,
        updatedAt: 1,
        version: 1,
      }
    ),
    readBoundedRegressionProjection(
      db,
      "capability_grants",
      { userId: ownerUserId, capabilityCode: "service.publish" },
      {
        _id: 1,
        status: 1,
        sourceType: 1,
        sourceId: 1,
        effectiveFrom: 1,
        effectiveUntil: 1,
        revokedAt: 1,
        version: 1,
      }
    ),
    readBoundedRegressionProjection(
      db,
      "services",
      { ownerUserId },
      {
        _id: 1,
        draftState: 1,
        readinessState: 1,
        moderationState: 1,
        visibilityState: 1,
        adminSuppressionState: 1,
        activePublicationId: 1,
        pendingPublicationId: 1,
        pendingModerationCaseId: 1,
        lastPublicationRevision: 1,
        moderationSubmittedAt: 1,
        activePublishedAt: 1,
        deletionState: 1,
        updatedAt: 1,
        version: 1,
      }
    ),
    readBoundedRegressionProjection(
      db,
      "service_publications",
      { ownerUserId },
      {
        _id: 1,
        serviceId: 1,
        dispositionState: 1,
        dispositionVersion: 1,
        activatedAt: 1,
        lastActivatedAt: 1,
        deletedAt: 1,
      }
    ),
    readBoundedRegressionProjection(
      db,
      "listings",
      { ownerUserId },
      {
        _id: 1,
        lifecycleState: 1,
        moderationState: 1,
        deletionState: 1,
        deletedAt: 1,
        publishedAt: 1,
        updatedAt: 1,
        version: 1,
      }
    ),
  ])

  return Object.freeze({
    providerProfileDigest: digestRegressionProjection(providerProfiles),
    servicePublishGrantDigest: digestRegressionProjection(
      servicePublishGrants
    ),
    serviceStateDigest: digestRegressionProjection(services),
    servicePublicationDigest: digestRegressionProjection(servicePublications),
    shopListingDigest: digestRegressionProjection(shopListings),
  })
}

type PreparedRuntime = Readonly<{
  account: LiveProofAccount
  application: PhoneVerificationApplicationDependencies
  credentialBinding: PhoneCredentialBinding
  repositoryContext: RepositoryContext
  networkDigest: string
  idempotencyKeyFingerprint: string
  providerCounts: () => Readonly<{ sendCalls: number; verifyCalls: number }>
  providerObservation: () => LiveProofProviderObservation
}>

const EMPTY_PROVIDER_OBSERVATION: LiveProofProviderObservation = Object.freeze({
  send: "NOT_ENTERED",
  verify: "NOT_ENTERED",
})

export function createMongoAuthenticaLiveProofOperations(
  input: Readonly<{
    client: MongoClient
    db: Db
    config: AppConfig &
      Readonly<{ authentica: Extract<AuthenticaConfig, { enabled: true }> }>
  }>
): AuthenticaLiveProofOperations {
  const identityLinks = new IdentityLinkRepository({ db: input.db })
  const users = new UserRepository({ db: input.db })
  const idempotency = new UnsafeCommandIdempotencyRepository({ db: input.db })
  const challenges = new PhoneVerificationChallengeRepository({ db: input.db })
  const evidence = new PhoneVerificationEvidenceRepository({ db: input.db })
  let prepared: PreparedRuntime | null = null
  let expectedCanonicalPhoneDigest: string | null = null

  const requirePrepared = (account: LiveProofAccount): PreparedRuntime => {
    if (!prepared || !sameAccount(prepared.account, account)) {
      throw new TypeError("Live proof runtime is unavailable")
    }
    return prepared
  }

  return Object.freeze({
    readProviderObservation() {
      return prepared?.providerObservation() ?? EMPTY_PROVIDER_OBSERVATION
    },

    async resolveAccount(identityLinkId) {
      if (!isUuidV4(identityLinkId)) {
        return { ok: false, code: "ACCOUNT_IDENTITY_INVALID" }
      }
      const lookupContext: RepositoryContext = Object.freeze({
        requestId: createSafeContextId("request"),
        correlationId: createSafeContextId("correlation"),
        actorUserId: PLACEHOLDER_ACTOR,
        securityVersion: 1,
      })
      const link = await identityLinks.findByLinkId(
        lookupContext,
        identityLinkId
      )
      if (!link.ok) return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
      if (!link.value) {
        return { ok: false, code: "ACCOUNT_IDENTITY_NOT_RESOLVED" }
      }
      if (link.value.status !== "active" || link.value.tombstoneReason) {
        return { ok: false, code: "ACCOUNT_STATE_DENIED" }
      }
      const user = await users.findByUserId(
        lookupContext,
        link.value.userId
      )
      if (!user.ok) return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
      if (
        !user.value ||
        user.value._id !== link.value.userId ||
        user.value.accountState !== "enabled" ||
        user.value.deletedAt !== undefined
      ) {
        return { ok: false, code: "ACCOUNT_STATE_DENIED" }
      }
      return Object.freeze({
        ok: true,
        account: Object.freeze({
          ownerUserId: user.value._id,
          securityVersion: user.value.securityVersion,
        }),
      })
    },

    async prepareRuntime(account) {
      if (prepared) return { ok: false, code: "RUNTIME_UNAVAILABLE" }
      const repositoryContext: RepositoryContext = Object.freeze({
        requestId: createSafeContextId("request"),
        correlationId: createSafeContextId("correlation"),
        actorUserId: account.ownerUserId,
        securityVersion: account.securityVersion,
      })
      const runtime = createAccountPhoneVerificationRuntime({
        client: input.client,
        db: input.db,
        config: input.config,
        repositoryContext,
        webSessionRef: generateWebSessionRef(),
        users,
        idempotency,
      })
      if (
        runtime.application.provider.providerName !== "authentica-http-v2" ||
        runtime.application.provider.availability !== "available"
      ) {
        return { ok: false, code: "PROVIDER_CONFIGURATION_ERROR" }
      }
      const counted = createCountedProvider(runtime.application.provider)
      const application: PhoneVerificationApplicationDependencies =
        Object.freeze({
          ...runtime.application,
          provider: counted.provider,
        })
      const network = deriveClientNetwork(
        new Headers(),
        input.config.requestSecurity.trustedProxy
      )
      prepared = Object.freeze({
        account,
        application,
        credentialBinding: runtime.credentialBinding,
        repositoryContext,
        networkDigest: network.networkDigest,
        idempotencyKeyFingerprint: fingerprintIdempotencyKey(
          randomBytes(32).toString("base64url"),
          input.config
        ),
        providerCounts: counted.counts,
        providerObservation: counted.observation,
      })
      return { ok: true }
    },

    async captureRegressionBaseline(account) {
      requirePrepared(account)
      return captureOwnerRegressionBaseline(input.db, account.ownerUserId)
    },

    async start(account, canonicalPhone) {
      const state = requirePrepared(account)
      expectedCanonicalPhoneDigest = state.application.digest(
        phoneDigestInput(canonicalPhone)
      )
      const context: PhoneVerificationCommandContext = Object.freeze({
        ownerUserId: account.ownerUserId,
        requestId: state.repositoryContext.requestId,
        correlationId: state.repositoryContext.correlationId,
        networkDigest: state.networkDigest,
        credentialBinding: state.credentialBinding,
        idempotencyKeyFingerprint: state.idempotencyKeyFingerprint,
        now: new Date(),
      })
      return startPhoneVerification(
        context,
        { phone: canonicalPhone },
        state.application
      )
    },

    async verify(account, challengeId, otp) {
      const state = requirePrepared(account)
      return verifyPhoneVerification(
        Object.freeze({
          ownerUserId: account.ownerUserId,
          requestId: state.repositoryContext.requestId,
          correlationId: state.repositoryContext.correlationId,
          networkDigest: state.networkDigest,
          credentialBinding: state.credentialBinding,
          now: new Date(),
        }),
        { challengeId, otp },
        state.application
      )
    },

    async loadStatus(account) {
      const state = requirePrepared(account)
      return loadAccountPhoneVerificationStatus(
        { ownerUserId: account.ownerUserId, now: new Date() },
        state.application
      )
    },

    async inspectPersistence({
      account,
      challengeId,
      otp,
      regressionBaseline,
      statusMaskedPhone,
    }) {
      const state = requirePrepared(account)
      const digest = expectedCanonicalPhoneDigest
      if (!digest) {
        throw new TypeError("Phone verification proof is unavailable")
      }
      const challenge = await challenges.findByOwnerAndId(
        state.repositoryContext,
        account.ownerUserId,
        challengeId
      )
      const currentEvidence = await evidence.findCurrentByOwnerPurpose(
        state.repositoryContext,
        {
          ownerUserId: account.ownerUserId,
          purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
          now: new Date(),
        }
      )
      if (!challenge.ok || !currentEvidence.ok) {
        throw new TypeError("Phone verification proof is unavailable")
      }
      const evidenceCount = await countAtMostTwo(
        input.db,
        "phone_verification_evidence",
        {
          ownerUserId: account.ownerUserId,
          purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
          status: "CURRENT",
          challengeId,
          canonicalPhoneDigest: digest,
        }
      )
      const totalCurrentEvidence = await countAtMostTwo(
        input.db,
        "phone_verification_evidence",
        {
          ownerUserId: account.ownerUserId,
          purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
          status: "CURRENT",
        }
      )
      const rawChallenge = await input.db
        .collection("phone_verification_challenges")
        .findOne(
          { ownerUserId: account.ownerUserId, challengeId },
          {
            projection: { _id: 0 },
            maxTimeMS: REGRESSION_SNAPSHOT_MAX_TIME_MS,
          }
        )
      const rawEvidence = await input.db
        .collection("phone_verification_evidence")
        .findOne(
          { ownerUserId: account.ownerUserId, challengeId },
          {
            projection: { _id: 0 },
            maxTimeMS: REGRESSION_SNAPSHOT_MAX_TIME_MS,
          }
        )
      const auditFilter = {
        ownerUserId: account.ownerUserId,
        requestId: state.repositoryContext.requestId,
        correlationId: state.repositoryContext.correlationId,
        actionCode: "account.phone_verification.verification_succeeded",
        reasonCode: "VERIFICATION_CONFIRMED",
        "metadata.purpose": ACCOUNT_PRIMARY_PHONE_PURPOSE,
        "metadata.challengeState": "VERIFIED",
      }
      const [auditCount, rawAudit] = await Promise.all([
        countAtMostTwo(input.db, "audit_events", auditFilter),
        input.db
          .collection("audit_events")
          .findOne(auditFilter, {
            projection: { _id: 0 },
            maxTimeMS: REGRESSION_SNAPSHOT_MAX_TIME_MS,
          }),
      ])
      const challengeValue = challenge.value
      const evidenceValue = currentEvidence.value
      const challengeVerified = Boolean(
        challengeValue &&
        isValidPhoneVerificationChallenge(challengeValue) &&
        challengeValue.status === "VERIFIED" &&
        challengeValue.challengeId === challengeId
      )
      const evidenceCurrent = Boolean(
        evidenceValue &&
        isValidPhoneVerificationEvidence(evidenceValue) &&
        evidenceValue.status === "CURRENT" &&
        evidenceValue.challengeId === challengeId &&
        evidenceCount === 1 &&
        totalCurrentEvidence === 1
      )
      const exactDigestBinding = Boolean(
        challengeValue &&
        evidenceValue &&
        challengeValue.canonicalPhoneDigest === digest &&
        evidenceValue.canonicalPhoneDigest === digest &&
        challengeValue.maskedPhone === evidenceValue.maskedPhone &&
        evidenceValue.maskedPhone === statusMaskedPhone &&
        challengeValue.credentialBinding.type ===
          evidenceValue.credentialBinding.type &&
        challengeValue.credentialBinding.referenceDigest ===
          evidenceValue.credentialBinding.referenceDigest
      )
      const otpMaterialStored =
        !rawChallenge ||
        !rawEvidence ||
        !rawAudit ||
        containsOtpMaterial(rawChallenge, otp) ||
        containsOtpMaterial(rawEvidence, otp) ||
        containsOtpMaterial(rawAudit, otp)
      const regressionAfter = await captureOwnerRegressionBaseline(
        input.db,
        account.ownerUserId
      )
      const counts = state.providerCounts()
      return Object.freeze({
        evidenceCurrent,
        challengeVerified,
        exactDigestBinding,
        otpMaterialStored,
        auditWritten: auditCount === 1,
        providerSendCalls: counts.sendCalls,
        providerVerifyCalls: counts.verifyCalls,
        providerProfileUnchanged:
          regressionAfter.providerProfileDigest ===
          regressionBaseline.providerProfileDigest,
        servicePublishGrantUnchanged:
          regressionAfter.servicePublishGrantDigest ===
          regressionBaseline.servicePublishGrantDigest,
        servicePublicationStateUnchanged:
          regressionAfter.serviceStateDigest ===
            regressionBaseline.serviceStateDigest &&
          regressionAfter.servicePublicationDigest ===
            regressionBaseline.servicePublicationDigest,
        shopListingStateUnchanged:
          regressionAfter.shopListingDigest ===
          regressionBaseline.shopListingDigest,
      })
    },
  })
}

function rawPreflight(
  args: readonly string[],
  interactive: boolean
): LiveProofPreflight {
  return Object.freeze({
    args,
    interactive,
    appEnv: process.env.APP_ENV,
    database: process.env.MONGODB_DB_NAME,
    authenticaBaseUrl: process.env.AUTHENTICA_API_BASE_URL,
    authenticaApiKeyPresent: Boolean(process.env.AUTHENTICA_API_KEY?.trim()),
  })
}

function isEnabledLiveConfig(
  config: AppConfig
): config is AppConfig &
  Readonly<{ authentica: Extract<AuthenticaConfig, { enabled: true }> }> {
  return (
    config.runtime.appEnv === "development" &&
    config.mongodb.dbName === DEVELOPMENT_DATABASE &&
    config.authentica.enabled &&
    config.authentica.apiBaseUrl === AUTHENTICA_PRODUCTION_BASE_URL &&
    config.authentica.apiKey.length > 0
  )
}

export async function main(): Promise<number> {
  const io = createTerminalLiveProofIo()
  const args = process.argv.slice(2)
  const preflight = rawPreflight(args, io.interactive)
  const preflightFailure = validateAuthenticaLiveProofPreflight(preflight)
  if (preflightFailure) {
    io.writeLine(`LIVE_PROOF_STOP: ${preflightFailure}`)
    return 1
  }

  let config: AppConfig
  try {
    config = loadConfig({
      ...process.env,
      AUTHENTICA_ENABLED: "true",
    })
  } catch {
    io.writeLine("LIVE_PROOF_STOP: CONFIGURATION_INVALID")
    return 1
  }
  if (!isEnabledLiveConfig(config)) {
    io.writeLine("LIVE_PROOF_STOP: CONFIGURATION_INVALID")
    return 1
  }

  let client: MongoClient | null = null
  let result: AuthenticaLiveProofRunResult | null = null
  try {
    client = await connectMongo()
    const db = client.db(config.mongodb.dbName)
    result = await runAuthenticaPhoneLiveProof({
      preflight,
      io,
      operations: createMongoAuthenticaLiveProofOperations({
        client,
        db,
        config,
      }),
    })
  } catch {
    io.writeLine("LIVE_PROOF_STOP: DEPENDENCY_UNAVAILABLE")
  }

  try {
    if (client) await closeMongo()
  } catch {
    io.writeLine("LIVE_PROOF_STOP: CLEANUP_FAILED")
    return 1
  }
  return result?.ok ? 0 : 1
}
