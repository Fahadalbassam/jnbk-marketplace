import { describe, expect, it } from "vitest"

import {
  ADDRESS_RETENTION_POLICY_AUTHORITY,
  ADDRESS_RETENTION_POLICY_V1,
  ADDRESS_RETENTION_POLICY_VERSION,
  addCalendarMonthsUtc,
  computeAddressReconfirmationState,
  computeDeletedAddressPurgeSchedule,
  evaluateAddressRetentionAction,
  evaluateAddressSelectableForNewCommerce,
} from "@/lib/account/addresses/retention"

const EDITED_AT = new Date("2024-01-31T15:30:00.000Z")

describe("OperationalAddressV2 retention policy", () => {
  it("pins provisional controls without claiming statutory durations", () => {
    expect(ADDRESS_RETENTION_POLICY_AUTHORITY).toBe(
      "PROVISIONAL_JNBK_OPERATIONAL_CONTROLS"
    )
    expect(ADDRESS_RETENTION_POLICY_V1).toMatchObject({
      version: "operational-address-retention-v1",
      activeSavedAddress: {
        reconfirmAfterCalendarMonths: 24,
        softDeleteAfterReconfirmationDays: 90,
      },
      deletedOrSupersededAddress: {
        precisePiiPurgeWithinDays: 30,
        tombstoneCalendarMonths: 24,
      },
      abandonedCheckoutSnapshot: { afterCheckoutExpiryDays: 7 },
      paidOrderPrecisePii: { afterClosureCalendarMonths: 24 },
      sanitizedOtoTelemetry: { afterOperationClosureMonths: 12 },
      productionBackup: { privateAlphaMaximumDays: 35 },
    })
  })

  it("uses calendar-month arithmetic including end-of-month clamping", () => {
    expect(
      addCalendarMonthsUtc(
        new Date("2024-02-29T10:11:12.000Z"),
        24
      ).toISOString()
    ).toBe("2026-02-28T10:11:12.000Z")
    expect(addCalendarMonthsUtc(EDITED_AT, 1).toISOString()).toBe(
      "2024-02-29T15:30:00.000Z"
    )
  })

  it("reconfirms 24 calendar months after the later use or edit", () => {
    const result = computeAddressReconfirmationState({
      policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
      lastOwnerEditedAt: EDITED_AT,
      lastPurposeUseAt: new Date("2024-03-15T15:30:00.000Z"),
      evaluatedAt: new Date("2026-03-15T15:30:00.000Z"),
      activeHold: false,
    })
    expect(result.action).toBe("RECONFIRM_REQUIRED")
    expect(result.reconfirmRequiredAt?.toISOString()).toBe(
      "2026-03-15T15:30:00.000Z"
    )
    expect(result.softDeleteDueAt?.toISOString()).toBe(
      "2026-06-13T15:30:00.000Z"
    )
  })

  it("makes a reconfirmation-required address ineligible for new commerce", () => {
    expect(
      evaluateAddressSelectableForNewCommerce({
        state: "active",
        policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
        lastOwnerEditedAt: EDITED_AT,
        lastPurposeUseAt: null,
        evaluatedAt: new Date("2026-01-31T15:30:00.000Z"),
        activeHold: false,
      })
    ).toEqual({
      selectableForNewCommerce: false,
      action: "RECONFIRM_REQUIRED",
    })
  })

  it("marks soft deletion due 90 days after reconfirmation", () => {
    const result = evaluateAddressRetentionAction({
      state: "active",
      policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
      lastOwnerEditedAt: EDITED_AT,
      lastPurposeUseAt: null,
      evaluatedAt: new Date("2026-05-01T15:30:00.000Z"),
      activeHold: false,
    })
    expect(result.action).toBe("SOFT_DELETE_DUE")
  })

  it("calculates 30-day precise PII and 24-month tombstone schedules", () => {
    const deletedAt = new Date("2024-02-29T10:00:00.000Z")
    const precise = computeDeletedAddressPurgeSchedule({
      policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
      deletedOrSupersededAt: deletedAt,
      evaluatedAt: new Date("2024-03-30T10:00:00.000Z"),
      activeHold: false,
    })
    expect(precise.action).toBe("PRECISE_PII_PURGE_DUE")
    expect(precise.precisePiiPurgeAfter?.toISOString()).toBe(
      "2024-03-30T10:00:00.000Z"
    )
    expect(precise.tombstonePurgeAfter?.toISOString()).toBe(
      "2026-02-28T10:00:00.000Z"
    )

    const tombstone = computeDeletedAddressPurgeSchedule({
      policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
      deletedOrSupersededAt: deletedAt,
      evaluatedAt: new Date("2026-02-28T10:00:00.000Z"),
      activeHold: false,
    })
    expect(tombstone.action).toBe("TOMBSTONE_PURGE_DUE")
  })

  it("fails closed for unknown policy and invalid timestamps", () => {
    expect(
      computeAddressReconfirmationState({
        policyVersion: "unknown",
        lastOwnerEditedAt: EDITED_AT,
        lastPurposeUseAt: null,
        evaluatedAt: new Date("2025-01-01T00:00:00.000Z"),
        activeHold: false,
      }).action
    ).toBe("BLOCKED_POLICY_UNKNOWN")
    expect(
      computeAddressReconfirmationState({
        policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
        lastOwnerEditedAt: null,
        lastPurposeUseAt: null,
        evaluatedAt: new Date("2025-01-01T00:00:00.000Z"),
        activeHold: false,
      }).action
    ).toBe("BLOCKED_TIMESTAMP_INVALID")
    expect(
      computeDeletedAddressPurgeSchedule({
        policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
        deletedOrSupersededAt: new Date(Number.NaN),
        evaluatedAt: new Date("2025-01-01T00:00:00.000Z"),
        activeHold: false,
      }).action
    ).toBe("BLOCKED_TIMESTAMP_INVALID")
  })

  it("lets a legal hold suppress destruction without restoring selectability", () => {
    const retention = computeAddressReconfirmationState({
      policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
      lastOwnerEditedAt: EDITED_AT,
      lastPurposeUseAt: null,
      evaluatedAt: new Date("2026-05-01T15:30:00.000Z"),
      activeHold: true,
    })
    expect(retention).toMatchObject({
      action: "NONE",
      destructiveActionSuppressedByHold: true,
      suppressedAction: "SOFT_DELETE_DUE",
    })
    expect(
      evaluateAddressSelectableForNewCommerce({
        state: "active",
        policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
        lastOwnerEditedAt: EDITED_AT,
        lastPurposeUseAt: null,
        evaluatedAt: new Date("2026-05-01T15:30:00.000Z"),
        activeHold: true,
      }).selectableForNewCommerce
    ).toBe(false)
  })
})
