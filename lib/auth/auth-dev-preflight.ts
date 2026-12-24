import "server-only"

import type { MongoClient } from "mongodb"

import { validateAuth0IssuerBaseUrl } from "@/lib/config/auth0-issuer"
import { resolveAuth0Config } from "@/lib/config/auth0-schema"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { selectIdentityIndexes } from "@/lib/db/identity-index-selection"
import {
  listCollectionIndexes,
  validateIdentityIndexToolEnv,
} from "@/lib/db/identity-index-tool"
import { planIndexes } from "@/lib/db/index-planner"
import {
  classifyMongoFailureClass,
  type MongoFailureClass,
} from "@/lib/db/mongo-failure-classification"
import { isMongoConnectivityError } from "@/lib/auth/callback-diagnostic"
import { isMongoConfigurationPolicyError } from "@/lib/db/mongo-uri-policy"

export type AuthDevPreflightAuth0ConfigStatus = "READY" | "BLOCKED"
export type AuthDevPreflightMongoStatus = "READY" | "UNAVAILABLE"
export type AuthDevPreflightLoginProofStatus = "YES" | "NO"
export type AuthDevPreflightMongoFailureClass = MongoFailureClass | "none"

export type AuthDevPreflightEnv = Readonly<{
  APP_ENV?: string
  AUTH0_ENABLED?: string
  AUTH0_ISSUER_BASE_URL?: string
  AUTH0_CLIENT_ID?: string
  AUTH0_WEB_CLIENT_ID?: string
  AUTH0_CLIENT_SECRET?: string
  AUTH0_WEB_CLIENT_SECRET?: string
  AUTH0_SECRET?: string
  AUTH0_MOBILE_CLIENT_ID?: string
  AUTH0_AUDIENCE?: string
  AUTH0_API_AUDIENCE?: string
  APP_BASE_URL?: string
  AUTH0_BASE_URL?: string
  AUTH0_WEB_APP_BASE_URL?: string
  AUTH0_ALLOWED_CONNECTIONS?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
}>

export type AuthDevPreflightMongoDeps = Readonly<{
  connect: () => Promise<MongoClient>
  disconnect: () => Promise<void>
}>

export type AuthDevPreflightResult = Readonly<{
  auth0Config: AuthDevPreflightAuth0ConfigStatus
  connectionAllowlistCount: number
  mongodbConnectivity: AuthDevPreflightMongoStatus
  mongodbFailureClass: AuthDevPreflightMongoFailureClass
  databaseUsed: "jnbk_v2_dev" | "unavailable"
  usersCount: number | null
  identityLinksCount: number | null
  databaseConsistency:
    | "EMPTY_CLEAN"
    | "complete user/link pair"
    | "orphan user"
    | "orphan identity link"
    | "conflicting mapping"
    | "unknown"
  identityIndexesSatisfied: boolean
  loginProofReady: AuthDevPreflightLoginProofStatus
}>

function parseConnectionList(value: string | undefined): readonly string[] {
  if (!value) {
    return []
  }
  return Object.freeze(
    [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))]
  )
}

function evaluateAuth0Config(env: AuthDevPreflightEnv): {
  status: AuthDevPreflightAuth0ConfigStatus
  connectionAllowlistCount: number
} {
  if (env.APP_ENV !== "development" || env.AUTH0_ENABLED !== "true") {
    return { status: "BLOCKED", connectionAllowlistCount: 0 }
  }

  const issuer = env.AUTH0_ISSUER_BASE_URL
  if (!issuer || !validateAuth0IssuerBaseUrl(issuer).ok) {
    return { status: "BLOCKED", connectionAllowlistCount: 0 }
  }

  const allowedConnections = parseConnectionList(env.AUTH0_ALLOWED_CONNECTIONS)
  if (allowedConnections.length === 0) {
    return { status: "BLOCKED", connectionAllowlistCount: 0 }
  }

  try {
    const auth0 = resolveAuth0Config(
      {
        AUTH0_ENABLED: true,
        AUTH0_ISSUER_BASE_URL: env.AUTH0_ISSUER_BASE_URL,
        AUTH0_CLIENT_ID: env.AUTH0_CLIENT_ID,
        AUTH0_WEB_CLIENT_ID: env.AUTH0_WEB_CLIENT_ID,
        AUTH0_CLIENT_SECRET: env.AUTH0_CLIENT_SECRET,
        AUTH0_WEB_CLIENT_SECRET: env.AUTH0_WEB_CLIENT_SECRET,
        AUTH0_SECRET: env.AUTH0_SECRET,
        AUTH0_MOBILE_CLIENT_ID: env.AUTH0_MOBILE_CLIENT_ID,
        AUTH0_AUDIENCE: env.AUTH0_AUDIENCE,
        AUTH0_API_AUDIENCE: env.AUTH0_API_AUDIENCE,
        APP_BASE_URL: env.APP_BASE_URL,
        AUTH0_BASE_URL: env.AUTH0_BASE_URL,
        AUTH0_WEB_APP_BASE_URL: env.AUTH0_WEB_APP_BASE_URL,
        AUTH0_ALLOWED_CONNECTIONS: env.AUTH0_ALLOWED_CONNECTIONS,
      },
      "development"
    )

    if (!auth0.enabled) {
      return { status: "BLOCKED", connectionAllowlistCount: 0 }
    }

    return {
      status: "READY",
      connectionAllowlistCount: auth0.allowedConnections.length,
    }
  } catch {
    return { status: "BLOCKED", connectionAllowlistCount: 0 }
  }
}

export async function evaluateIdentityIndexesSatisfied(
  client: MongoClient,
  dbName: string
): Promise<boolean> {
  const manifest = selectIdentityIndexes(INDEX_MANIFEST)
  if (manifest.length !== 8) {
    return false
  }

  const existingByCollection = new Map<string, Awaited<ReturnType<typeof listCollectionIndexes>>>()
  for (const collection of new Set(manifest.map((item) => item.collection))) {
    existingByCollection.set(
      collection,
      await listCollectionIndexes(client, dbName, collection)
    )
  }

  const plan = planIndexes(manifest, [...existingByCollection.values()].flat())
  const blocking = plan.items.some(
    (item) =>
      item.status === "different" ||
      item.status === "unsafe-change-requires-review" ||
      item.status === "unexpected"
  )

  return !blocking && (plan.summary.missing ?? 0) === 0
}

export function classifyDatabaseConsistency(
  usersCount: number,
  identityLinksCount: number,
  orphanUserCount: number,
  orphanLinkCount: number
): AuthDevPreflightResult["databaseConsistency"] {
  if (usersCount === 0 && identityLinksCount === 0) {
    return "EMPTY_CLEAN"
  }

  if (orphanUserCount > 0) {
    return "orphan user"
  }

  if (orphanLinkCount > 0) {
    return "orphan identity link"
  }

  if (usersCount > 0 && identityLinksCount > 0) {
    return "complete user/link pair"
  }

  return "unknown"
}

export async function runAuthDevPreflight(
  env: AuthDevPreflightEnv,
  mongoDeps: AuthDevPreflightMongoDeps
): Promise<AuthDevPreflightResult> {
  const auth0 = evaluateAuth0Config(env)
  const indexEnvError = validateIdentityIndexToolEnv(
    {
      APP_ENV: env.APP_ENV,
      MONGODB_DB_NAME: env.MONGODB_DB_NAME,
      MONGODB_URI: env.MONGODB_URI,
    },
    false
  )

  let mongodbConnectivity: AuthDevPreflightMongoStatus = "UNAVAILABLE"
  let mongodbFailureClass: AuthDevPreflightMongoFailureClass = "none"
  let databaseUsed: AuthDevPreflightResult["databaseUsed"] = "unavailable"
  let usersCount: number | null = null
  let identityLinksCount: number | null = null
  let databaseConsistency: AuthDevPreflightResult["databaseConsistency"] = "unknown"
  let identityIndexesSatisfied = false

  if (!indexEnvError && env.MONGODB_DB_NAME === "jnbk_v2_dev") {
    try {
      const client = await mongoDeps.connect()
      mongodbConnectivity = "READY"
      databaseUsed = "jnbk_v2_dev"

      const db = client.db(env.MONGODB_DB_NAME)
      usersCount = await db.collection("users").countDocuments()
      identityLinksCount = await db.collection("identity_links").countDocuments()

      const orphanUsers = await db
        .collection("users")
        .aggregate([
          {
            $lookup: {
              from: "identity_links",
              localField: "_id",
              foreignField: "userId",
              as: "links",
            },
          },
          { $match: { links: { $size: 0 } } },
          { $count: "c" },
        ])
        .toArray()

      const orphanLinks = await db
        .collection("identity_links")
        .aggregate([
          {
            $lookup: {
              from: "users",
              localField: "userId",
              foreignField: "_id",
              as: "user",
            },
          },
          { $match: { user: { $size: 0 } } },
          { $count: "c" },
        ])
        .toArray()

      databaseConsistency = classifyDatabaseConsistency(
        usersCount,
        identityLinksCount,
        orphanUsers[0]?.c ?? 0,
        orphanLinks[0]?.c ?? 0
      )

      identityIndexesSatisfied = await evaluateIdentityIndexesSatisfied(
        client,
        env.MONGODB_DB_NAME
      )
    } catch (error) {
      if (isMongoConfigurationPolicyError(error)) {
        mongodbConnectivity = "UNAVAILABLE"
        mongodbFailureClass = "mongodb_configuration_invalid"
      } else if (isMongoConnectivityError(error)) {
        mongodbConnectivity = "UNAVAILABLE"
        mongodbFailureClass = classifyMongoFailureClass(error)
      } else {
        mongodbConnectivity = "UNAVAILABLE"
        mongodbFailureClass = "mongodb_connection_unknown"
      }
    } finally {
      await mongoDeps.disconnect().catch(() => undefined)
    }
  }

  const loginProofReady: AuthDevPreflightLoginProofStatus =
    auth0.status === "READY" &&
    mongodbConnectivity === "READY" &&
    identityIndexesSatisfied
      ? "YES"
      : "NO"

  return Object.freeze({
    auth0Config: auth0.status,
    connectionAllowlistCount: auth0.connectionAllowlistCount,
    mongodbConnectivity,
    mongodbFailureClass,
    databaseUsed,
    usersCount,
    identityLinksCount,
    databaseConsistency,
    identityIndexesSatisfied,
    loginProofReady,
  })
}

export function formatAuthDevPreflightReport(result: AuthDevPreflightResult): string {
  const identityIndexCount = selectIdentityIndexes(INDEX_MANIFEST).length

  return [
    `AUTH0_CONFIG: ${result.auth0Config}`,
    `CONNECTION_ALLOWLIST_COUNT: ${result.connectionAllowlistCount}`,
    `MONGODB_CONNECTIVITY: ${result.mongodbConnectivity}`,
    `MONGODB_FAILURE_CLASS: ${result.mongodbFailureClass}`,
    `DATABASE_USED: ${result.databaseUsed}`,
    `USERS_COUNT: ${result.usersCount ?? "unavailable"}`,
    `IDENTITY_LINKS_COUNT: ${result.identityLinksCount ?? "unavailable"}`,
    `DATABASE_CONSISTENCY: ${result.databaseConsistency}`,
    `IDENTITY_INDEXES_SATISFIED: ${result.identityIndexesSatisfied ? identityIndexCount : 0}`,
    `LOGIN_PROOF_READY: ${result.loginProofReady}`,
  ].join("\n")
}
