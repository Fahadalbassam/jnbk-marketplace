import "server-only"

import type { Db } from "mongodb"

import { MANAGED_OFFER_STATES } from "@/lib/contracts/services/managed-offer-v1"
import { MANAGED_SERVICE_COMMERCE_DOMAIN } from "@/lib/contracts/services/managed-offer-v1"
import type { AppConfig } from "@/lib/config/schema"
import { loadConfig } from "@/lib/config/load-config"
import { connectMongo } from "@/lib/db/client"
import { PUBLIC_LISTING_INDEX_NAME } from "@/lib/db/repositories/public-listing.repository"
import {
  getConnectedUserCount,
  getSocketConnectionCount,
} from "@/lib/realtime/socket-connection-metrics"
import { evaluateReadiness } from "@/lib/server/readiness"
import {
  WALLBOARD_ACTIVE_USER_FILTER,
  WALLBOARD_PUBLISHED_LISTING_FILTER,
  WALLBOARD_PUBLISHED_SERVICE_FILTER,
} from "@/lib/wallboard/metric-filters"
import type { WallboardSummary } from "@/lib/wallboard/types"
import {
  WALLBOARD_API_VERSION,
  WALLBOARD_QUERY_MAX_TIME_MS,
  WALLBOARD_STALE_AFTER_SECONDS,
  wallboardSummarySchema,
} from "@/lib/wallboard/types"

const SERVICE_PUBLIC_INDEX = "ix_services_public_published" as const

function releaseSha(config: AppConfig): string {
  const fromEnv = process.env.JNBK_RELEASE_SHA?.trim()
  if (fromEnv) {
    return fromEnv.slice(0, 12)
  }
  return config.runtime.appVersion.slice(0, 12)
}

function hoursAgo(hours: number, now: Date): Date {
  return new Date(now.getTime() - hours * 60 * 60 * 1000)
}

async function countDocuments(
  db: Db,
  collection: string,
  filter: Record<string, unknown>,
  hint?: string
): Promise<number> {
  const cursor = db.collection(collection).countDocuments(filter, {
    maxTimeMS: WALLBOARD_QUERY_MAX_TIME_MS,
    ...(hint ? { hint } : {}),
  })
  return cursor
}

async function countManagedOfferStates(db: Db): Promise<
  Record<(typeof MANAGED_OFFER_STATES)[number], number>
> {
  const rows = await db
    .collection("offers")
    .aggregate<{ _id: string; count: number }>(
      [
        { $match: { commerceDomain: MANAGED_SERVICE_COMMERCE_DOMAIN } },
        { $group: { _id: "$state", count: { $sum: 1 } } },
      ],
      { maxTimeMS: WALLBOARD_QUERY_MAX_TIME_MS }
    )
    .toArray()

  const counts = Object.fromEntries(
    MANAGED_OFFER_STATES.map((state) => [state, 0])
  ) as Record<(typeof MANAGED_OFFER_STATES)[number], number>

  for (const row of rows) {
    if ((MANAGED_OFFER_STATES as readonly string[]).includes(row._id)) {
      counts[row._id as (typeof MANAGED_OFFER_STATES)[number]] = row.count
    }
  }

  return counts
}

async function countManagedCheckoutStates(db: Db): Promise<{
  draft: number
  cancelled: number
}> {
  const rows = await db
    .collection("checkout_sessions")
    .aggregate<{ _id: string; count: number }>(
      [
        { $match: { commerceDomain: MANAGED_SERVICE_COMMERCE_DOMAIN } },
        { $group: { _id: "$state", count: { $sum: 1 } } },
      ],
      { maxTimeMS: WALLBOARD_QUERY_MAX_TIME_MS }
    )
    .toArray()

  const counts = { draft: 0, cancelled: 0 }
  for (const row of rows) {
    if (row._id === "draft" || row._id === "cancelled") {
      counts[row._id] = row.count
    }
  }
  return counts
}

export type WallboardSummaryDeps = Readonly<{
  loadConfig: () => AppConfig
  connectMongo: typeof connectMongo
  evaluateReadiness: typeof evaluateReadiness
  getConnectedUserCount: typeof getConnectedUserCount
  getSocketConnectionCount: typeof getSocketConnectionCount
  now?: () => Date
}>

const defaultDeps: WallboardSummaryDeps = {
  loadConfig,
  connectMongo,
  evaluateReadiness,
  getConnectedUserCount,
  getSocketConnectionCount,
  now: () => new Date(),
}

export async function buildWallboardSummary(
  deps: WallboardSummaryDeps = defaultDeps,
  cacheAgeSeconds = 0,
  stale = false
): Promise<WallboardSummary> {
  const config = deps.loadConfig()
  const now = deps.now?.() ?? new Date()
  const since24h = hoursAgo(24, now)
  const since7d = hoursAgo(24 * 7, now)

  const client = await deps.connectMongo()
  const db = client.db(config.mongodb.dbName)

  const [
    usersTotal,
    usersNew24h,
    usersNew7d,
    providers,
    shopPublished,
    servicesPublished,
    shopNew24h,
    servicesNew24h,
    offerStates,
    checkoutStates,
    readiness,
  ] = await Promise.all([
    countDocuments(db, "users", WALLBOARD_ACTIVE_USER_FILTER),
    countDocuments(db, "users", {
      ...WALLBOARD_ACTIVE_USER_FILTER,
      createdAt: { $gte: since24h },
    }),
    countDocuments(db, "users", {
      ...WALLBOARD_ACTIVE_USER_FILTER,
      createdAt: { $gte: since7d },
    }),
    countDocuments(db, "provider_profiles", { state: "active" }),
    countDocuments(
      db,
      "listings",
      WALLBOARD_PUBLISHED_LISTING_FILTER,
      PUBLIC_LISTING_INDEX_NAME
    ),
    countDocuments(
      db,
      "services",
      WALLBOARD_PUBLISHED_SERVICE_FILTER,
      SERVICE_PUBLIC_INDEX
    ),
    countDocuments(db, "listings", {
      ...WALLBOARD_PUBLISHED_LISTING_FILTER,
      publishedAt: { $gte: since24h },
    }),
    countDocuments(db, "services", {
      ...WALLBOARD_PUBLISHED_SERVICE_FILTER,
      activePublishedAt: { $gte: since24h },
    }),
    countManagedOfferStates(db),
    countManagedCheckoutStates(db),
    deps.evaluateReadiness(),
  ])

  const connectedNow = deps.getConnectedUserCount()
  const socketConnections = deps.getSocketConnectionCount()

  const offerTotal = Object.values(offerStates).reduce(
    (sum, value) => sum + value,
    0
  )
  const checkoutTotal = checkoutStates.draft + checkoutStates.cancelled

  const summary = wallboardSummarySchema.parse({
    version: WALLBOARD_API_VERSION,
    generatedAt: now.toISOString(),
    staleAfterSeconds: WALLBOARD_STALE_AFTER_SECONDS,
    cacheAgeSeconds,
    stale,
    users: {
      total: usersTotal,
      new24h: usersNew24h,
      new7d: usersNew7d,
      providers,
      ...(connectedNow !== null ? { connectedNow } : {}),
    },
    marketplace: {
      shopPublished,
      servicesPublished,
      newPublications24h: shopNew24h + servicesNew24h,
    },
    orders: {
      scope: "managed_commerce_only_v1",
      note: "Shop order lifecycle is not yet persisted in v2. Counts reflect managed-service offers and checkout sessions only.",
      shopOrdersImplemented: false,
      managedServiceOffers: {
        total: offerTotal,
        byState: offerStates,
      },
      managedServiceCheckouts: {
        total: checkoutTotal,
        byState: checkoutStates,
      },
    },
    system: {
      live: true,
      ready: readiness.ready,
      releaseSha: releaseSha(config),
      ...(socketConnections !== null ? { socketConnections } : {}),
    },
  })

  return summary
}
