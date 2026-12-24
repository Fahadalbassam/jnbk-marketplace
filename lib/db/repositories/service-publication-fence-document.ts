import "server-only"

import {
  parseDate,
  parseLowercaseUuid,
  parsePositiveInteger,
  parseSchemaVersion,
  readPersistenceRecord,
} from "@/lib/db/repositories/service-persistence"

export const SERVICE_PUBLICATION_FENCE_SCHEMA_VERSION = 1 as const

export type ServicePublicationFenceDocument = Readonly<{
  _id: string
  schemaVersion: typeof SERVICE_PUBLICATION_FENCE_SCHEMA_VERSION
  epoch: number
  updatedAt: Date
}>

export const SERVICE_PUBLICATION_FENCE_PROJECTION = Object.freeze({
  _id: 1,
  schemaVersion: 1,
  epoch: 1,
  updatedAt: 1,
} as const satisfies Record<keyof ServicePublicationFenceDocument, 1>)

export function parseServicePublicationFenceDocument(
  value: unknown
): ServicePublicationFenceDocument {
  const document = readPersistenceRecord(
    value,
    Object.keys(SERVICE_PUBLICATION_FENCE_PROJECTION),
    [],
    "Service publication fence document"
  )

  return Object.freeze({
    _id: parseLowercaseUuid(
      document._id,
      "Service publication fence providerProfileId"
    ),
    schemaVersion: parseSchemaVersion(
      document.schemaVersion,
      "Service publication fence schemaVersion"
    ),
    epoch: parsePositiveInteger(
      document.epoch,
      "Service publication fence epoch"
    ),
    updatedAt: parseDate(
      document.updatedAt,
      "Service publication fence updatedAt"
    ),
  })
}
