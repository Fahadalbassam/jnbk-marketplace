import "server-only"
import { randomUUID } from "node:crypto"
import type { Db } from "mongodb"
import { z } from "zod"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import { offerIdSchema } from "@/lib/contracts/services/managed-offer-v1"
import {
  requirementsStartSchema,
  requirementsActionSchema,
  requirementsSaveSchema,
  requirementsSubmitSchema,
  requirementsClientDtoSchema,
  requirementsCommandResultSchema,
  type RequirementsClientDto,
  type RequirementsCommandResult,
  type RequirementsOperation,
  type RequirementsDefinitionSnapshot,
} from "@/lib/contracts/services/managed-requirements-v2"
import { ClientBriefRepository } from "@/lib/db/repositories/client-brief.repository"
import { ClientBriefSubmissionRepository } from "@/lib/db/repositories/client-brief-submission.repository"
import { runConversationTransaction } from "@/lib/db/repositories/conversation-transaction"
import {
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  assertSafeDefinitions,
  customOfferDefinitions,
  definitionHash,
  requireCondition,
  RequirementsError,
  validateRequirementAnswers,
  type RequirementsFailure,
} from "@/lib/domain/services/requirements/definitions"
import { projectRequirementsReadiness } from "@/lib/domain/services/requirements/handoff"
import {
  requirementsCheckoutBindingSchema,
  requirementsCopyEvidence,
  type ManagedClientBrief,
  type ManagedClientBriefSubmission,
  type RequirementsCheckoutBinding,
} from "@/lib/domain/services/requirements/persistence"
import { resolveProductionRequirementsPolicy } from "@/lib/domain/services/requirements/retention"
import type { ManagedCheckoutDependencies } from "@/lib/services/checkout/managed-checkout-application"
import { frozenPublicationRequirements } from "./frozen-brief-source"
import { resolveRequirementsTestPolicy } from "./requirements-test-policy-seam"

export type RequirementsDependencies = Readonly<{
  checkout: ManagedCheckoutDependencies
  db: Db
  briefs: ClientBriefRepository
  submissions: ClientBriefSubmissionRepository
}>
export function createRequirementsDependencies(
  checkout: ManagedCheckoutDependencies,
  db: Db
): RequirementsDependencies {
  return {
    checkout,
    db,
    briefs: new ClientBriefRepository({ db }),
    submissions: new ClientBriefSubmissionRepository({ db }),
  }
}
export type RequirementsResult<T> =
  { ok: true; value: T } | { ok: false; code: RequirementsFailure }
type CheckoutAuthority = {
  binding: RequirementsCheckoutBinding
  version: number
  eligible: boolean
  expiresAt: Date
  definitions: RequirementsDefinitionSnapshot
}
function policy(deps: RequirementsDependencies) {
  return (
    resolveRequirementsTestPolicy(deps.checkout.client) ??
    resolveProductionRequirementsPolicy()
  )
}
async function transaction<T>(
  ctx: RepositoryContext,
  deps: RequirementsDependencies,
  run: (tx: TransactionalRepositoryContext) => Promise<T>
): Promise<RequirementsResult<T>> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let denied: RequirementsFailure | null = null,
      collision = false
    const outcome = await runConversationTransaction(
      deps.checkout.client,
      ctx,
      async (tx) => {
        denied = null
        collision = false
        try {
          requireCondition(
            await deps.checkout.authority.authorizeActor(
              tx,
              deps.checkout.now()
            ),
            "RESOURCE_NOT_FOUND"
          )
          return repositorySuccess(await run(tx))
        } catch (error) {
          rethrowMongoTransactionControlError(error)
          if (error instanceof RequirementsError) denied = error.code
          else if (isMongoDuplicateKeyError(error)) collision = true
          else denied = "DEPENDENCY_UNAVAILABLE"
          return repositoryFailure(
            "STATE_CONFLICT",
            "Requirements action unavailable"
          )
        }
      }
    )
    if (outcome.ok) return { ok: true, value: outcome.value }
    if (outcome.mayHaveCommitted)
      return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
    if (denied) return { ok: false, code: denied }
    if (!collision) return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }
  return { ok: false, code: "VERSION_CONFLICT" }
}
async function checkoutAuthority(
  ctx: RepositoryContext,
  id: string,
  deps: RequirementsDependencies,
  stored?: ManagedClientBrief | null
): Promise<CheckoutAuthority> {
  const now = deps.checkout.now(),
    kind = await deps.checkout.checkouts.sourceKind(ctx, id)
  requireCondition(kind, "RESOURCE_NOT_FOUND")
  const record =
    kind === "publication"
      ? await deps.checkout.checkouts.find(ctx, id, now)
      : await deps.checkout.legacy.offers.findCheckout(ctx, id, now)
  requireCondition(record, "RESOURCE_NOT_FOUND")
  if (!("sourceKind" in record)) {
    const offer = await deps.checkout.legacy.offers.findOffer(
      ctx,
      record.offerId,
      now
    )
    requireCondition(
      offer &&
        offer.checkoutSessionId === id &&
        offer.state === "accepted" &&
        offer.snapshotHash === record.snapshotHash &&
        offer.binding.clientUserId === record.clientUserId &&
        offer.binding.providerUserId === record.providerUserId,
      "RESOURCE_NOT_FOUND"
    )
  }
  const source = record.snapshot.binding
  const binding = requirementsCheckoutBindingSchema.parse({
    checkoutSessionId: id,
    checkoutSchemaVersion: kind === "publication" ? 2 : 1,
    checkoutSourceKind: kind,
    checkoutSnapshotHash: record.snapshotHash,
    clientUserId: record.clientUserId,
    providerUserId: record.providerUserId,
    serviceId: source.serviceId,
    publicationId: source.publicationId,
    publicationRevision: source.publicationRevision,
    publicationSnapshotHash: source.publicationHash,
    offerId: "offerId" in record ? record.offerId : null,
    offerRevision: "revision" in record ? record.revision : null,
    conversationId: "conversationId" in record ? record.conversationId : null,
  })
  requireCondition(
    binding.clientUserId === ctx.actorUserId,
    "RESOURCE_NOT_FOUND"
  )
  if (stored)
    requireCondition(
      hashCanonicalJson(stored.binding) === hashCanonicalJson(binding),
      "DEPENDENCY_UNAVAILABLE"
    )
  if (stored && "sourceKind" in record) {
    const ref = record.snapshot.provenance.releaseSet.briefSchema
    requireCondition(
      hashCanonicalJson(stored.requirementsDefinitionSnapshot.sourceRef) ===
        hashCanonicalJson({
          id: ref.id,
          version: ref.version,
          digest: `sha256:${ref.artifactSha256}`,
        }),
      "DEPENDENCY_UNAVAILABLE"
    )
  }
  // Once started, the exact normalized source is already frozen in the head.
  const definitions =
    stored?.requirementsDefinitionSnapshot ??
    ("sourceKind" in record
      ? await frozenPublicationRequirements(record.snapshot)
      : customOfferDefinitions({
          offerId: record.offerId,
          revision: record.revision,
          hash: record.snapshotHash,
          requirements: record.snapshot.terms.requirements,
        }))
  return {
    binding,
    version: record.version,
    eligible: record.state === "draft" && record.expiresAt > now,
    expiresAt: record.expiresAt,
    definitions,
  }
}
async function submissionFor(
  ctx: RepositoryContext,
  head: ManagedClientBrief | null,
  deps: RequirementsDependencies
) {
  if (!head?.latestSubmissionId) return null
  const result = await deps.submissions.findManagedByOwner(
    ctx,
    head._id,
    head.latestSubmissionId
  )
  requireCondition(
    result &&
      result.snapshotHash === head.latestSubmissionSnapshotHash &&
      result.revision === head.latestSubmissionRevision,
    "DEPENDENCY_UNAVAILABLE"
  )
  return result
}
function safeResult(
  head: ManagedClientBrief,
  replayed = false
): RequirementsCommandResult {
  return requirementsCommandResultSchema.parse({
    briefId: head._id,
    checkoutSessionId: head.binding.checkoutSessionId,
    version: head.version,
    state: head.state,
    submissionId: head.latestSubmissionId,
    revision: head.latestSubmissionRevision,
    submissionSnapshotHash: head.latestSubmissionSnapshotHash,
    replayed,
  })
}
function dto(
  authority: CheckoutAuthority,
  head: ManagedClientBrief | null,
  submission: ManagedClientBriefSubmission | null,
  deps: RequirementsDependencies
): RequirementsClientDto {
  const required = authority.definitions.definitions.some((d) => d.required),
    requiredFileUnavailable = authority.definitions.definitions.some(
      (d) => d.required && d.inputType === "upload_ids"
    )
  let safe = true,
    complete = false
  try {
    assertSafeDefinitions(authority.definitions)
  } catch {
    safe = false
  }
  try {
    validateRequirementAnswers(head?.answers ?? [], authority.definitions, true)
    complete = true
  } catch {}
  const available = Boolean(policy(deps)),
    mutable = authority.eligible && available && safe
  const readiness = safe
    ? projectRequirementsReadiness({
        head,
        submission,
        required,
        complete,
        eligible: authority.eligible,
        policy: available,
        requiredFileUnavailable,
        payment: "NO_ATTEMPT",
      })
    : "PROHIBITED_REQUIREMENT"
  return requirementsClientDtoSchema.parse({
    checkoutSessionId: authority.binding.checkoutSessionId,
    checkoutVersion: authority.version,
    briefId: head?._id ?? null,
    state: head?.state ?? null,
    version: head?.version ?? null,
    readiness,
    definitions: safe
      ? authority.definitions.definitions.map(
          ({ sourceKind, sourceKey, ...d }) => {
            void sourceKind
            void sourceKey
            return d
          }
        )
      : [],
    answers: head?.answers ?? [],
    latestSubmission: submission
      ? {
          submissionId: submission._id,
          revision: submission.revision,
          snapshotHash: submission.snapshotHash,
          submittedAt: submission.createdAt.toISOString(),
        }
      : null,
    canStart: mutable && !head && authority.definitions.definitions.length > 0,
    canSave: mutable && head?.state === "DRAFT",
    canSubmit:
      mutable &&
      head?.state === "DRAFT" &&
      complete &&
      !requiredFileUnavailable,
    canAmend:
      mutable && (head?.state === "SUBMITTED" || head?.state === "WITHDRAWN"),
    canWithdraw: mutable && head?.state === "SUBMITTED",
    attachmentCapability: "unavailable",
    copy: requirementsCopyEvidence,
  })
}
export function readRequirements(
  ctx: RepositoryContext,
  resource: Readonly<{ kind: "checkout" | "brief"; id: string }>,
  deps: RequirementsDependencies
): Promise<RequirementsResult<RequirementsClientDto>> {
  if (!offerIdSchema.safeParse(resource.id).success)
    return Promise.resolve({ ok: false, code: "RESOURCE_NOT_FOUND" })
  return transaction(ctx, deps, async (tx) => {
    const head =
      resource.kind === "brief"
        ? await deps.briefs.findManagedByOwner(tx, resource.id)
        : await deps.briefs.findManagedByCheckout(tx, resource.id)
    requireCondition(resource.kind !== "brief" || head, "RESOURCE_NOT_FOUND")
    const authority = await checkoutAuthority(
      tx,
      head?.binding.checkoutSessionId ?? resource.id,
      deps,
      head
    )
    return dto(authority, head, await submissionFor(tx, head, deps), deps)
  })
}
const commandRecordSchema = z
  .object({
    _id: offerIdSchema,
    schemaVersion: z.literal(2),
    recordType: z.literal("managed_requirements_command_v2"),
    actorUserId: offerIdSchema,
    operation: z.string().max(128),
    keyFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
    requestDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    state: z.literal("COMPLETED"),
    resourceId: offerIdSchema,
    safeResponseRef: requirementsCommandResultSchema,
    createdAt: z.date(),
    retentionPolicyVersion: z.string(),
    evidenceRetainUntil: z.date(),
    purgeAfter: z.null(),
  })
  .strict()
async function fenceCheckout(
  tx: TransactionalRepositoryContext,
  a: CheckoutAuthority,
  deps: RequirementsDependencies
) {
  const now = deps.checkout.now()
  const result = await deps.db.collection("checkout_sessions").updateOne(
    {
      _id: a.binding.checkoutSessionId as never,
      commerceDomain: "services_managed",
      schemaVersion: a.binding.checkoutSchemaVersion,
      clientUserId: tx.actorUserId,
      snapshotHash: a.binding.checkoutSnapshotHash,
      state: "draft",
      version: a.version,
      expiresAt: { $gt: now },
      $expr: { $gt: ["$expiresAt", "$$NOW"] },
      $or: [
        { requirementsMutationFence: { $exists: false } },
        { requirementsMutationFence: { $lt: Number.MAX_SAFE_INTEGER } },
      ],
    },
    { $inc: { requirementsMutationFence: 1 } },
    { session: tx.session }
  )
  requireCondition(result.modifiedCount === 1, "CHECKOUT_UNAVAILABLE")
}
/** There is no payment subsystem in P5F. Future activation must replace the
 * fixed no-attempt build boundary with an authoritative transactional adapter. */
export async function executeRequirementsCommand(
  ctx: RepositoryContext,
  operation: RequirementsOperation,
  resourceId: string,
  raw: unknown,
  keyFingerprint: string,
  deps: RequirementsDependencies
): Promise<RequirementsResult<RequirementsCommandResult>> {
  const schema =
    operation === "start"
      ? requirementsStartSchema
      : operation === "save"
        ? requirementsSaveSchema
        : operation === "submit"
          ? requirementsSubmitSchema
          : requirementsActionSchema
  const parsed = schema.safeParse(raw)
  if (
    !parsed.success ||
    !offerIdSchema.safeParse(resourceId).success ||
    !/^[a-f0-9]{64}$/u.test(keyFingerprint)
  )
    return { ok: false, code: "VALIDATION_FAILED" }
  const body = parsed.data,
    action = `managed.service.requirements.${operation}`,
    requestDigest = digestCanonicalRequest({ resourceId, body })
  return transaction(ctx, deps, async (tx) => {
    const now = deps.checkout.now()
    const priorRaw = await deps.db
      .collection("unsafe_command_idempotency")
      .findOne(
        { actorUserId: ctx.actorUserId, operation: action, keyFingerprint },
        { session: tx.session }
      )
    if (priorRaw) {
      const prior = commandRecordSchema.safeParse(priorRaw)
      requireCondition(prior.success, "DEPENDENCY_UNAVAILABLE")
      requireCondition(
        prior.data.requestDigest === requestDigest,
        "IDEMPOTENCY_CONFLICT"
      )
      requireCondition(prior.data.evidenceRetainUntil > now, "STATE_CONFLICT")
      const head = await deps.briefs.findManagedByOwner(
        tx,
        prior.data.safeResponseRef.briefId
      )
      requireCondition(
        head &&
          head.binding.checkoutSessionId ===
            prior.data.safeResponseRef.checkoutSessionId,
        "RESOURCE_NOT_FOUND"
      )
      await checkoutAuthority(tx, head.binding.checkoutSessionId, deps, head)
      return { ...prior.data.safeResponseRef, replayed: true }
    }
    const selectedPolicy = policy(deps)
    requireCondition(selectedPolicy, "POLICY_UNAVAILABLE")
    let head =
      operation === "start"
        ? await deps.briefs.findManagedByCheckout(tx, resourceId)
        : await deps.briefs.findManagedByOwner(tx, resourceId)
    requireCondition(operation === "start" || head, "RESOURCE_NOT_FOUND")
    const authority = await checkoutAuthority(
      tx,
      head?.binding.checkoutSessionId ?? resourceId,
      deps,
      head
    )
    requireCondition(authority.eligible, "CHECKOUT_UNAVAILABLE")
    assertSafeDefinitions(authority.definitions)
    requireCondition(
      authority.definitions.definitions.length > 0,
      "STATE_CONFLICT"
    )
    if (operation === "start")
      requireCondition(
        "expectedCheckoutVersion" in body &&
          body.expectedCheckoutVersion === authority.version,
        "VERSION_CONFLICT"
      )
    else
      requireCondition(
        head &&
          "expectedVersion" in body &&
          body.expectedVersion === head.version,
        "VERSION_CONFLICT"
      )
    let next = head
    if (operation === "start" && !head) {
      next = {
        _id: randomUUID(),
        schemaVersion: 2,
        buyerUserId: ctx.actorUserId,
        serviceId: authority.binding.serviceId,
        binding: authority.binding,
        requirementsDefinitionSnapshot: authority.definitions,
        requirementsDefinitionSnapshotHash: definitionHash(
          authority.definitions
        ),
        answers: [],
        state: "DRAFT",
        latestSubmissionId: null,
        latestSubmissionRevision: 0,
        latestSubmissionSnapshotHash: null,
        externalWorkspaceId: null,
        createIdempotencyKeyDigest: keyFingerprint,
        collectionNoticeVersion:
          requirementsCopyEvidence.collectionNoticeVersion,
        collectionNoticeDigest: requirementsCopyEvidence.collectionNoticeDigest,
        createdAt: now,
        updatedAt: now,
        lastMeaningfulMutationAt: now,
        version: 1,
        deletionState: "active",
        deletedAt: null,
        retentionClass: "client-requirements-draft-v1",
        retentionPolicyVersion: selectedPolicy.version,
        purgeAfter: new Date(
          now.getTime() + selectedPolicy.draftDays * 86400000
        ),
        legalHold: [],
      }
    } else if (operation !== "start") {
      requireCondition(head, "RESOURCE_NOT_FOUND")
      if (operation === "save") {
        requireCondition(head.state === "DRAFT", "STATE_CONFLICT")
        requireCondition("answers" in body)
        const answers = validateRequirementAnswers(
          body.answers,
          authority.definitions
        )
        requireCondition(
          !answers.some(
            (a) => a.value.kind === "upload_ids" && a.value.uploadIds.length > 0
          ),
          "ATTACHMENT_PURPOSE_UNAVAILABLE"
        )
        if (hashCanonicalJson(answers) !== hashCanonicalJson(head.answers))
          next = {
            ...head,
            answers,
            version: head.version + 1,
            updatedAt: now,
            lastMeaningfulMutationAt: now,
            purgeAfter: new Date(
              now.getTime() + selectedPolicy.draftDays * 86400000
            ),
          }
      } else if (operation === "amend") {
        requireCondition(
          head.state === "SUBMITTED" || head.state === "WITHDRAWN",
          "STATE_CONFLICT"
        )
        next = {
          ...head,
          state: "DRAFT",
          version: head.version + 1,
          updatedAt: now,
          lastMeaningfulMutationAt: now,
          retentionClass: "client-requirements-draft-v1",
          purgeAfter: new Date(
            now.getTime() + selectedPolicy.draftDays * 86400000
          ),
        }
      } else if (operation === "withdraw") {
        requireCondition(head.state === "SUBMITTED", "STATE_CONFLICT")
        next = {
          ...head,
          state: "WITHDRAWN",
          version: head.version + 1,
          updatedAt: now,
          purgeAfter: null,
        }
      } else {
        requireCondition(head.state === "DRAFT", "STATE_CONFLICT")
        requireCondition(
          "expectedNoticeVersion" in body &&
            body.expectedNoticeVersion ===
              requirementsCopyEvidence.collectionNoticeVersion &&
            "expectedDeclarationVersion" in body &&
            body.expectedDeclarationVersion ===
              requirementsCopyEvidence.submissionDeclarationVersion,
          "COPY_CHANGED"
        )
        requireCondition(
          !authority.definitions.definitions.some(
            (d) => d.required && d.inputType === "upload_ids"
          ),
          "ATTACHMENT_PURPOSE_UNAVAILABLE"
        )
        const answers = validateRequirementAnswers(
          head.answers,
          authority.definitions,
          true
        )
        requireCondition(
          !answers.some(
            (a) => a.value.kind === "upload_ids" && a.value.uploadIds.length > 0
          ),
          "ATTACHMENT_PURPOSE_UNAVAILABLE"
        )
        const id = randomUUID(),
          revision = head.latestSubmissionRevision + 1,
          snapshot = {
            contractVersion: "managed-requirements-submission-v2" as const,
            canonicalizationVersion: "jnbk-json-c14n-v1" as const,
            submissionId: id,
            briefId: head._id,
            revision,
            sourceHeadVersion: head.version,
            predecessorSubmissionId: head.latestSubmissionId,
            actorUserId: ctx.actorUserId,
            binding: head.binding,
            requirementsDefinitionSnapshot: head.requirementsDefinitionSnapshot,
            requirementsDefinitionSnapshotHash:
              head.requirementsDefinitionSnapshotHash,
            answers,
            copy: requirementsCopyEvidence,
            submittedAt: now.toISOString(),
            retentionPolicyVersion: selectedPolicy.version,
          },
          snapshotHash = hashCanonicalJson(snapshot)
        await deps.submissions.insertManaged(tx, {
          _id: id,
          schemaVersion: 2,
          briefId: head._id,
          buyerUserId: ctx.actorUserId,
          serviceId: head.serviceId,
          revision,
          sourceHeadVersion: head.version,
          snapshot,
          snapshotHash,
          createdAt: now,
          deletionState: "active",
          deletedAt: null,
          retentionClass: "client-requirements-submitted-unpaid-v1",
          retentionPolicyVersion: selectedPolicy.version,
          purgeAfter: null,
          legalHold: [],
        })
        next = {
          ...head,
          state: "SUBMITTED",
          answers,
          version: head.version + 1,
          updatedAt: now,
          latestSubmissionId: id,
          latestSubmissionRevision: revision,
          latestSubmissionSnapshotHash: snapshotHash,
          retentionClass: "client-requirements-submitted-unpaid-v1",
          purgeAfter: null,
        }
      }
    }
    requireCondition(next, "STATE_CONFLICT")
    await fenceCheckout(tx, authority, deps)
    if (!head) await deps.briefs.insertManaged(tx, next)
    else if (next !== head) await deps.briefs.replaceManagedCas(tx, head, next)
    head = next
    const result = safeResult(head),
      command = commandRecordSchema.parse({
        _id: randomUUID(),
        schemaVersion: 2,
        recordType: "managed_requirements_command_v2",
        actorUserId: ctx.actorUserId,
        operation: action,
        keyFingerprint,
        requestDigest,
        state: "COMPLETED",
        resourceId,
        safeResponseRef: result,
        createdAt: now,
        retentionPolicyVersion: selectedPolicy.version,
        evidenceRetainUntil: new Date(
          Math.max(
            authority.expiresAt.getTime() +
              selectedPolicy.submittedUnpaidDays * 86400000,
            now.getTime() + selectedPolicy.draftDays * 86400000
          )
        ),
        purgeAfter: null,
      })
    await deps.db
      .collection("unsafe_command_idempotency")
      .insertOne(command as never, { session: tx.session })
    await deps.db.collection("audit_events").insertOne(
      {
        _id: randomUUID() as never,
        schemaVersion: 2,
        sourceSystem: "managed_service_requirements_v2",
        actorId: ctx.actorUserId,
        actorType: "user",
        actionCode: action,
        targetType: "client_brief",
        targetId: head._id,
        checkoutSessionId: head.binding.checkoutSessionId,
        submissionId: head.latestSubmissionId,
        revision: head.latestSubmissionRevision,
        snapshotHash: head.latestSubmissionSnapshotHash,
        requirementsDefinitionSnapshotHash:
          head.requirementsDefinitionSnapshotHash,
        ...(operation === "submit" ? requirementsCopyEvidence : {}),
        resultCode: "SUCCEEDED",
        requestId: ctx.requestId,
        correlationId: ctx.correlationId,
        createdAt: now,
        retentionPolicyVersion: selectedPolicy.version,
        purgeAfter: null,
      },
      { session: tx.session }
    )
    return result
  })
}
