import { describe, expect, it } from "vitest"

import { MANAGED_OFFER_STATES } from "@/lib/contracts/services/managed-offer-v1"
import {
  WALLBOARD_ACTIVE_USER_FILTER,
  WALLBOARD_PUBLISHED_LISTING_FILTER,
  WALLBOARD_PUBLISHED_SERVICE_FILTER,
} from "@/lib/wallboard/metric-filters"

describe("wallboard metric filters", () => {
  it("uses canonical published listing predicates", () => {
    expect(WALLBOARD_PUBLISHED_LISTING_FILTER).toMatchObject({
      lifecycleState: "PUBLISHED",
      moderationState: "APPROVED",
      deletionState: "active",
      deletedAt: null,
    })
  })

  it("uses canonical published service predicates", () => {
    expect(WALLBOARD_PUBLISHED_SERVICE_FILTER).toMatchObject({
      visibilityState: "ACTIVE",
      adminSuppressionState: "NONE",
      deletionState: "active",
      deletedAt: null,
    })
  })

  it("counts only non-deleted users", () => {
    expect(WALLBOARD_ACTIVE_USER_FILTER).toEqual({
      deletedAt: { $exists: false },
    })
  })

  it("tracks all canonical managed offer states", () => {
    expect(MANAGED_OFFER_STATES).toEqual([
      "draft",
      "sent",
      "withdrawn",
      "declined",
      "expired",
      "superseded",
      "accepted",
    ])
  })
})
