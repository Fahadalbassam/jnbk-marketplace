import { describe, expect, it, vi } from "vitest"

import {
  createStepUpChallengeSnapshot,
  deriveStepUpChallengeExpiresAtMs,
  deriveStepUpChallengePurgeAfterMs,
  generateStepUpChallengeHandle,
  isAllowedStepUpFinalTarget,
  isValidStepUpChallengeHandle,
  STEP_UP_CHALLENGE_ACTION_FAMILY,
  STEP_UP_FINAL_TARGETS,
} from "@/lib/security/step-up/challenge"
import {
  STEP_UP_MAX_HIGH_RISK_AGE_MS,
  STEP_UP_REPLAY_RETENTION_MS,
} from "@/lib/security/step-up/types"

const userId = "00000000-0000-4000-8000-000000000701"
const identityLinkId = "link-1"
const webSessionId = "ws-session-1"
const now = new Date("2026-08-26T12:00:00.000Z")

function snapshotInput(overrides: Record<string, unknown> = {}) {
  return {
    userId,
    identityLinkId,
    webSessionId,
    securityVersion: 1,
    finalTarget: STEP_UP_FINAL_TARGETS[0],
    now,
    ...overrides,
  }
}

describe("step-up challenge domain", () => {
  it("generates exactly 32 CSPRNG bytes encoded as 43-char base64url", () => {
    const handle = generateStepUpChallengeHandle()
    expect(handle).toHaveLength(43)
    expect(Buffer.from(handle, "base64url")).toHaveLength(32)
    expect(isValidStepUpChallengeHandle(handle)).toBe(true)
  })

  it.each([
    "",
    "short",
    "A".repeat(44),
    "abc+def",
    "abc/def",
    "abc def",
    "abc=def",
    "🙂".repeat(43),
    Object("boxed"),
    ["array-like"],
    Buffer.from("x".repeat(32)).toString("base64"),
  ])("rejects malformed handle %#", (value) => {
    expect(isValidStepUpChallengeHandle(value)).toBe(false)
  })

  it("fixes action family to settlement_beneficiary_write", () => {
    const snapshot = createStepUpChallengeSnapshot(snapshotInput())
    expect(snapshot.actionFamily).toBe(STEP_UP_CHALLENGE_ACTION_FAMILY)
    expect(snapshot.actionFamily).toBe("settlement_beneficiary_write")
  })

  it.each(STEP_UP_FINAL_TARGETS)("accepts allowlisted target %s", (target) => {
    expect(isAllowedStepUpFinalTarget(target)).toBe(true)
    const snapshot = createStepUpChallengeSnapshot(
      snapshotInput({ finalTarget: target })
    )
    expect(snapshot.finalTarget).toBe(target)
  })

  it.each([
    "https://evil.example/en/dashboard/settings/settlement",
    "//evil.example/en/dashboard/settings/settlement",
    "/en/dashboard/settings/settlement?x=1",
    "/en/dashboard/settings/settlement#x",
    "/en/dashboard/settings/settlement/",
    "/EN/dashboard/settings/settlement",
    " /en/dashboard/settings/settlement",
    "/en/dashboard/settings/settlement ",
    "/en/dashboard/settings/../admin",
    "/en/dashboard/settings/%2e%2e/admin",
    "\\en\\dashboard\\settings\\settlement",
    "/fr/dashboard/settings/settlement",
  ])("rejects unsafe target %s", (target) => {
    expect(isAllowedStepUpFinalTarget(target)).toBe(false)
    expect(() => createStepUpChallengeSnapshot(snapshotInput({ finalTarget: target })))
      .toThrow()
  })

  it("rejects invalid clock values", () => {
    expect(() =>
      createStepUpChallengeSnapshot(snapshotInput({ now: new Date("invalid") }))
    ).toThrow()
    expect(() =>
      createStepUpChallengeSnapshot(snapshotInput({ now: Number.NaN }))
    ).toThrow()
  })

  it("ignores overridden Date instance methods", () => {
    const hostile = new Date(now)
    Object.defineProperty(hostile, "getTime", {
      value: () => 0,
    })
    const snapshot = createStepUpChallengeSnapshot(snapshotInput({ now: hostile }))
    expect(snapshot.createdAtMs).toBe(now.getTime())
  })

  it("reads accessor-backed inputs once", () => {
    const userIdGetter = vi.fn(() => userId)
    const bindings = {
      get userId() {
        return userIdGetter()
      },
      identityLinkId,
      webSessionId,
      securityVersion: 1,
      finalTarget: STEP_UP_FINAL_TARGETS[0],
      now,
    }
    const snapshot = createStepUpChallengeSnapshot(bindings)
    expect(snapshot.userId).toBe(userId)
    expect(userIdGetter).toHaveBeenCalledTimes(1)
  })

  it("cannot mutate snapshot timing after construction", () => {
    const snapshot = createStepUpChallengeSnapshot(snapshotInput())
    const createdAtMs = snapshot.createdAtMs
    expect(() => {
      ;(snapshot as { createdAtMs: number }).createdAtMs = createdAtMs + 1
    }).toThrow()
  })

  it("uses exact five-minute expiry and 60-second purge grace", () => {
    const snapshot = createStepUpChallengeSnapshot(snapshotInput())
    expect(snapshot.expiresAtMs - snapshot.createdAtMs).toBe(
      STEP_UP_MAX_HIGH_RISK_AGE_MS
    )
    expect(snapshot.purgeAfterMs - snapshot.expiresAtMs).toBe(
      STEP_UP_REPLAY_RETENTION_MS
    )
    expect(deriveStepUpChallengeExpiresAtMs(snapshot.createdAtMs)).toBe(
      snapshot.expiresAtMs
    )
    expect(deriveStepUpChallengePurgeAfterMs(snapshot.expiresAtMs)).toBe(
      snapshot.purgeAfterMs
    )
  })

  it("requires bounded primitive identifiers and safe securityVersion", () => {
    expect(() =>
      createStepUpChallengeSnapshot(snapshotInput({ userId: "" }))
    ).toThrow()
    expect(() =>
      createStepUpChallengeSnapshot(snapshotInput({ securityVersion: -1 }))
    ).toThrow()
    expect(() =>
      createStepUpChallengeSnapshot(snapshotInput({ securityVersion: 1.5 }))
    ).toThrow()
  })

  it("rejects caller Date mutation altering reserved timing", () => {
    const mutableNow = new Date(now)
    const snapshot = createStepUpChallengeSnapshot(
      snapshotInput({ now: mutableNow })
    )
    mutableNow.setTime(mutableNow.getTime() + 60_000)
    expect(snapshot.createdAtMs).toBe(now.getTime())
  })
})
