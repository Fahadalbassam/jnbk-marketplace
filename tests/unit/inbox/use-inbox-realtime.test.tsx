import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
const fake = vi.hoisted(() => ({
  ephemeral: null as
    null | ((state: { typing: boolean; connected: boolean }) => void),
  typing: vi.fn(),
}))
vi.mock("@/features/inbox/realtime/inbox-transport", () => ({
  createInboxTransport: (options: { ephemeral: typeof fake.ephemeral }) => {
    fake.ephemeral = options.ephemeral
    return {
      start: vi.fn(),
      visibility: vi.fn(),
      resume: vi.fn(),
      close: vi.fn(),
      select: vi.fn(),
      typing: fake.typing,
    }
  },
}))
import { useInboxRealtime } from "@/features/inbox/realtime/use-inbox-realtime"
describe("Inbox realtime hook projection", () => {
  it("keeps the counterpart typing boolean distinct from the local composer action", () => {
    const { result, unmount } = renderHook(() =>
      useInboxRealtime(null, async () => undefined)
    )
    expect(result.current.typing).toBe(false)
    act(() => fake.ephemeral!({ typing: false, connected: true }))
    expect(result.current.connected).toBe(true)
    expect(result.current.typing).toBe(false)
    act(() => fake.ephemeral!({ typing: true, connected: true }))
    expect(result.current.typing).toBe(true)
    act(() => result.current.setTyping(false))
    expect(fake.typing).toHaveBeenCalledWith(false)
    unmount()
  })
})
