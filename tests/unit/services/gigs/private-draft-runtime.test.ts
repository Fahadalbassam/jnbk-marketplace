import { describe, expect, it, vi } from "vitest"

import {
  assertPrivateServiceDraftStoredReleaseRefs,
  createPrivateServiceDraftRuntimeDependencies,
  resolvePrivateServiceDraftPublishedReleaseRefs,
} from "@/lib/services/gigs/private-draft-runtime"

describe("private Service draft release runtime", () => {
  it("latches one validated trusted instant for the request-scoped runtime", () => {
    const sourceDate = new Date("2026-08-20T08:30:00.000Z")
    const now = vi.fn(() => sourceDate)
    const dependencies = createPrivateServiceDraftRuntimeDependencies({
      client: {} as never,
      db: {} as never,
      now,
    })

    sourceDate.setUTCFullYear(2030)
    const first = dependencies.now()
    const second = dependencies.now()

    expect(now).toHaveBeenCalledTimes(1)
    expect(first.toISOString()).toBe("2026-08-20T08:30:00.000Z")
    expect(second.toISOString()).toBe("2026-08-20T08:30:00.000Z")
    expect(first).not.toBe(second)
    expect(() =>
      createPrivateServiceDraftRuntimeDependencies({
        client: {} as never,
        db: {} as never,
        now: () => new Date(Number.NaN),
      })
    ).toThrow("Private Service draft trusted time is invalid")
  })

  it("binds new drafts to the current published Service bundle server-side", () => {
    const refs = resolvePrivateServiceDraftPublishedReleaseRefs()

    expect(refs).toMatchObject({
      taxonomy: {
        kind: "service-taxonomy",
        id: "service-taxonomy-published-vnext-2026-08-17",
        version: "1.0.0",
        status: "published",
      },
      gigSchema: {
        kind: "service-gig-schema",
        id: "service-gig-schema-published-vnext-2026-08-17",
        version: "1.0.0",
        status: "published",
      },
      briefSchema: {
        kind: "service-brief-schema",
        id: "service-brief-schema-published-vnext-2026-08-17",
        version: "1.0.0",
        status: "published",
      },
    })
    expect(() => assertPrivateServiceDraftStoredReleaseRefs(refs)).not.toThrow()
  })

  it("fails closed when a frozen artifact hash is not registry-exact", () => {
    const refs = resolvePrivateServiceDraftPublishedReleaseRefs()
    const tampered = {
      ...refs,
      taxonomy: {
        ...refs.taxonomy,
        artifactSha256: "0".repeat(64),
      },
    }

    expect(() => assertPrivateServiceDraftStoredReleaseRefs(tampered)).toThrow(
      "does not match its registered artifact"
    )
  })

  it("does not accept client-shaped candidate status as production authority", () => {
    const refs = resolvePrivateServiceDraftPublishedReleaseRefs()
    const candidate = {
      ...refs,
      gigSchema: { ...refs.gigSchema, status: "candidate" as const },
    }

    expect(() => assertPrivateServiceDraftStoredReleaseRefs(candidate)).toThrow(
      "does not match its registered artifact"
    )
  })

  it("rejects a frozen ref set that drops the published bundle brief schema", () => {
    const refs = resolvePrivateServiceDraftPublishedReleaseRefs()

    expect(() =>
      assertPrivateServiceDraftStoredReleaseRefs({
        ...refs,
        briefSchema: null,
      })
    ).toThrow("Stored Service Brief schema release is missing")
  })
})
