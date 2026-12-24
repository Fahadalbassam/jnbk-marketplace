import { describe, it, expect } from "vitest"
import { ConversationEphemera } from "@/lib/realtime/conversation-ephemera"
const identity = {
  userId: "one",
  sessionId: "session",
  securityVersion: 1,
  networkDigest: "network",
}
describe("conversation ephemeral contributions", () => {
  it("aggregates tabs and expires typing at 8 seconds independently from presence", () => {
    const state = new ConversationEphemera()
    for (const tab of ["a", "b"]) {
      state.set(tab, identity, "conversation", "presence", true, 1000)
      state.set(tab, identity, "conversation", "typing", true, 1000)
    }
    state.set("a", identity, "conversation", "typing", false, 2000)
    const subject = { identity, conversationId: "conversation" }
    expect(state.aggregate(subject, 2000).typingUntil).toBe(9000)
    state.remove("a")
    expect(state.aggregate(subject, 2000).presenceUntil).toBe(31000)
    state.expire(9000)
    expect(state.aggregate(subject, 9000)).toEqual({
      typingUntil: 0,
      presenceUntil: 31000,
    })
    state.expire(31000)
    expect(state.leases.size).toBe(0)
    expect(state.aggregate(subject, 31000)).toEqual({
      typingUntil: 0,
      presenceUntil: 0,
    })
  })
  it("clears old selection, background presence and process restart without history", () => {
    const state = new ConversationEphemera()
    state.set("a", identity, "first", "presence", true, 0)
    state.set("a", identity, "second", "presence", true, 100)
    expect(
      state.aggregate({ identity, conversationId: "first" }, 100).presenceUntil
    ).toBe(0)
    state.set("a", identity, "second", "typing", true, 100)
    state.set("a", identity, "second", "presence", false, 200)
    expect(state.leases.size).toBe(0)
    expect(new ConversationEphemera().leases.size).toBe(0)
    expect(state.dirty.size).toBe(2)
  })
  it("does not start typing without a selected visible presence lease", () => {
    const state = new ConversationEphemera()
    state.set("a", identity, "first", "typing", true, 0)
    expect(state.leases.size).toBe(0)
  })
})
