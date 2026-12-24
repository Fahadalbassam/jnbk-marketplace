import "server-only"

import { randomUUID } from "node:crypto"

import type { Db, MongoClient } from "mongodb"

import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import { createUploadRepository } from "@/lib/db/repositories/upload.repository"
import type { ServiceMediaApplicationDependencies } from "@/lib/services/gigs/service-media-application"
import { createServiceMediaUploadTransactionParticipant } from "@/lib/uploads/service-media-transaction-participant"

export type ServiceMediaRuntimeInput = Readonly<{
  client: MongoClient
  db: Db
  now?: () => Date
  uuid?: () => string
}>

function latchTrustedRuntimeNow(source: () => Date): () => Date {
  const value = source()
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new TypeError("Service media trusted time is invalid")
  }
  const timestamp = value.getTime()
  return () => new Date(timestamp)
}

export function createServiceMediaRuntimeDependencies(
  input: ServiceMediaRuntimeInput
): ServiceMediaApplicationDependencies {
  const now = latchTrustedRuntimeNow(input.now ?? (() => new Date()))
  const uploadRepository = createUploadRepository({ db: input.db })
  return Object.freeze({
    providerProfiles: new ProviderProfileRepository({ db: input.db, now }),
    providerRestrictions: new ProviderRestrictionRepository({ db: input.db }),
    capabilityGrants: new CapabilityGrantRepository({ db: input.db, now }),
    serviceGigs: new ServiceGigRepository({ db: input.db, now }),
    uploads: uploadRepository,
    audit: new ServiceGigAuditRepository({ db: input.db }),
    idempotency: new ServiceGigIdempotencyRepository({ db: input.db, now }),
    mediaParticipant: createServiceMediaUploadTransactionParticipant({
      db: input.db,
    }),
    runTransaction: (context, run) =>
      runServiceGigTransaction(input.client, context, run),
    now,
    uuid: input.uuid ?? randomUUID,
  })
}
