import "server-only"

import type { Db, Document, Filter } from "mongodb"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { PublicServicePublicationBinding } from "@/lib/domain/services/gigs/public-read-eligibility"
import { evaluateSettlementBeneficiaryPublicationReadiness } from "@/lib/account/settlement-beneficiary/readiness"
import { ACCOUNT_PRIMARY_PHONE_PURPOSE } from "@/lib/account/phone-verification/phone"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import type {
  ConversationRecord,
  ConversationParticipantRecord,
} from "@/lib/domain/conversations/types"
import type { ManagedOfferBinding } from "@/lib/domain/services/offers/managed-offer"
import type { ServiceFulfillmentMode } from "@/lib/contracts/services/service-fulfillment-v1"
import { bindActivePublicationForPublicRead } from "@/lib/domain/services/gigs/public-read-eligibility"
import { evaluatePublicServiceLiveAuthority } from "./public-service-live-authority"
import { CapabilityGrantRepository } from "./capability-grant.repository"
import { PhoneVerificationEvidenceRepository } from "./phone-verification-evidence.repository"
import { ProviderAgreementAcceptanceRepository } from "./provider-agreement-acceptance.repository"
import { ProviderAgreementVersionRepository } from "./provider-agreement-version.repository"
import { PublicProviderProfileRepository } from "./public-provider-profile.repository"
import { ProviderRestrictionRepository } from "./provider-restriction.repository"
import { ServiceGigRepository } from "./service-gig.repository"
import { ServicePublicationRepository } from "./service-publication.repository"
import { SettlementBeneficiaryRepository } from "./settlement-beneficiary.repository"
import { UserRepository } from "./user.repository"
import { WebSessionRepository } from "./web-session.repository"
import {
  assertTransactionalRepositoryContext,
  type TransactionalRepositoryContext,
} from "./repository.types"
import { hasMongoErrorLabel } from "./insert-error"

type FenceSelection = Readonly<{ collection: string; filter: Filter<Document> }>
export type ManagedCommercialAuthority = Readonly<{
  fulfillmentMode?: ServiceFulfillmentMode | null
  binding: ManagedOfferBinding
  sourceSchemaVersion: number
  categoryKey: string | null
  fence: () => Promise<void>
}>
export class ManagedCommercialAuthorityDenied extends Error {}

/** Reuses the current public eligibility engines; the actual command actor is never changed. */
export class ManagedServiceAuthorityRepository {
  constructor(private readonly db: Db) {}

  async authorizeActor(
    tx: TransactionalRepositoryContext,
    now: Date
  ): Promise<boolean> {
    assertTransactionalRepositoryContext(tx)
    const actor = await new UserRepository({ db: this.db }).findByUserId(
      tx,
      tx.actorUserId
    )
    if (
      !actor.ok ||
      !actor.value ||
      actor.value.accountState !== "enabled" ||
      actor.value.onboardingState !== "completed" ||
      actor.value.deletedAt != null ||
      actor.value.securityVersion !== tx.securityVersion ||
      !tx.sessionRef
    )
      return false
    const session = await new WebSessionRepository({
      db: this.db,
    }).findActiveByIdForUser(tx, tx.sessionRef, tx.actorUserId)
    return (
      session.ok &&
      session.value !== null &&
      session.value.securityVersion === tx.securityVersion &&
      session.value.idleExpiresAt > now &&
      session.value.absoluteExpiresAt > now
    )
  }

  async fenceParticipantAction(
    tx: TransactionalRepositoryContext,
    conversation: ConversationRecord,
    participants: readonly ConversationParticipantRecord[],
    now: Date
  ) {
    if (!(await this.authorizeActor(tx, now)))
      throw new ManagedCommercialAuthorityDenied()
    await this.fenceSelections(tx, [
      {
        collection: "users",
        filter: {
          _id: tx.actorUserId as never,
          securityVersion: tx.securityVersion,
          accountState: "enabled",
        },
      },
      {
        collection: "sessions",
        filter: {
          _id: tx.sessionRef as never,
          userId: tx.actorUserId,
          status: "active",
          securityVersion: tx.securityVersion,
          idleExpiresAt: { $gt: now },
          absoluteExpiresAt: { $gt: now },
        },
      },
      {
        collection: "conversations",
        filter: {
          _id: conversation.conversationId as never,
          version: conversation.version,
          state: "active",
          contextId: conversation.contextId,
          contextPublicationId: conversation.contextPublicationId,
          contextPublicationRevision: conversation.contextPublicationRevision,
        },
      },
      ...[...participants]
        .sort((a, b) => a.participantId.localeCompare(b.participantId))
        .map((p) => ({
          collection: "conversation_participants",
          filter: {
            _id: p.participantId as never,
            version: p.version,
            status: "active",
            conversationId: p.conversationId,
            userId: p.userId,
            role: p.role,
          },
        })),
    ])
  }

  private async fenceSelections(
    tx: TransactionalRepositoryContext,
    selections: readonly FenceSelection[]
  ) {
    for (const selection of selections) {
      const collection = this.db.collection(selection.collection)
      // These reads share the eligibility snapshot. Capture the persisted semantic
      // versions as well as the operational counter in the compare-and-set filter.
      const row = await collection.findOne(selection.filter, {
        session: tx.session,
        projection: {
          _id: 1,
          commerceFence: 1,
          version: 1,
          securityVersion: 1,
          dispositionVersion: 1,
        },
      })
      if (
        !row ||
        (row.commerceFence !== undefined &&
          (!Number.isSafeInteger(row.commerceFence) ||
            row.commerceFence < 0 ||
            row.commerceFence >= Number.MAX_SAFE_INTEGER))
      )
        throw new ManagedCommercialAuthorityDenied()
      const versions = Object.fromEntries(
        ["version", "securityVersion", "dispositionVersion"].map((field) => [
          field,
          row[field] === undefined ? { $exists: false } : row[field],
        ])
      )
      const changed = await collection.updateOne(
        {
          ...selection.filter,
          ...versions,
          _id: row._id,
          commerceFence:
            row.commerceFence === undefined
              ? { $exists: false }
              : row.commerceFence,
        },
        { $inc: { commerceFence: 1 } },
        { session: tx.session }
      )
      if (changed.modifiedCount !== 1)
        throw new ManagedCommercialAuthorityDenied()
    }
  }

  async resolve(
    tx: TransactionalRepositoryContext,
    conversation: ConversationRecord,
    participants: readonly ConversationParticipantRecord[],
    now: Date
  ): Promise<ManagedCommercialAuthority | null> {
    assertTransactionalRepositoryContext(tx)
    const provider = participants.find((p) => p.role === "provider")
    const client = participants.find((p) => p.role === "requester")
    if (
      conversation.state !== "active" ||
      conversation.contextType !== "service" ||
      participants.length !== 2 ||
      !provider ||
      !client ||
      provider.userId === client.userId ||
      participants.some(
        (p) =>
          p.status !== "active" ||
          p.conversationId !== conversation.conversationId
      ) ||
      !participants.some((p) => p.userId === tx.actorUserId) ||
      conversation.frozenContext.serviceId !== conversation.contextId ||
      conversation.frozenContext.publicationId !==
        conversation.contextPublicationId ||
      conversation.frozenContext.publicationRevision !==
        conversation.contextPublicationRevision ||
      !(await this.authorizeActor(tx, now))
    )
      return null
    const users = new UserRepository({ db: this.db })
    const actor = await users.findByUserId(tx, tx.actorUserId)
    if (
      !actor.ok ||
      !actor.value ||
      actor.value.accountState !== "enabled" ||
      actor.value.onboardingState !== "completed" ||
      actor.value.deletedAt != null ||
      actor.value.securityVersion !== tx.securityVersion
    )
      return null
    const head = await new ServiceGigRepository({
      db: this.db,
    }).findPublicHeadCandidateByServiceId(tx, conversation.contextId)
    if (
      !head.ok ||
      !head.value ||
      head.value.activePublicationId !== conversation.contextPublicationId
    )
      return null
    const publications = await new ServicePublicationRepository({
      db: this.db,
    }).findByPublicationIds(tx, [head.value.activePublicationId])
    if (!publications.ok) return null
    const source = bindActivePublicationForPublicRead(
      head.value,
      publications.value.get(head.value.activePublicationId)
    )
    if (
      !source ||
      source.ownerUserId !== provider.userId ||
      source.snapshot.snapshot.revision !==
        conversation.contextPublicationRevision
    )
      return null

    const authority = await this.resolveBoundPublication(
      tx,
      source,
      client.userId,
      now
    )
    if (!authority) return null
    return {
      binding: {
        ...authority.binding,
        conversationId: conversation.conversationId,
      },
      sourceSchemaVersion: authority.sourceSchemaVersion,
      fulfillmentMode:
        source.snapshot.snapshot.content.fulfillmentIntent?.mode ?? null,
      categoryKey: authority.categoryKey,
      fence: async () => {
        await authority.fence()
        await this.fenceParticipantAction(tx, conversation, participants, now)
      },
    }
  }

  async fenceActorAction(tx: TransactionalRepositoryContext, now: Date) {
    if (!(await this.authorizeActor(tx, now)))
      throw new ManagedCommercialAuthorityDenied()
    await this.fenceSelections(tx, [
      {
        collection: "users",
        filter: {
          _id: tx.actorUserId as never,
          securityVersion: tx.securityVersion,
          accountState: "enabled",
          onboardingState: "completed",
          deletedAt: null,
        },
      },
      {
        collection: "sessions",
        filter: {
          _id: tx.sessionRef as never,
          userId: tx.actorUserId,
          status: "active",
          securityVersion: tx.securityVersion,
          idleExpiresAt: { $gt: now },
          absoluteExpiresAt: { $gt: now },
        },
      },
    ])
  }

  async resolvePublication(
    tx: TransactionalRepositoryContext,
    serviceId: string,
    now: Date
  ) {
    assertTransactionalRepositoryContext(tx)
    if (!(await this.authorizeActor(tx, now))) return null
    const head = await new ServiceGigRepository({
      db: this.db,
    }).findPublicHeadCandidateByServiceId(tx, serviceId)
    if (!head.ok || !head.value || head.value.ownerUserId === tx.actorUserId)
      return null
    const publications = await new ServicePublicationRepository({
      db: this.db,
    }).findByPublicationIds(tx, [head.value.activePublicationId])
    if (!publications.ok) return null
    const publication = bindActivePublicationForPublicRead(
      head.value,
      publications.value.get(head.value.activePublicationId)
    )
    return publication
      ? this.resolveBoundPublication(tx, publication, tx.actorUserId, now)
      : null
  }

  private async resolveBoundPublication(
    tx: TransactionalRepositoryContext,
    source: PublicServicePublicationBinding,
    buyerId: string,
    now: Date
  ) {
    const provider = { userId: parseInternalUserId(source.ownerUserId) }
    const client = { userId: parseInternalUserId(buyerId) }
    if (provider.userId === client.userId) return null
    const users = new UserRepository({ db: this.db })
    // Older eligibility engines fail closed on dependency errors. Preserve driver
    // transaction labels so a concurrent authority write causes a fresh retry.
    let controlError: unknown
    const guarded = async <T>(run: () => Promise<T>): Promise<T> => {
      try {
        return await run()
      } catch (error) {
        if (
          hasMongoErrorLabel(error, "TransientTransactionError") ||
          hasMongoErrorLabel(error, "UnknownTransactionCommitResult")
        )
          controlError = error
        throw error
      }
    }
    const profiles = new PublicProviderProfileRepository(this.db)
    const restrictions = new ProviderRestrictionRepository({ db: this.db })
    const grants = new CapabilityGrantRepository({ db: this.db })
    const phones = new PhoneVerificationEvidenceRepository({ db: this.db })
    const versions = new ProviderAgreementVersionRepository({ db: this.db })
    const acceptances = new ProviderAgreementAcceptanceRepository({
      db: this.db,
    })
    const authority = await evaluatePublicServiceLiveAuthority(
      tx,
      {
        ownerUserId: provider.userId,
        providerProfileId: source.providerProfileId,
      },
      now,
      {
        users: {
          findByUserId: (...args) => guarded(() => users.findByUserId(...args)),
        },
        profiles: {
          findByOwner: (...args) =>
            guarded(() => profiles.findByOwner(...args)),
        },
        restrictions: {
          findByOwner: (...args) =>
            guarded(() => restrictions.findByOwner(...args)),
        },
        grants: {
          listActiveForUser: (...args) =>
            guarded(() => grants.listActiveForUser(...args)),
        },
        phones: {
          findCurrentByOwnerPurpose: (...args) =>
            guarded(() => phones.findCurrentByOwnerPurpose(...args)),
        },
        versions: {
          findCurrent: (...args) =>
            guarded(() => versions.findCurrent(...args)),
        },
        acceptances: {
          findExact: (...args) => guarded(() => acceptances.findExact(...args)),
        },
      }
    )
    if (controlError) throw controlError
    if (!authority.eligible || authority.dependencyUnavailable) return null
    const beneficiaries = new SettlementBeneficiaryRepository({ db: this.db })
    const beneficiary = await evaluateSettlementBeneficiaryPublicationReadiness(
      tx,
      {
        ownerUserId: provider.userId,
        evaluatedAt: now,
      },
      {
        repository: {
          findActiveByOwner: (...args) =>
            guarded(() => beneficiaries.findActiveByOwner(...args)),
        },
      }
    )
    if (controlError) throw controlError
    if (!beneficiary.ready) return null
    const selections: FenceSelection[] = [
      ...[client.userId, provider.userId].sort().map((userId) => ({
        collection: "users",
        filter: {
          _id: userId as never,
          accountState: "enabled",
          onboardingState: "completed",
          deletedAt: null,
        },
      })),
      {
        collection: "provider_profiles",
        filter: {
          _id: source.providerProfileId as never,
          userId: provider.userId,
          state: "active",
          publicVisibility: true,
        },
      },
      {
        collection: "provider_restrictions",
        filter: {
          ownerUserId: provider.userId,
          providerProfileId: source.providerProfileId,
          providerActivityBlocked: false,
          publicationBlocked: false,
          publicProfileBlocked: false,
        },
      },
      {
        collection: "services",
        filter: {
          _id: source.serviceId as never,
          ownerUserId: provider.userId,
          providerProfileId: source.providerProfileId,
          activePublicationId: source.publicationId,
          visibilityState: "ACTIVE",
          deletionState: "active",
          deletedAt: null,
        },
      },
      {
        collection: "service_publications",
        filter: {
          _id: source.publicationId as never,
          serviceId: source.serviceId,
          ownerUserId: provider.userId,
          providerProfileId: source.providerProfileId,
          dispositionState: "ACTIVE",
          deletionState: "active",
          deletedAt: null,
        },
      },
      ...["service.publish", "services.provider"].map((capabilityCode) => ({
        collection: "capability_grants",
        filter: {
          userId: provider.userId,
          capabilityCode,
          ...MARKETPLACE_ACCOUNT_SCOPE,
          status: "active",
          effectiveFrom: { $lte: now },
          $or: [{ effectiveUntil: null }, { effectiveUntil: { $gt: now } }],
        },
      })),
      {
        collection: "phone_verification_evidence",
        filter: {
          ownerUserId: provider.userId,
          purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
          status: "CURRENT",
          $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
        },
      },
      {
        collection: "seller_settlement_beneficiaries",
        filter: {
          _id: beneficiary.authority.beneficiaryId as never,
          ownerUserId: provider.userId,
          version: beneficiary.authority.beneficiaryVersion,
        },
      },
    ]
    return {
      binding: {
        clientUserId: client.userId,
        providerUserId: provider.userId,
        providerProfileId: source.providerProfileId,
        serviceId: source.serviceId,
        publicationId: source.publicationId,
        publicationRevision: source.snapshot.snapshot.revision,
        publicationHash: source.snapshot.publicationSnapshotHash,
        sourceTitle: source.snapshot.snapshot.content.title,
        providerDisplayName:
          source.snapshot.snapshot.providerPublicSnapshot.displayLabel,
      },
      source,
      sourceSchemaVersion: source.snapshot.schemaVersion,
      categoryKey: source.snapshot.snapshot.content.categoryKey,
      fence: async () => {
        await this.fenceActorAction(tx, now)
        await this.fenceSelections(tx, selections)
      },
    }
  }
}
