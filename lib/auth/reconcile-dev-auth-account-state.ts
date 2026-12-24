import "server-only"

import type { Db, MongoClient } from "mongodb"

import type { AccountState } from "@/lib/auth/account-state"
import type { IdentityLinkStatus } from "@/lib/db/repositories/identity-link-document"

export type ReconcileDevAccountStateMode = "dry-run" | "apply"

export type ReconcileDevAccountStateEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
  JNBK_DEV_ACCOUNT_STATE_APPLY_CONFIRM?: string
}>

export type ReconcileDevAccountStateReport = Readonly<{
  mode: ReconcileDevAccountStateMode
  database: string
  usersCount: number | null
  identityLinksCount: number | null
  databaseConsistency: "COMPLETE_PAIR" | "INCONSISTENT" | "unknown"
  currentAccountState: AccountState | "unavailable"
  onboardingState: string | "unavailable"
  identityLinkStatus: IdentityLinkStatus | "unavailable"
  revoked: "yes" | "no" | "unavailable"
  tombstoned: "yes" | "no" | "unavailable"
  rolesCapabilities: "zero" | "present" | "unavailable"
  plannedTransition: "pending-to-enabled" | "none"
  mutationPerformed: "yes" | "no"
  readyToApply: "yes" | "no"
  casMatchedCount: number | null
  casModifiedCount: number | null
  stopped: boolean
  stopReason?: string
}>

export const RECONCILE_DEV_ACCOUNT_STATE_APPLY_CONFIRM_EXPECTED =
  "cluster0/jnbk_v2_dev:pending-to-enabled" as const

const FORBIDDEN_DB_NAMES = new Set(["jnbk_v2_test", "jnbk_v2_prod"])

const DENIED_ACCOUNT_STATES = new Set<AccountState>([
  "suspended",
  "deleted",
  "deletion_pending",
  "restricted",
])

type SnapshotUser = Readonly<{
  accountState: AccountState
  onboardingState: string
  version: number
  deletedAt?: Date
}>

type SnapshotLink = Readonly<{
  status: IdentityLinkStatus
  revokedAt?: Date
  tombstoneReason?: string
  issuer: string
  subject: string
}>

export function validateReconcileDevAccountStateEnv(
  env: ReconcileDevAccountStateEnv,
  apply: boolean
): string | null {
  if (env.APP_ENV !== "development") {
    return "APP_ENV must be development"
  }

  if (!env.MONGODB_DB_NAME) {
    return "MONGODB_DB_NAME is required"
  }

  if (FORBIDDEN_DB_NAMES.has(env.MONGODB_DB_NAME)) {
    return `MONGODB_DB_NAME ${env.MONGODB_DB_NAME} is forbidden`
  }

  if (env.MONGODB_DB_NAME !== "jnbk_v2_dev") {
    return "MONGODB_DB_NAME must be jnbk_v2_dev"
  }

  if (apply) {
    if (
      env.JNBK_DEV_ACCOUNT_STATE_APPLY_CONFIRM !==
      RECONCILE_DEV_ACCOUNT_STATE_APPLY_CONFIRM_EXPECTED
    ) {
      return "JNBK_DEV_ACCOUNT_STATE_APPLY_CONFIRM mismatch"
    }
  }

  return null
}

export function formatReconcileDevAccountStateReport(
  report: ReconcileDevAccountStateReport
): string {
  const lines = [
    `DATABASE: ${report.database}`,
    `USERS_COUNT: ${report.usersCount ?? "unavailable"}`,
    `IDENTITY_LINKS_COUNT: ${report.identityLinksCount ?? "unavailable"}`,
    `DATABASE_CONSISTENCY: ${report.databaseConsistency}`,
    `CURRENT_ACCOUNT_STATE: ${report.currentAccountState}`,
    `ONBOARDING_STATE: ${report.onboardingState}`,
    `IDENTITY_LINK_STATUS: ${report.identityLinkStatus}`,
    `REVOKED: ${report.revoked}`,
    `TOMBSTONED: ${report.tombstoned}`,
    `ROLES_CAPABILITIES: ${report.rolesCapabilities}`,
    `PLANNED_TRANSITION: ${report.plannedTransition}`,
    `MUTATION_PERFORMED: ${report.mutationPerformed}`,
    `READY_TO_APPLY: ${report.readyToApply}`,
  ]

  if (report.casMatchedCount !== null) {
    lines.push(`CAS_MATCHED_COUNT: ${report.casMatchedCount}`)
  }
  if (report.casModifiedCount !== null) {
    lines.push(`CAS_MODIFIED_COUNT: ${report.casModifiedCount}`)
  }
  if (report.stopReason) {
    lines.push(`STOP_REASON: ${report.stopReason}`)
  }

  return lines.join("\n")
}

async function loadSnapshot(db: Db): Promise<
  | {
      ok: true
      user: SnapshotUser
      link: SnapshotLink
      usersCount: number
      identityLinksCount: number
      rolesCount: number
      capabilitiesCount: number
      principalMappingCount: number
    }
  | { ok: false; reason: string; usersCount?: number; identityLinksCount?: number }
> {
  const usersCount = await db.collection("users").countDocuments()
  const identityLinksCount = await db.collection("identity_links").countDocuments()

  if (usersCount !== 1 || identityLinksCount !== 1) {
    return {
      ok: false,
      reason: "expected exactly one user and one identity link",
      usersCount,
      identityLinksCount,
    }
  }

  const userDoc = await db.collection("users").findOne({})
  const linkDoc = await db.collection("identity_links").findOne({})

  if (!userDoc || !linkDoc) {
    return { ok: false, reason: "user or identity link missing", usersCount, identityLinksCount }
  }

  if (String(linkDoc.userId) !== String(userDoc._id)) {
    return { ok: false, reason: "orphaned user/link pair", usersCount, identityLinksCount }
  }

  const principalMappingCount = await db.collection("identity_links").countDocuments({
    issuer: linkDoc.issuer,
    subject: linkDoc.subject,
  })

  if (principalMappingCount !== 1) {
    return { ok: false, reason: "duplicate issuer+subject mapping", usersCount, identityLinksCount }
  }

  const rolesCount = await db.collection("role_assignments").countDocuments({
    userId: userDoc._id,
  })
  const capabilitiesCount = await db.collection("capability_grants").countDocuments({
    userId: userDoc._id,
  })

  if (rolesCount > 0 || capabilitiesCount > 0) {
    return { ok: false, reason: "roles or capabilities present", usersCount, identityLinksCount }
  }

  return {
    ok: true,
    user: {
      accountState: userDoc.accountState as AccountState,
      onboardingState: String(userDoc.onboardingState),
      version: Number(userDoc.version),
      deletedAt: userDoc.deletedAt as Date | undefined,
    },
    link: {
      status: linkDoc.status as IdentityLinkStatus,
      revokedAt: linkDoc.revokedAt as Date | undefined,
      tombstoneReason: linkDoc.tombstoneReason as string | undefined,
      issuer: String(linkDoc.issuer),
      subject: String(linkDoc.subject),
    },
    usersCount,
    identityLinksCount,
    rolesCount,
    capabilitiesCount,
    principalMappingCount,
  }
}

function evaluateInvariants(
  snapshot: {
    user: SnapshotUser
    link: SnapshotLink
  }
): string | null {
  if (snapshot.user.deletedAt) {
    return "user is deleted"
  }

  if (DENIED_ACCOUNT_STATES.has(snapshot.user.accountState)) {
    return "account state is not reconcilable"
  }

  if (snapshot.user.onboardingState !== "not_started") {
    return "onboarding state must be not_started"
  }

  if (snapshot.link.status !== "active") {
    return "identity link must be active"
  }

  if (snapshot.link.revokedAt) {
    return "identity link is revoked"
  }

  if (snapshot.link.tombstoneReason) {
    return "identity link is tombstoned"
  }

  return null
}

export async function runReconcileDevAccountState(
  env: ReconcileDevAccountStateEnv,
  mode: ReconcileDevAccountStateMode,
  deps: Readonly<{
    connect: () => Promise<MongoClient>
    disconnect: () => Promise<void>
  }>
): Promise<ReconcileDevAccountStateReport> {
  const apply = mode === "apply"
  const envError = validateReconcileDevAccountStateEnv(env, apply)
  if (envError) {
    return Object.freeze({
      mode,
      database: env.MONGODB_DB_NAME ?? "unavailable",
      usersCount: null,
      identityLinksCount: null,
      databaseConsistency: "unknown",
      currentAccountState: "unavailable",
      onboardingState: "unavailable",
      identityLinkStatus: "unavailable",
      revoked: "unavailable",
      tombstoned: "unavailable",
      rolesCapabilities: "unavailable",
      plannedTransition: "none",
      mutationPerformed: "no",
      readyToApply: "no",
      casMatchedCount: null,
      casModifiedCount: null,
      stopped: true,
      stopReason: envError,
    })
  }

  const dbName = env.MONGODB_DB_NAME!

  try {
    const client = await deps.connect()
    const db = client.db(dbName)
    const snapshotResult = await loadSnapshot(db)

    if (!snapshotResult.ok) {
      return Object.freeze({
        mode,
        database: dbName,
        usersCount: snapshotResult.usersCount ?? null,
        identityLinksCount: snapshotResult.identityLinksCount ?? null,
        databaseConsistency: "INCONSISTENT",
        currentAccountState: "unavailable",
        onboardingState: "unavailable",
        identityLinkStatus: "unavailable",
        revoked: "unavailable",
        tombstoned: "unavailable",
        rolesCapabilities: "unavailable",
        plannedTransition: "none",
        mutationPerformed: "no",
        readyToApply: "no",
        casMatchedCount: null,
        casModifiedCount: null,
        stopped: true,
        stopReason: snapshotResult.reason,
      })
    }

    const { user, link, usersCount, identityLinksCount } = snapshotResult
    const invariantError = evaluateInvariants({ user, link })

    const revoked = link.revokedAt ? "yes" : "no"
    const tombstoned =
      link.status === "tombstoned" || link.tombstoneReason ? "yes" : "no"

    if (user.accountState === "enabled") {
      return Object.freeze({
        mode,
        database: dbName,
        usersCount,
        identityLinksCount,
        databaseConsistency: "COMPLETE_PAIR",
        currentAccountState: "enabled",
        onboardingState: user.onboardingState,
        identityLinkStatus: link.status,
        revoked,
        tombstoned,
        rolesCapabilities: "zero",
        plannedTransition: "none",
        mutationPerformed: "no",
        readyToApply: apply ? "no" : "no",
        casMatchedCount: null,
        casModifiedCount: null,
        stopped: apply,
        stopReason: apply ? "account state already enabled" : undefined,
      })
    }

    if (user.accountState !== "pending") {
      return Object.freeze({
        mode,
        database: dbName,
        usersCount,
        identityLinksCount,
        databaseConsistency: "COMPLETE_PAIR",
        currentAccountState: user.accountState,
        onboardingState: user.onboardingState,
        identityLinkStatus: link.status,
        revoked,
        tombstoned,
        rolesCapabilities: "zero",
        plannedTransition: "none",
        mutationPerformed: "no",
        readyToApply: "no",
        casMatchedCount: null,
        casModifiedCount: null,
        stopped: true,
        stopReason: "account state is not pending",
      })
    }

    if (invariantError) {
      return Object.freeze({
        mode,
        database: dbName,
        usersCount,
        identityLinksCount,
        databaseConsistency: "COMPLETE_PAIR",
        currentAccountState: user.accountState,
        onboardingState: user.onboardingState,
        identityLinkStatus: link.status,
        revoked,
        tombstoned,
        rolesCapabilities: "zero",
        plannedTransition: "none",
        mutationPerformed: "no",
        readyToApply: "no",
        casMatchedCount: null,
        casModifiedCount: null,
        stopped: true,
        stopReason: invariantError,
      })
    }

    if (!apply) {
      return Object.freeze({
        mode,
        database: dbName,
        usersCount,
        identityLinksCount,
        databaseConsistency: "COMPLETE_PAIR",
        currentAccountState: user.accountState,
        onboardingState: user.onboardingState,
        identityLinkStatus: link.status,
        revoked,
        tombstoned,
        rolesCapabilities: "zero",
        plannedTransition: "pending-to-enabled",
        mutationPerformed: "no",
        readyToApply: "yes",
        casMatchedCount: null,
        casModifiedCount: null,
        stopped: false,
      })
    }

    const userDoc = await db.collection("users").findOne({})
    if (!userDoc) {
      return Object.freeze({
        mode,
        database: dbName,
        usersCount,
        identityLinksCount,
        databaseConsistency: "INCONSISTENT",
        currentAccountState: "unavailable",
        onboardingState: "unavailable",
        identityLinkStatus: "unavailable",
        revoked: "unavailable",
        tombstoned: "unavailable",
        rolesCapabilities: "unavailable",
        plannedTransition: "none",
        mutationPerformed: "no",
        readyToApply: "no",
        casMatchedCount: null,
        casModifiedCount: null,
        stopped: true,
        stopReason: "user missing before apply",
      })
    }

    const updateResult = await db.collection("users").updateOne(
      {
        _id: userDoc._id,
        version: user.version,
        accountState: "pending",
      },
      {
        $set: {
          accountState: "enabled",
          updatedAt: new Date(),
        },
        $inc: {
          version: 1,
        },
      }
    )

    if (updateResult.matchedCount !== 1 || updateResult.modifiedCount !== 1) {
      return Object.freeze({
        mode,
        database: dbName,
        usersCount,
        identityLinksCount,
        databaseConsistency: "COMPLETE_PAIR",
        currentAccountState: "pending",
        onboardingState: user.onboardingState,
        identityLinkStatus: link.status,
        revoked,
        tombstoned,
        rolesCapabilities: "zero",
        plannedTransition: "pending-to-enabled",
        mutationPerformed: "no",
        readyToApply: "no",
        casMatchedCount: updateResult.matchedCount,
        casModifiedCount: updateResult.modifiedCount,
        stopped: true,
        stopReason: "CAS update mismatch",
      })
    }

    const verify = await loadSnapshot(db)
    if (!verify.ok || verify.user.accountState !== "enabled") {
      return Object.freeze({
        mode,
        database: dbName,
        usersCount,
        identityLinksCount,
        databaseConsistency: "INCONSISTENT",
        currentAccountState: verify.ok ? verify.user.accountState : "unavailable",
        onboardingState: verify.ok ? verify.user.onboardingState : "unavailable",
        identityLinkStatus: verify.ok ? verify.link.status : "unavailable",
        revoked: verify.ok ? (verify.link.revokedAt ? "yes" : "no") : "unavailable",
        tombstoned:
          verify.ok && (verify.link.status === "tombstoned" || verify.link.tombstoneReason)
            ? "yes"
            : verify.ok
              ? "no"
              : "unavailable",
        rolesCapabilities: verify.ok ? "zero" : "unavailable",
        plannedTransition: "pending-to-enabled",
        mutationPerformed: "yes",
        readyToApply: "no",
        casMatchedCount: updateResult.matchedCount,
        casModifiedCount: updateResult.modifiedCount,
        stopped: true,
        stopReason: "post-apply verification failed",
      })
    }

    return Object.freeze({
      mode,
      database: dbName,
      usersCount: verify.usersCount,
      identityLinksCount: verify.identityLinksCount,
      databaseConsistency: "COMPLETE_PAIR",
      currentAccountState: "enabled",
      onboardingState: verify.user.onboardingState,
      identityLinkStatus: verify.link.status,
      revoked: verify.link.revokedAt ? "yes" : "no",
      tombstoned:
        verify.link.status === "tombstoned" || verify.link.tombstoneReason ? "yes" : "no",
      rolesCapabilities: "zero",
      plannedTransition: "pending-to-enabled",
      mutationPerformed: "yes",
      readyToApply: "no",
      casMatchedCount: updateResult.matchedCount,
      casModifiedCount: updateResult.modifiedCount,
      stopped: false,
    })
  } catch {
    return Object.freeze({
      mode,
      database: dbName,
      usersCount: null,
      identityLinksCount: null,
      databaseConsistency: "unknown",
      currentAccountState: "unavailable",
      onboardingState: "unavailable",
      identityLinkStatus: "unavailable",
      revoked: "unavailable",
      tombstoned: "unavailable",
      rolesCapabilities: "unavailable",
      plannedTransition: "none",
      mutationPerformed: "no",
      readyToApply: "no",
      casMatchedCount: null,
      casModifiedCount: null,
      stopped: true,
      stopReason: "database operation failed",
    })
  } finally {
    await deps.disconnect().catch(() => undefined)
  }
}
