/**
 * @vitest-environment node
 */
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import {
  buildVnx1CBriefSchemaCandidate,
  VNX1_C_BRIEF_OUTPUT_PATH,
  VNX1_C_BRIEF_RELEASE_ID,
} from "../../../scripts/taxonomy/generate-vnx1-c-brief-schema.mjs"
import { writeImmutableJson } from "../../../scripts/taxonomy/immutable-artifact-writer.mjs"

const builtCandidate = buildVnx1CBriefSchemaCandidate()

describe("VNX1-C Brief immutable writer regeneration", () => {
  it("regenerates byte-identically through the immutable writer", () => {
    const before = readFileSync(VNX1_C_BRIEF_OUTPUT_PATH)
    writeImmutableJson(VNX1_C_BRIEF_OUTPUT_PATH, builtCandidate, {
      releaseId: VNX1_C_BRIEF_RELEASE_ID,
    })
    expect(readFileSync(VNX1_C_BRIEF_OUTPUT_PATH).equals(before)).toBe(true)
  })
})
