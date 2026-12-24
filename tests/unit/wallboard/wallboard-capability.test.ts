import { describe, expect, it } from "vitest"

import {
  hasWallboardCapability,
  WALLBOARD_CAPABILITY_HEADER,
} from "@/lib/wallboard/capability"

const INGRESS = "trusted-ingress-marker-test-000000000000"
const CAPABILITY = "wallboard-capability-marker-test-000000000"

describe("hasWallboardCapability", () => {
  it("rejects requests without wallboard capability", () => {
    const headers = new Headers({
      "x-jnbk-ingress": INGRESS,
    })

    expect(
      hasWallboardCapability(
        headers,
        { enabled: true, capabilityMarker: CAPABILITY },
        {
          trustedProxy: {
            enabled: true,
            requiredIngressMarker: INGRESS,
          },
        } as never
      )
    ).toBe(false)
  })

  it("rejects forged capability without trusted ingress", () => {
    const headers = new Headers({
      [WALLBOARD_CAPABILITY_HEADER]: CAPABILITY,
    })

    expect(
      hasWallboardCapability(
        headers,
        { enabled: true, capabilityMarker: CAPABILITY },
        {
          trustedProxy: {
            enabled: true,
            requiredIngressMarker: INGRESS,
          },
        } as never
      )
    ).toBe(false)
  })

  it("accepts trusted ingress plus matching capability", () => {
    const headers = new Headers({
      "x-jnbk-ingress": INGRESS,
      [WALLBOARD_CAPABILITY_HEADER]: CAPABILITY,
    })

    expect(
      hasWallboardCapability(
        headers,
        { enabled: true, capabilityMarker: CAPABILITY },
        {
          trustedProxy: {
            enabled: true,
            requiredIngressMarker: INGRESS,
          },
        } as never
      )
    ).toBe(true)
  })

  it("rejects comma-separated forged headers", () => {
    const headers = new Headers({
      "x-jnbk-ingress": `${INGRESS},forged`,
      [WALLBOARD_CAPABILITY_HEADER]: CAPABILITY,
    })

    expect(
      hasWallboardCapability(
        headers,
        { enabled: true, capabilityMarker: CAPABILITY },
        {
          trustedProxy: {
            enabled: true,
            requiredIngressMarker: INGRESS,
          },
        } as never
      )
    ).toBe(false)
  })
})
