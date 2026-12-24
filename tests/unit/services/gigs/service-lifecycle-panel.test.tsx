import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { ServiceLifecyclePanel } from "@/components/jnbk/services/service-lifecycle-panel"
import { selectServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
import { selectServiceLifecycleCopy } from "@/components/jnbk/services/service-lifecycle-copy"
import { selectServiceStateCopy } from "@/components/jnbk/services/service-state-copy"
import type { ServiceGigOwnerDraftDto } from "@/components/jnbk/services/services-api-client"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const mocks = vi.hoisted(() => ({
  generateIdempotencyKey: vi.fn(() => "a".repeat(32)),
  submitServicePublication: vi.fn(),
  pauseServicePublication: vi.fn(),
  resumeServicePublication: vi.fn(),
  startServiceReplacement: vi.fn(),
  archiveServiceGig: vi.fn(),
}))

vi.mock(
  "@/components/jnbk/services/services-api-client",
  async (loadOriginal) => ({
    ...(await loadOriginal<
      typeof import("@/components/jnbk/services/services-api-client")
    >()),
    ...mocks,
  })
)

const draft = {
  serviceId: "22222222-2222-4222-8222-222222222222",
  content: {
    contentLocale: "en",
    title: "Original public title",
    description: "Original public description",
    categoryKey: "graphics-design.logo-design",
    selectedSkillIds: [],
    serviceType: null,
    metadataValues: {},
    packageMode: "fixed",
    packages: [],
    extras: [],
    buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
    mediaUploadIds: [],
  },
  releaseRefs: {
    taxonomy: { kind: "service-taxonomy", id: "taxonomy", version: "1.0.0" },
    gigSchema: { kind: "service-gig-schema", id: "gig", version: "1.0.0" },
    briefSchema: null,
  },
  states: {
    draftState: "DRAFT",
    readinessState: "READY",
    moderationState: "NOT_SUBMITTED",
    visibilityState: "ACTIVE",
    adminSuppressionState: "NONE",
  },
  readiness: {
    sourceDraftVersion: 7,
    issues: [],
    checkedAt: "2026-09-09T12:00:00.000Z",
  },
  version: 7,
  createdAt: "2026-09-09T10:00:00.000Z",
  updatedAt: "2026-09-09T12:00:00.000Z",
} as const satisfies ServiceGigOwnerDraftDto

let props: Omit<
  React.ComponentProps<typeof ServiceLifecyclePanel>,
  "draft" | "onReload"
>

beforeAll(async () => {
  const dictionary = await getDictionary("en")
  props = {
    copy: selectServiceLifecycleCopy(dictionary),
    editorCopy: selectServiceEditorCopy(dictionary),
    stateCopy: selectServiceStateCopy(dictionary),
  }
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.generateIdempotencyKey.mockReturnValue("a".repeat(32))
})

describe("ServiceLifecyclePanel", () => {
  it("publishes a ready replacement without offering a second replacement", () => {
    render(
      <ServiceLifecyclePanel {...props} draft={draft} onReload={vi.fn()} />
    )

    expect(
      screen.getByRole("button", { name: props.copy.servicesLifecyclePublish })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: props.copy.servicesLifecycleStartReplacement,
      })
    ).not.toBeInTheDocument()
  })

  it("reuses the command key and reloads canonical state after an unknown outcome", async () => {
    mocks.submitServicePublication.mockResolvedValue({
      ok: false,
      code: "unknown",
    })
    const onReload = vi.fn()
    render(
      <ServiceLifecyclePanel {...props} draft={draft} onReload={onReload} />
    )

    for (let attempt = 0; attempt < 2; attempt += 1) {
      fireEvent.click(
        screen.getByRole("button", {
          name: props.copy.servicesLifecyclePublish,
        })
      )
      fireEvent.click(
        await screen.findByRole("button", {
          name: props.copy.servicesLifecycleConfirm,
        })
      )
      await waitFor(() =>
        expect(mocks.submitServicePublication).toHaveBeenCalledTimes(
          attempt + 1
        )
      )
    }

    expect(mocks.generateIdempotencyKey).toHaveBeenCalledTimes(1)
    expect(mocks.submitServicePublication.mock.calls[0]?.[1]).toBe(
      mocks.submitServicePublication.mock.calls[1]?.[1]
    )
    expect(onReload).toHaveBeenCalledTimes(2)
  })
})
