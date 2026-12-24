import { describe, expect, it } from "vitest"

import {
  buildCallbackDiagnosticLogLine,
  classifyCallbackCatchError,
  classifyOrchestrationReasonCode,
  classifyOrchestrationResult,
  isConnectionClaimMissing,
  isMongoConnectivityError,
  isMongoDuplicateKeyError,
  logCallbackDiagnostic,
} from "@/lib/auth/callback-diagnostic"
import { MongoConfigurationError } from "@/lib/db/errors"

describe("callback diagnostic classification", () => {
  it.each([
    ["ISSUER_MISMATCH", undefined, "issuer_mismatch"],
    ["CONNECTION_UNKNOWN", "jnbk-test-db", "connection_not_allowed"],
    ["PROVISIONING_TOMBSTONE", "jnbk-test-db", "identity_tombstoned"],
    ["MAPPING_TOMBSTONED", "jnbk-test-db", "identity_tombstoned"],
    ["PROVISIONING_CONFLICT", "jnbk-test-db", "identity_conflict"],
    ["MAPPING_AMBIGUOUS", "jnbk-test-db", "identity_conflict"],
    ["MAPPING_REVOKED", "jnbk-test-db", "identity_conflict"],
    ["MAPPING_MISSING", "jnbk-test-db", "identity_mapping_missing"],
    ["ACCOUNT_STATE_DENIED", "jnbk-test-db", "account_state_denied"],
    ["SUBJECT_MISSING", "jnbk-test-db", "claim_invalid"],
    ["CLAIM_INVALID", undefined, "connection_claim_missing"],
    ["CLAIM_INVALID", "", "connection_claim_missing"],
    ["CLAIM_INVALID", "jnbk-test-db", "claim_invalid"],
    ["LOOKUP_FAILED", "jnbk-test-db", "provisioning_failed"],
    ["PROVISIONING_DENIED", "jnbk-test-db", "provisioning_failed"],
  ] as const)(
    "maps orchestration reason %s to %s",
    (reasonCode, connectionClaim, expected) => {
      expect(classifyOrchestrationReasonCode(reasonCode, connectionClaim)).toBe(expected)
      expect(
        classifyOrchestrationResult(
          { ok: false, reasonCode },
          connectionClaim
        )
      ).toBe(expected)
    }
  )

  it("maps Mongo connectivity failures to mongodb_unavailable", () => {
    expect(
      classifyCallbackCatchError(
        Object.assign(new Error("selection failed"), {
          name: "MongoServerSelectionError",
        })
      )
    ).toBe("mongodb_unavailable")
    expect(
      classifyCallbackCatchError({
        name: "MongoServerSelectionError",
        cause: { code: "ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR" },
      })
    ).toBe("mongodb_unavailable")
  })

  it("maps duplicate key failures to identity_conflict", () => {
    expect(isMongoDuplicateKeyError({ code: 11000 })).toBe(true)
    expect(
      classifyCallbackCatchError(
        Object.assign(new Error("duplicate key"), { code: 11000 })
      )
    ).toBe("identity_conflict")
    expect(isMongoConnectivityError({ code: 11000 } as never)).toBe(false)
  })

  it("maps configuration policy failures to unknown_callback_failure", () => {
    expect(classifyCallbackCatchError(new MongoConfigurationError("policy"))).toBe(
      "unknown_callback_failure"
    )
    expect(isMongoConnectivityError(new MongoConfigurationError("policy"))).toBe(false)
  })

  it("maps unknown errors to unknown_callback_failure", () => {
    expect(classifyCallbackCatchError(new Error("unexpected"))).toBe(
      "unknown_callback_failure"
    )
  })

  it("detects missing connection claims", () => {
    expect(isConnectionClaimMissing(undefined)).toBe(true)
    expect(isConnectionClaimMissing(null)).toBe(true)
    expect(isConnectionClaimMissing("")).toBe(true)
    expect(isConnectionClaimMissing("jnbk-test-db")).toBe(false)
  })
})

describe("callback diagnostic logging", () => {
  it("emits one structured sanitized line in development", () => {
    const lines: string[] = []
    const original = console.error
    console.error = (line: string) => {
      lines.push(line)
    }

    try {
      logCallbackDiagnostic("connection_claim_missing", { appEnv: "development" })
    } finally {
      console.error = original
    }

    expect(lines).toHaveLength(1)
    expect(lines[0]).toBe(
      buildCallbackDiagnosticLogLine({ code: "connection_claim_missing" })
    )
    expect(JSON.parse(lines[0]!)).toEqual({
      event: "jnbk_auth_callback_failed",
      code: "connection_claim_missing",
    })
  })

  it("includes mongo failure subcode only for mongodb_unavailable in development", () => {
    const lines: string[] = []
    const original = console.error
    console.error = (line: string) => {
      lines.push(line)
    }

    const error = {
      name: "MongoServerSelectionError",
      cause: { code: "ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR" },
    }

    try {
      logCallbackDiagnostic("mongodb_unavailable", {
        appEnv: "development",
        error,
      })
    } finally {
      console.error = original
    }

    expect(JSON.parse(lines[0]!)).toEqual({
      event: "jnbk_auth_callback_failed",
      code: "mongodb_unavailable",
      mongo_failure_class: "mongodb_tls_failed",
    })
  })

  it("does not emit diagnostics outside development", () => {
    const lines: string[] = []
    const original = console.error
    console.error = (line: string) => {
      lines.push(line)
    }

    try {
      logCallbackDiagnostic("claim_invalid", { appEnv: "production" })
      logCallbackDiagnostic("claim_invalid", { appEnv: "test" })
    } finally {
      console.error = original
    }

    expect(lines).toHaveLength(0)
  })

  it("keeps diagnostic output free of sensitive fields", () => {
    const line = buildCallbackDiagnosticLogLine({
      code: "mongodb_unavailable",
      mongoFailureClass: "mongodb_tls_failed",
    })
    const forbidden = [
      "auth0|",
      "@",
      "mongodb+srv://",
      "Bearer ",
      "cookie",
      "secret",
      "client_id",
      "jnbk-dev",
      "jnbk-test",
    ]

    for (const token of forbidden) {
      expect(line.toLowerCase()).not.toContain(token.toLowerCase())
    }
  })
})
