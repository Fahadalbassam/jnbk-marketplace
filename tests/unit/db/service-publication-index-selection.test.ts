import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import {
  P3_1_RESERVED_UPLOAD_INDEX_MANIFEST,
  P4_1_RESERVED_SERVICE_PUBLICATION_INDEX_MANIFEST,
  RESERVED_INDEX_MANIFEST,
  type IndexDefinition,
} from "@/lib/db/index-manifest"
import {
  getServicePublicationIndexManifest,
  selectServicePublicationIndexes,
  SERVICE_PUBLICATION_INDEX_NAMES,
} from "@/lib/db/service-publication-index-selection"

function replaceDefinition(
  manifest: readonly IndexDefinition[],
  name: string,
  patch: Partial<IndexDefinition>
): readonly IndexDefinition[] {
  return manifest.map((definition) =>
    definition.name === name ? { ...definition, ...patch } : definition
  )
}

describe("P4.1 service publication inactive index selection", () => {
  it("selects exactly the locked three upload-reference definitions in order", () => {
    const selected = getServicePublicationIndexManifest()

    expect(SERVICE_PUBLICATION_INDEX_NAMES).toEqual([
      "ix_upload_references_subject_lookup",
      "uq_upload_references_active_parent_binding",
      "uq_upload_references_active_public_binding",
    ])
    expect(selected.map((definition) => definition.name)).toEqual(
      SERVICE_PUBLICATION_INDEX_NAMES
    )
    expect(selected).toHaveLength(3)
    expect(selected.every((definition) => definition.reservedInactive)).toBe(
      true
    )
    expect(Object.isFrozen(selected)).toBe(true)

    expect(selected[0]).toBe(
      P3_1_RESERVED_UPLOAD_INDEX_MANIFEST.find(
        (definition) =>
          definition.name === "ix_upload_references_subject_lookup"
      )
    )
    expect(selected[1]).toBe(
      P3_1_RESERVED_UPLOAD_INDEX_MANIFEST.find(
        (definition) =>
          definition.name === "uq_upload_references_active_parent_binding"
      )
    )
    expect(selected[2]).toBe(
      P4_1_RESERVED_SERVICE_PUBLICATION_INDEX_MANIFEST[0]
    )
  })

  it("pins the public-binding key order, uniqueness, and partial predicate", () => {
    const publicBinding = getServicePublicationIndexManifest()[2]

    expect(Object.keys(publicBinding.keys)).toEqual([
      "uploadId",
      "referenceType",
      "subjectType",
      "subjectId",
    ])
    expect(publicBinding).toEqual({
      name: "uq_upload_references_active_public_binding",
      collection: "upload_references",
      keys: {
        uploadId: 1,
        referenceType: 1,
        subjectType: 1,
        subjectId: 1,
      },
      unique: true,
      partialFilterExpression: {
        state: "ACTIVE",
        referenceType: "PUBLIC_BINDING",
        subjectType: "service_publication",
      },
      reservedInactive: true,
    })
    expect(publicBinding.keys).not.toHaveProperty("subjectVersion")
  })

  it("rejects missing, duplicate, active, moved, or structurally altered entries", () => {
    const missing = RESERVED_INDEX_MANIFEST.filter(
      (definition) =>
        definition.name !== "uq_upload_references_active_public_binding"
    )
    expect(() => selectServicePublicationIndexes(missing)).toThrow(
      "uq_upload_references_active_public_binding"
    )

    const duplicate = Object.freeze([
      ...RESERVED_INDEX_MANIFEST,
      RESERVED_INDEX_MANIFEST.find(
        (definition) =>
          definition.name === "ix_upload_references_subject_lookup"
      )!,
    ])
    expect(() => selectServicePublicationIndexes(duplicate)).toThrow(
      "ix_upload_references_subject_lookup"
    )

    expect(() =>
      selectServicePublicationIndexes(
        replaceDefinition(
          RESERVED_INDEX_MANIFEST,
          "uq_upload_references_active_public_binding",
          { reservedInactive: false }
        )
      )
    ).toThrow("uq_upload_references_active_public_binding")
    expect(() =>
      selectServicePublicationIndexes(
        replaceDefinition(
          RESERVED_INDEX_MANIFEST,
          "uq_upload_references_active_public_binding",
          { collection: "uploads" }
        )
      )
    ).toThrow("uq_upload_references_active_public_binding")
    expect(() =>
      selectServicePublicationIndexes(
        replaceDefinition(
          RESERVED_INDEX_MANIFEST,
          "uq_upload_references_active_public_binding",
          {
            keys: {
              uploadId: 1,
              referenceType: 1,
              subjectType: 1,
              subjectId: 1,
              subjectVersion: 1,
            },
          }
        )
      )
    ).toThrow("uq_upload_references_active_public_binding")
    expect(() =>
      selectServicePublicationIndexes(
        replaceDefinition(
          RESERVED_INDEX_MANIFEST,
          "uq_upload_references_active_public_binding",
          {
            partialFilterExpression: {
              state: "ACTIVE",
              referenceType: "PUBLIC_BINDING",
              subjectType: "service_gig",
            },
          }
        )
      )
    ).toThrow("uq_upload_references_active_public_binding")
  })

  it("is pure selection code with no physical index or document operation", () => {
    const source = readFileSync(
      path.join(
        process.cwd(),
        "lib",
        "db",
        "service-publication-index-selection.ts"
      ),
      "utf8"
    )

    expect(source.startsWith('import "server-only"')).toBe(true)
    expect(source).not.toMatch(/\bcreateIndex(?:es)?\s*\(/u)
    expect(source).not.toMatch(
      /\.(?:insert|insertOne|update|updateOne|delete|deleteOne|bulkWrite)\s*\(/u
    )
    expect(source).not.toContain('from "mongodb"')
  })
})
