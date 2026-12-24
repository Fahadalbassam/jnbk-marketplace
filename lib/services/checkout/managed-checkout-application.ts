import "server-only"
import { randomUUID } from "node:crypto"
import type { MongoClient } from "mongodb"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  offerActionRequestSchema,
  offerIdSchema,
  type ManagedCheckoutV1,
  type ManagedOfferCommandResultV1,
} from "@/lib/contracts/services/managed-offer-v1"
import {
  createCheckoutRequestSchema,
  publicationSelectionSchema,
  publicationCheckoutV2Schema,
  publicationCheckoutV3Schema,
  type CheckoutPreparationV1,
  type CheckoutCommandResultV1,
  type ManagedCheckoutV2,
} from "@/lib/contracts/services/managed-checkout-v2"
import {
  CheckoutSelectionError,
  preparePublicationTerms,
  publicationSourceToken,
  publicationCheckoutSnapshotV3Schema,
  modelPublicationTerms,
  publicationFulfillmentSnapshot,
  checkoutReleaseSet,
} from "@/lib/domain/services/checkout/publication-selection"
import {
  checkoutRetention,
  isPublicationCheckoutPolicyUsable,
  type PublicationCheckoutPolicy,
} from "@/lib/domain/services/checkout/policy"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import type {
  ManagedServiceCheckoutRepository,
  PublicationCheckoutRecord,
} from "@/lib/db/repositories/managed-service-checkout.repository"
import type { ManagedServiceAuthorityRepository } from "@/lib/db/repositories/managed-service-authority.repository"
import type {
  RepositoryContext,
  TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { ManagedOfferCommandIdentity } from "@/lib/db/repositories/managed-service-offer.repository"
import {
  readManagedCheckout,
  cancelManagedCheckout,
  runManagedServiceTransaction,
  ManagedServiceCommandDenied,
  type ManagedOfferDependencies,
  type ManagedOfferResult,
  type ManagedOfferFailureCode,
} from "@/lib/services/offers/managed-offer-application"
import { evaluateFulfillmentReadiness } from "@/lib/domain/services/fulfillment/fulfillment"
import { isManagedOfferPolicyUsable } from "@/lib/domain/services/offers/policy"

export type ManagedCheckoutDependencies = Readonly<{
  client: MongoClient
  checkouts: ManagedServiceCheckoutRepository
  authority: ManagedServiceAuthorityRepository
  legacy: ManagedOfferDependencies
  policy: () => PublicationCheckoutPolicy | null
  ownedTestPolicy: boolean
  environment: "test" | "development" | "production"
  now: () => Date
}>
function deny(code: ManagedOfferFailureCode): never {
  throw new ManagedServiceCommandDenied(code)
}
function policyFor(deps: ManagedCheckoutDependencies, now: Date) {
  const p = deps.policy()
  return isPublicationCheckoutPolicyUsable(
    p,
    deps.environment,
    now,
    deps.ownedTestPolicy
  )
    ? p
    : null
}
// Both source families use the same actor, transaction, retry and uncertainty boundary.
async function transaction<T>(
  ctx: RepositoryContext,
  deps: ManagedCheckoutDependencies,
  run: (tx: TransactionalRepositoryContext) => Promise<T>
): Promise<ManagedOfferResult<T>> {
  return runManagedServiceTransaction(ctx, deps, async (tx) => {
    try {
      return await run(tx)
    } catch (error) {
      if (error instanceof CheckoutSelectionError) deny(error.code)
      throw error
    }
  })
}
export async function prepareManagedCheckout(
  ctx: RepositoryContext,
  raw: unknown,
  deps: ManagedCheckoutDependencies
): Promise<ManagedOfferResult<CheckoutPreparationV1>> {
  const parsed = publicationSelectionSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, code: "VALIDATION_FAILED" }
  return transaction(ctx, deps, async (tx) => {
    const selection = parsed.data,
      now = deps.now()
    const authority = await deps.authority.resolvePublication(
      tx,
      selection.serviceId,
      now
    )
    const sourceMode =
      authority?.source.snapshot.snapshot.content.fulfillmentIntent?.mode ??
      null
    const unavailable = (
      availability: CheckoutPreparationV1["availability"]
    ): CheckoutPreparationV1 => ({
      selection,
      publicationRevision: authority?.binding.publicationRevision ?? null,
      terms: null,
      selectableExtraKeys: [],
      availability,
      paymentReadiness: "unavailable",
      fulfillment: {
        mode: sourceMode,
        readiness: evaluateFulfillmentReadiness({
          mode: sourceMode,
          sourceCurrent: true,
          providerAvailable: !!authority,
          policyAvailable: availability !== "POLICY_UNAVAILABLE",
        }),
      },
    })
    if (!authority) return unavailable("COMMERCE_UNAVAILABLE")
    if (
      selection.sourceToken !==
      publicationSourceToken(authority.source.snapshot)
    )
      deny("VERSION_CONFLICT")
    const policy = policyFor(deps, now)
    if (!policy) return unavailable("POLICY_UNAVAILABLE")
    try {
      const terms = modelPublicationTerms(
        authority.source.snapshot,
        selection,
        policy,
        deps.environment
      )
      const fulfillment = {
        mode: terms.fulfillmentMode,
        readiness: evaluateFulfillmentReadiness({
          mode: terms.fulfillmentMode,
          policyAvailable: true,
          sourceCurrent: true,
          providerAvailable: true,
        }),
      }
      const selectableExtraKeys =
        authority.source.snapshot.snapshot.content.extras
          .filter((extra) => {
            if (selection.extraKeys.includes(extra.extraKey)) return true
            try {
              preparePublicationTerms(
                authority.source.snapshot,
                {
                  ...selection,
                  extraKeys: [...selection.extraKeys, extra.extraKey].sort(),
                },
                policy,
                deps.environment
              )
              return true
            } catch (error) {
              if (error instanceof CheckoutSelectionError) return false
              throw error
            }
          })
          .map((extra) => extra.extraKey)
      return {
        selection,
        publicationRevision: authority.binding.publicationRevision,
        terms,
        selectableExtraKeys,
        availability:
          fulfillment.readiness === "READY"
            ? "available"
            : "FULFILLMENT_UNAVAILABLE",
        paymentReadiness: "unavailable",
        fulfillment,
      }
    } catch (error) {
      if (
        error instanceof CheckoutSelectionError &&
        ["POLICY_UNAVAILABLE", "FULFILLMENT_UNAVAILABLE"].includes(error.code)
      )
        return unavailable(
          error.code as "POLICY_UNAVAILABLE" | "FULFILLMENT_UNAVAILABLE"
        )
      throw error
    }
  })
}
function result(
  record: PublicationCheckoutRecord,
  replayed = false
): CheckoutCommandResultV1 {
  return {
    sessionId: record.sessionId,
    version: record.version,
    snapshotHash: record.snapshotHash,
    replayed,
  }
}
async function replay(
  tx: TransactionalRepositoryContext,
  identity: ManagedOfferCommandIdentity,
  deps: ManagedCheckoutDependencies
) {
  const prior = await deps.checkouts.readCommand(tx, identity, deps.now())
  if (!prior) return null
  if (prior.requestDigest !== identity.requestDigest)
    deny("IDEMPOTENCY_CONFLICT")
  const record = await deps.checkouts.find(
    tx,
    prior.result.sessionId,
    deps.now()
  )
  if (!record || record.snapshotHash !== prior.result.snapshotHash)
    deny("RESOURCE_NOT_FOUND")
  // Durable result is never changed by current catalogue/policy/clock; access is current.
  return { ...prior.result, replayed: true }
}
async function complete(
  tx: TransactionalRepositoryContext,
  record: PublicationCheckoutRecord,
  identity: ManagedOfferCommandIdentity,
  now: Date,
  deps: ManagedCheckoutDependencies,
  replayed = false
) {
  const value = result(record, replayed)
  const retention = {
    retentionClass: "managed_service_idempotency" as const,
    retentionPolicyVersion: record.retention.retentionPolicyVersion,
    legalHold: false,
    purgeAfter: record.evidenceHorizons.retryUntil,
  }
  const purgeAfter = new Date(
    Math.min(
      retention.purgeAfter.getTime(),
      record.retention.purgeAfter.getTime()
    )
  )
  if (purgeAfter <= now) deny("POLICY_UNAVAILABLE")
  await deps.checkouts.audit(
    tx,
    identity,
    value,
    {
      ...retention,
      retentionClass: "managed_service_audit",
      purgeAfter: record.evidenceHorizons.auditUntil,
    },
    now
  )
  await deps.checkouts.completeCommand(
    tx,
    identity,
    value,
    { ...retention, purgeAfter },
    now
  )
  return value
}
export async function createManagedCheckout(
  ctx: RepositoryContext,
  raw: unknown,
  keyFingerprint: string,
  deps: ManagedCheckoutDependencies
): Promise<ManagedOfferResult<CheckoutCommandResultV1>> {
  const parsed = createCheckoutRequestSchema.safeParse(raw)
  if (!parsed.success || !/^[a-f0-9]{64}$/u.test(keyFingerprint))
    return { ok: false, code: "VALIDATION_FAILED" }
  const { intentId, ...selection } = parsed.data
  const identity = {
    operation: "managed.service.checkout.create",
    keyFingerprint,
    requestDigest: digestCanonicalRequest(parsed.data),
  }
  const selectionDigest = digestCanonicalRequest(selection)
  return transaction(ctx, deps, async (tx) => {
    const prior = await replay(tx, identity, deps)
    if (prior) return prior
    const now = deps.now()
    const existing = await deps.checkouts.findIntent(tx, intentId, now)
    if (existing) {
      if (existing.selectionDigest !== selectionDigest)
        deny("IDEMPOTENCY_CONFLICT")
      await deps.authority.fenceActorAction(tx, now)
      return complete(tx, existing, identity, now, deps, true)
    }
    const policy = policyFor(deps, now)
    if (!policy) deny("POLICY_UNAVAILABLE")
    const authority = await deps.authority.resolvePublication(
      tx,
      selection.serviceId,
      now
    )
    if (!authority) deny("COMMERCE_UNAVAILABLE")
    const source = authority.source.snapshot
    const terms = preparePublicationTerms(
      source,
      selection,
      policy,
      deps.environment
    )
    const releases = source.snapshot.releaseAuthority
    const snapshot = publicationCheckoutSnapshotV3Schema.parse({
      schemaVersion: 3,
      canonicalizationVersion: source.canonicalizationVersion,
      sourceKind: "publication",
      binding: {
        ...authority.binding,
        sourceToken: publicationSourceToken(source),
      },
      terms,
      fulfillment: publicationFulfillmentSnapshot(source, terms),
      provenance: {
        sourceSchemaVersion: 2,
        resolvedSchemaHash: source.resolvedSchemaSnapshotHash,
        releaseSet: checkoutReleaseSet(source),
        sourcePolicyVersions: source.snapshot.policyAuthority,
        gigSchemaId: releases.gigSchema.id,
        gigSchemaVersion: releases.gigSchema.version,
        gigSchemaArtifactSha256: releases.gigSchema.artifactSha256,
        bundleId: releases.bundle.id,
        bundleVersion: releases.bundle.version,
        bundleArtifactSha256: releases.bundle.artifactSha256,
        sourcePricingPolicyVersion:
          source.snapshot.policyAuthority.pricingPolicyVersion,
        checkoutPolicyVersion: policy.version,
        retentionPolicyVersion: policy.retention.version,
      },
      frozenAt: now.toISOString(),
    })
    const record: PublicationCheckoutRecord = {
      sessionId: randomUUID(),
      sourceKind: "publication",
      clientUserId: ctx.actorUserId,
      providerUserId: authority.binding.providerUserId,
      intentId,
      selectionDigest,
      snapshot,
      snapshotHash: hashCanonicalJson(snapshot),
      state: "draft",
      version: 1,
      createdAt: now,
      expiresAt: new Date(now.getTime() + policy.checkoutLifetimeMs),
      cancelledAt: null,
      retention: checkoutRetention(policy, "managed_service_checkout", now),
      evidenceHorizons: {
        retryUntil: new Date(now.getTime() + policy.retention.idempotencyMs),
        auditUntil: new Date(now.getTime() + policy.retention.auditMs),
      },
    }
    await authority.fence()
    await deps.checkouts.insert(tx, record)
    return complete(tx, record, identity, now, deps)
  })
}
export async function readServiceCheckout(
  ctx: RepositoryContext,
  id: string,
  deps: ManagedCheckoutDependencies,
  representation: 1 | 2 = 2
): Promise<ManagedOfferResult<ManagedCheckoutV2 | ManagedCheckoutV1>> {
  if (!offerIdSchema.safeParse(id).success)
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  const kind = await deps.checkouts.sourceKind(ctx, id)
  if (kind === "custom_offer") {
    const legacy = await readManagedCheckout(ctx, id, deps.legacy)
    if (!legacy.ok || representation === 1) return legacy
    return transaction(ctx, deps, async (tx) => {
      const now = deps.now(),
        record = await deps.legacy.offers.findCheckout(tx, id, now)
      if (!record) deny("RESOURCE_NOT_FOUND")
      const current = await deps.authority.resolvePublication(
        tx,
        record.snapshot.binding.serviceId,
        now
      )
      const policy = deps.legacy.policy(),
        mode = record.snapshot.terms.fulfillmentMode
      return {
        schemaVersion: 3 as const,
        sourceKind: "custom_offer" as const,
        checkout: legacy.value,
        fulfillment: {
          mode,
          readiness: evaluateFulfillmentReadiness({
            mode,
            sourceCurrent:
              record.state === "draft" &&
              record.expiresAt > now &&
              (!current ||
                current.binding.publicationHash ===
                  record.snapshot.binding.publicationHash),
            providerAvailable: !!current,
            policyAvailable:
              isManagedOfferPolicyUsable(
                policy,
                deps.environment,
                now,
                deps.legacy.ownedTestPolicy
              ) &&
              policy!.version === record.snapshot.policyVersion &&
              policy!.allowedFulfillmentModes.includes(mode),
          }),
        },
      }
    })
  }
  return transaction(ctx, deps, async (tx) => {
    const now = deps.now(),
      record = await deps.checkouts.find(tx, id, now)
    if (!record) deny("RESOURCE_NOT_FOUND")
    const state =
      record.state === "cancelled"
        ? "cancelled"
        : now >= record.expiresAt
          ? "expired"
          : "draft"
    const policy = policyFor(deps, now),
      binding = record.snapshot.binding
    const current = await deps.authority.resolvePublication(
      tx,
      binding.serviceId,
      now
    )
    const fulfillment = {
      mode: record.snapshot.terms.fulfillmentMode,
      readiness: evaluateFulfillmentReadiness({
        mode: record.snapshot.terms.fulfillmentMode,
        sourceCurrent:
          state === "draft" &&
          (!current ||
            current.binding.publicationHash === binding.publicationHash),
        providerAvailable: !!current,
        policyAvailable:
          !!policy &&
          policy.version === record.snapshot.provenance.checkoutPolicyVersion,
      }),
    }
    const schema =
      record.snapshot.schemaVersion === 3
        ? publicationCheckoutV3Schema
        : publicationCheckoutV2Schema
    return schema.parse({
      schemaVersion: record.snapshot.schemaVersion,
      ...(record.snapshot.schemaVersion === 3 ? { fulfillment } : {}),
      sourceKind: "publication",
      sessionId: id,
      snapshotHash: record.snapshotHash,
      state,
      terms: record.snapshot.terms,
      source: {
        serviceId: binding.serviceId,
        publicationRevision: binding.publicationRevision,
        title: binding.sourceTitle,
      },
      provider: { role: "provider", displayName: binding.providerDisplayName },
      createdAt: record.createdAt.toISOString(),
      expiresAt: record.expiresAt.toISOString(),
      paymentReadiness: "unavailable",
      fees: null,
      tax: null,
      payableTotal: null,
      canCancel:
        state === "draft" &&
        !!policy &&
        policy.version === record.snapshot.provenance.checkoutPolicyVersion &&
        policy.retention.version === record.retention.retentionPolicyVersion &&
        record.retention.purgeAfter > now &&
        record.evidenceHorizons.retryUntil > now,
      version: record.version,
    })
  })
}
export async function cancelServiceCheckout(
  ctx: RepositoryContext,
  id: string,
  raw: unknown,
  keyFingerprint: string,
  deps: ManagedCheckoutDependencies
): Promise<
  ManagedOfferResult<CheckoutCommandResultV1 | ManagedOfferCommandResultV1>
> {
  if (!offerIdSchema.safeParse(id).success)
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  const parsed = offerActionRequestSchema.safeParse(raw)
  if (!parsed.success || !/^[a-f0-9]{64}$/u.test(keyFingerprint))
    return { ok: false, code: "VALIDATION_FAILED" }
  if ((await deps.checkouts.sourceKind(ctx, id)) === "custom_offer")
    return cancelManagedCheckout(ctx, id, raw, keyFingerprint, deps.legacy)
  const identity = {
    operation: "managed.service.checkout.cancel",
    keyFingerprint,
    requestDigest: digestCanonicalRequest({ id, ...parsed.data }),
  }
  return transaction(ctx, deps, async (tx) => {
    const prior = await replay(tx, identity, deps)
    if (prior) return prior
    const now = deps.now(),
      record = await deps.checkouts.find(tx, id, now)
    if (!record) deny("RESOURCE_NOT_FOUND")
    const policy = policyFor(deps, now)
    if (
      !policy ||
      policy.version !== record.snapshot.provenance.checkoutPolicyVersion ||
      policy.retention.version !== record.retention.retentionPolicyVersion
    )
      deny("POLICY_UNAVAILABLE")
    if (
      record.version !== parsed.data.expectedVersion ||
      record.snapshotHash !== parsed.data.snapshotHash
    )
      deny("VERSION_CONFLICT")
    if (record.state !== "draft" || now >= record.expiresAt)
      deny("RESOURCE_STATE_INVALID")
    await deps.authority.fenceActorAction(tx, now)
    const cancelled = await deps.checkouts.cancel(tx, record, now)
    return complete(tx, cancelled, identity, now, deps)
  })
}
