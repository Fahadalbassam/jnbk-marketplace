import "server-only"

import { isDeepStrictEqual } from "node:util"

import {
  RESERVED_INDEX_MANIFEST,
  type IndexDefinition,
} from "@/lib/db/index-manifest"

export const SERVICE_PUBLICATION_INDEX_NAMES = Object.freeze([
  "ix_upload_references_subject_lookup",
  "uq_upload_references_active_parent_binding",
  "uq_upload_references_active_public_binding",
] as const)

const EXPECTED_SERVICE_PUBLICATION_INDEX_DEFINITIONS = Object.freeze([
  Object.freeze({
    name: "ix_upload_references_subject_lookup",
    collection: "upload_references",
    keys: {
      subjectType: 1,
      subjectId: 1,
      referenceType: 1,
      state: 1,
      _id: 1,
    } as const,
    reservedInactive: true,
  }),
  Object.freeze({
    name: "uq_upload_references_active_parent_binding",
    collection: "upload_references",
    keys: {
      uploadId: 1,
      referenceType: 1,
      subjectType: 1,
      subjectId: 1,
    } as const,
    unique: true,
    partialFilterExpression: {
      state: "ACTIVE",
      referenceType: "PARENT_BINDING",
      subjectType: "service_gig",
    },
    reservedInactive: true,
  }),
  Object.freeze({
    name: "uq_upload_references_active_public_binding",
    collection: "upload_references",
    keys: {
      uploadId: 1,
      referenceType: 1,
      subjectType: 1,
      subjectId: 1,
    } as const,
    unique: true,
    partialFilterExpression: {
      state: "ACTIVE",
      referenceType: "PUBLIC_BINDING",
      subjectType: "service_publication",
    },
    reservedInactive: true,
  }),
] as const satisfies readonly IndexDefinition[])

export function selectServicePublicationIndexes(
  manifest: readonly IndexDefinition[] = RESERVED_INDEX_MANIFEST
): readonly IndexDefinition[] {
  const selected = SERVICE_PUBLICATION_INDEX_NAMES.map((name, index) => {
    const matches = manifest.filter((definition) => definition.name === name)
    if (
      matches.length !== 1 ||
      !isDeepStrictEqual(
        matches[0],
        EXPECTED_SERVICE_PUBLICATION_INDEX_DEFINITIONS[index]
      )
    ) {
      throw new Error(
        `Service publication index manifest entry is unavailable: ${name}`
      )
    }
    return matches[0]
  })

  return Object.freeze(selected)
}

export function getServicePublicationIndexManifest(): readonly IndexDefinition[] {
  return selectServicePublicationIndexes(RESERVED_INDEX_MANIFEST)
}
