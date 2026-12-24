import { z } from "zod"

import { MANAGED_OFFER_STATES } from "@/lib/contracts/services/managed-offer-v1"

export const WALLBOARD_API_VERSION = "v1" as const
export const WALLBOARD_STALE_AFTER_SECONDS = 30 as const
export const WALLBOARD_CACHE_TTL_MS = 20_000 as const
export const WALLBOARD_QUERY_MAX_TIME_MS = 5_000 as const

const nonNegativeInt = z.number().int().min(0)

const managedOfferStateCountsSchema = z
  .object(
    Object.fromEntries(
      MANAGED_OFFER_STATES.map((state) => [state, nonNegativeInt])
    )
  )
  .strict()

const managedCheckoutStateCountsSchema = z
  .object({
    draft: nonNegativeInt,
    cancelled: nonNegativeInt,
  })
  .strict()

export const wallboardSummarySchema = z
  .object({
    version: z.literal(WALLBOARD_API_VERSION),
    generatedAt: z.string().datetime(),
    staleAfterSeconds: z.literal(WALLBOARD_STALE_AFTER_SECONDS),
    cacheAgeSeconds: nonNegativeInt,
    stale: z.boolean(),

    users: z
      .object({
        total: nonNegativeInt,
        new24h: nonNegativeInt,
        new7d: nonNegativeInt,
        providers: nonNegativeInt,
        connectedNow: nonNegativeInt.optional(),
      })
      .strict(),

    marketplace: z
      .object({
        shopPublished: nonNegativeInt,
        servicesPublished: nonNegativeInt,
        newPublications24h: nonNegativeInt,
      })
      .strict(),

    orders: z
      .object({
        scope: z.literal("managed_commerce_only_v1"),
        note: z.string(),
        shopOrdersImplemented: z.literal(false),
        managedServiceOffers: z
          .object({
            total: nonNegativeInt,
            byState: managedOfferStateCountsSchema,
          })
          .strict(),
        managedServiceCheckouts: z
          .object({
            total: nonNegativeInt,
            byState: managedCheckoutStateCountsSchema,
          })
          .strict(),
      })
      .strict(),

    system: z
      .object({
        live: z.boolean(),
        ready: z.boolean(),
        releaseSha: z.string().min(1).max(64),
        socketConnections: nonNegativeInt.optional(),
      })
      .strict(),
  })
  .strict()

export type WallboardSummary = z.infer<typeof wallboardSummarySchema>

export const WALLBOARD_PII_KEYS = Object.freeze([
  "email",
  "phone",
  "username",
  "displayName",
  "address",
  "iban",
  "orderId",
  "userId",
  "title",
  "body",
  "message",
])
