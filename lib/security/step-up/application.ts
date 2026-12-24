import "server-only"

import { randomUUID } from "node:crypto"

import {
  StepUpReplayRepository,
  stepUpSessionBindingDigest,
  stepUpUserBindingDigest,
  type StepUpReplayRepositoryDeps,
} from "@/lib/db/repositories/step-up-replay.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  issueStepUpEvidenceToken,
  verifyStepUpEvidenceToken,
} from "@/lib/security/step-up/evidence"
import {
  STEP_UP_MIN_KEY_MATERIAL_BYTES,
  STEP_UP_REPLAY_RETENTION_MS,
  type IssueStepUpEvidenceInput,
  type StepUpEvidenceBindings,
  type StepUpEvidenceConsumeResult,
  type StepUpEvidenceVerificationResult,
} from "@/lib/security/step-up/types"

export type StepUpAuthority = Readonly<Record<string, never>>

type StepUpAuthoritySecrets = Readonly<{
  secret: string
  keyMaterial: string
}>

const authoritySecrets = new WeakMap<StepUpAuthority, StepUpAuthoritySecrets>()
const authorityRepositories = new WeakMap<StepUpAuthority, StepUpReplayRepository>()

export class StepUpAuthorityKeyMaterialError extends Error {
  constructor() {
    super("Step-up authority key material invalid")
    this.name = "StepUpAuthorityKeyMaterialError"
  }
}

function assertValidKeyMaterial(keyMaterial: string): void {
  if (
    keyMaterial.length === 0 ||
    Buffer.byteLength(keyMaterial, "utf8") < STEP_UP_MIN_KEY_MATERIAL_BYTES
  ) {
    throw new StepUpAuthorityKeyMaterialError()
  }
}

function getAuthoritySecrets(authority: StepUpAuthority): StepUpAuthoritySecrets {
  const secrets = authoritySecrets.get(authority)
  if (!secrets) {
    throw new Error("Step-up authority invalid")
  }
  return secrets
}

function getReplayRepository(authority: StepUpAuthority): StepUpReplayRepository {
  const repository = authorityRepositories.get(authority)
  if (!repository) {
    throw new Error("Step-up authority invalid")
  }
  return repository
}

export function createStepUpAuthority(
  deps: StepUpReplayRepositoryDeps
): StepUpAuthority {
  assertValidKeyMaterial(deps.keyMaterial)
  const authority = Object.freeze({}) as StepUpAuthority
  authoritySecrets.set(
    authority,
    Object.freeze({
      secret: deps.keyMaterial,
      keyMaterial: deps.keyMaterial,
    })
  )
  authorityRepositories.set(authority, new StepUpReplayRepository(deps))
  return authority
}

function bindingDigests(
  keyMaterial: string,
  bindings: StepUpEvidenceBindings
): Readonly<{ userBindingDigest: string; sessionBindingDigest: string }> {
  return Object.freeze({
    userBindingDigest: stepUpUserBindingDigest(keyMaterial, bindings.userId),
    sessionBindingDigest: stepUpSessionBindingDigest(
      keyMaterial,
      bindings.webSessionId
    ),
  })
}

function dateFromCanonicalIssuedInstant(value: string): Date {
  const valueMs = Date.parse(value)
  if (!Number.isFinite(valueMs)) {
    throw new Error("Issued step-up evidence timestamp invalid")
  }
  const parsed = new Date(valueMs)
  if (parsed.toISOString() !== value) {
    throw new Error("Issued step-up evidence timestamp noncanonical")
  }
  return parsed
}

export async function issueStepUpEvidence(
  authority: StepUpAuthority,
  ctx: RepositoryContext,
  input: IssueStepUpEvidenceInput
): Promise<
  | Readonly<{ ok: true; token: string; payload: ReturnType<typeof issueStepUpEvidenceToken>["payload"] }>
  | Readonly<{ ok: false; reason: "replay_unavailable" }>
> {
  const { secret, keyMaterial } = getAuthoritySecrets(authority)
  const issued = issueStepUpEvidenceToken(secret, input)
  const { payload } = issued
  const digests = bindingDigests(keyMaterial, payload)
  const createdAt = dateFromCanonicalIssuedInstant(payload.issuedAt)
  const expiresAt = dateFromCanonicalIssuedInstant(payload.expiresAt)
  const reserved = await getReplayRepository(authority).reserve(ctx, {
    recordId: randomUUID(),
    jti: payload.jti,
    actionFamily: payload.actionFamily,
    userBindingDigest: digests.userBindingDigest,
    sessionBindingDigest: digests.sessionBindingDigest,
    createdAt,
    expiresAt,
    purgeAfter: new Date(expiresAt.getTime() + STEP_UP_REPLAY_RETENTION_MS),
  })

  if (!reserved.ok) {
    return { ok: false, reason: "replay_unavailable" }
  }

  return Object.freeze({
    ok: true,
    token: issued.token,
    payload,
  })
}

export function verifyStepUpEvidence(
  authority: StepUpAuthority,
  token: string,
  bindings: StepUpEvidenceBindings,
  now: Date = new Date()
): StepUpEvidenceVerificationResult {
  const { secret } = getAuthoritySecrets(authority)
  return verifyStepUpEvidenceToken(secret, token, bindings, now)
}

export async function consumeStepUpEvidence(
  authority: StepUpAuthority,
  ctx: RepositoryContext,
  token: string,
  bindings: StepUpEvidenceBindings,
  now: Date = new Date()
): Promise<StepUpEvidenceConsumeResult> {
  const verified = verifyStepUpEvidence(authority, token, bindings, now)
  if (!verified.ok) {
    return verified
  }

  const { keyMaterial } = getAuthoritySecrets(authority)
  const digests = bindingDigests(keyMaterial, bindings)
  const consumed = await getReplayRepository(authority).consume(ctx, {
    jti: verified.payload.jti,
    actionFamily: bindings.actionFamily,
    userBindingDigest: digests.userBindingDigest,
    sessionBindingDigest: digests.sessionBindingDigest,
    now,
  })

  if (!consumed.ok) {
    return { ok: false, reason: "replay_unavailable" }
  }

  if (consumed.value.outcome === "replay_denied") {
    return { ok: false, reason: "replay_denied" }
  }

  return { ok: true, payload: verified.payload }
}
