import "server-only"

export type RateLimitDimension =
  | "principal"
  | "network"
  | "principal_action"
  | "network_action"
  | "target_action"
  | "credential_action"
  | "global_emergency"

export type RateLimitPolicyDefinition = Readonly<{
  policyId: string
  version: string
  windowMs: number
  limit: number
  dimension: RateLimitDimension
}>

export const RL_USER_MUTATION_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-USER-MUTATION",
  version: "v1",
  windowMs: 60 * 60 * 1000,
  limit: 20,
  dimension: "principal",
})

export const RL_USER_MUTATION_NETWORK_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-USER-MUTATION-NETWORK",
    version: "v1",
    windowMs: 60 * 60 * 1000,
    limit: 60,
    dimension: "network",
  })

export const RL_USER_MUTATION_PRINCIPAL_ACTION_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-USER-MUTATION-PRINCIPAL-ACTION",
    version: "v1",
    windowMs: 60 * 60 * 1000,
    limit: 20,
    dimension: "principal_action",
  })

export const RL_USER_MUTATION_NETWORK_ACTION_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-USER-MUTATION-NETWORK-ACTION",
    version: "v1",
    windowMs: 60 * 60 * 1000,
    limit: 60,
    dimension: "network_action",
  })

export const RL_USER_MUTATION_TARGET_ACTION_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-USER-MUTATION-TARGET-ACTION",
    version: "v1",
    windowMs: 60 * 60 * 1000,
    limit: 40,
    dimension: "target_action",
  })

/** Distinct high-capacity emergency bucket; not shared by ordinary actions. */
export const RL_GLOBAL_EMERGENCY_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-GLOBAL-EMERGENCY",
  version: "v1",
  windowMs: 60 * 60 * 1000,
  limit: 10_000,
  dimension: "global_emergency",
})

export const RL_PUBLIC_DISCOVERY_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-PUBLIC-DISCOVERY",
  version: "v1",
  windowMs: 60 * 1_000,
  limit: 60,
  dimension: "network_action",
})

export const RL_PUBLIC_DISCOVERY_GLOBAL_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-PUBLIC-DISCOVERY-GLOBAL",
    version: "v1",
    windowMs: 60 * 1_000,
    limit: 6_000,
    dimension: "global_emergency",
  })

export const PUBLIC_DISCOVERY_POLICIES: readonly RateLimitPolicyDefinition[] =
  Object.freeze([RL_PUBLIC_DISCOVERY_V1, RL_PUBLIC_DISCOVERY_GLOBAL_V1])

export const RL_PUBLIC_LISTING_DETAIL_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-PUBLIC-LISTING-DETAIL",
    version: "v1",
    windowMs: 60 * 1_000,
    limit: 60,
    dimension: "network_action",
  })

export const RL_PUBLIC_LISTING_DETAIL_GLOBAL_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-PUBLIC-LISTING-DETAIL-GLOBAL",
    version: "v1",
    windowMs: 60 * 1_000,
    limit: 6_000,
    dimension: "global_emergency",
  })

export const PUBLIC_LISTING_DETAIL_POLICIES: readonly RateLimitPolicyDefinition[] =
  Object.freeze([
    RL_PUBLIC_LISTING_DETAIL_V1,
    RL_PUBLIC_LISTING_DETAIL_GLOBAL_V1,
  ])

export const RL_PUBLIC_SERVICE_LIST_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-PUBLIC-SERVICE-LIST",
  version: "v1",
  windowMs: 60 * 1_000,
  limit: 60,
  dimension: "network_action",
})

export const RL_PUBLIC_SERVICE_LIST_GLOBAL_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-PUBLIC-SERVICE-LIST-GLOBAL",
    version: "v1",
    windowMs: 60 * 1_000,
    limit: 6_000,
    dimension: "global_emergency",
  })

export const PUBLIC_SERVICE_LIST_POLICIES: readonly RateLimitPolicyDefinition[] =
  Object.freeze([RL_PUBLIC_SERVICE_LIST_V1, RL_PUBLIC_SERVICE_LIST_GLOBAL_V1])

export const RL_PUBLIC_SERVICE_DETAIL_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-PUBLIC-SERVICE-DETAIL",
    version: "v1",
    windowMs: 60 * 1_000,
    limit: 120,
    dimension: "network_action",
  })

export const RL_PUBLIC_SERVICE_DETAIL_GLOBAL_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-PUBLIC-SERVICE-DETAIL-GLOBAL",
    version: "v1",
    windowMs: 60 * 1_000,
    limit: 12_000,
    dimension: "global_emergency",
  })

export const PUBLIC_SERVICE_DETAIL_POLICIES: readonly RateLimitPolicyDefinition[] =
  Object.freeze([
    RL_PUBLIC_SERVICE_DETAIL_V1,
    RL_PUBLIC_SERVICE_DETAIL_GLOBAL_V1,
  ])

/**
 * Policies are evaluated sequentially. An earlier dimension may consume quota
 * before a later dimension denies the request; this never permits limit bypass.
 */
export const DEFAULT_BROWSER_MUTATION_POLICIES: readonly RateLimitPolicyDefinition[] =
  Object.freeze([
    RL_USER_MUTATION_V1,
    RL_USER_MUTATION_NETWORK_V1,
    RL_USER_MUTATION_PRINCIPAL_ACTION_V1,
    RL_USER_MUTATION_NETWORK_ACTION_V1,
    RL_USER_MUTATION_TARGET_ACTION_V1,
    RL_GLOBAL_EMERGENCY_V1,
  ])

function mobilePolicy(
  policyId: string,
  limit: number
): RateLimitPolicyDefinition {
  return Object.freeze({
    policyId,
    version: "v1",
    windowMs: 60 * 1_000,
    limit,
    dimension: "principal_action",
  })
}

export const MOBILE_SESSION_BOOTSTRAP_POLICIES = Object.freeze([
  mobilePolicy("RL-MOBILE-SESSION-BOOTSTRAP", 10),
  RL_GLOBAL_EMERGENCY_V1,
])
export const MOBILE_CURRENT_LOGOUT_POLICIES = Object.freeze([
  mobilePolicy("RL-MOBILE-CURRENT-LOGOUT", 20),
  RL_GLOBAL_EMERGENCY_V1,
])
export const MOBILE_LOGOUT_ALL_POLICIES = Object.freeze([
  mobilePolicy("RL-MOBILE-LOGOUT-ALL", 5),
  RL_GLOBAL_EMERGENCY_V1,
])
export const MOBILE_SELF_READ_POLICIES = Object.freeze([
  mobilePolicy("RL-MOBILE-SELF-READ", 120),
  RL_GLOBAL_EMERGENCY_V1,
])

function phonePolicy(
  policyId: string,
  windowMs: number,
  limit: number,
  dimension: RateLimitDimension
): RateLimitPolicyDefinition {
  return Object.freeze({ policyId, version: "v1", windowMs, limit, dimension })
}

export const RL_PHONE_VERIFICATION_START_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-START",
  15 * 60 * 1_000,
  3,
  "principal_action"
)

export const RL_PHONE_VERIFICATION_START_DAILY_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-START-DAILY",
  24 * 60 * 60 * 1_000,
  8,
  "principal_action"
)

export const RL_PHONE_VERIFICATION_START_NETWORK_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-START-NETWORK",
  60 * 60 * 1_000,
  20,
  "network_action"
)

export const RL_PHONE_VERIFICATION_START_TARGET_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-START-TARGET",
  60 * 60 * 1_000,
  3,
  "target_action"
)

export const RL_PHONE_VERIFICATION_START_TARGET_DAILY_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-START-TARGET-DAILY",
  24 * 60 * 60 * 1_000,
  8,
  "target_action"
)

export const RL_PHONE_VERIFICATION_START_CREDENTIAL_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-START-CREDENTIAL",
  10 * 60 * 1_000,
  3,
  "credential_action"
)

export const RL_PHONE_VERIFICATION_VERIFY_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-VERIFY",
  10 * 60 * 1_000,
  10,
  "principal_action"
)

export const RL_PHONE_VERIFICATION_VERIFY_NETWORK_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-VERIFY-NETWORK",
  10 * 60 * 1_000,
  60,
  "network_action"
)

export const RL_PHONE_VERIFICATION_VERIFY_TARGET_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-VERIFY-TARGET",
  10 * 60 * 1_000,
  5,
  "target_action"
)

export const RL_PHONE_VERIFICATION_VERIFY_CREDENTIAL_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-VERIFY-CREDENTIAL",
  10 * 60 * 1_000,
  10,
  "credential_action"
)

export const RL_PHONE_VERIFICATION_GLOBAL_V1 = phonePolicy(
  "RL-PHONE-VERIFICATION-GLOBAL",
  60 * 1_000,
  1_000,
  "global_emergency"
)

export const PHONE_VERIFICATION_START_POLICIES = Object.freeze([
  RL_PHONE_VERIFICATION_START_V1,
  RL_PHONE_VERIFICATION_START_DAILY_V1,
  RL_PHONE_VERIFICATION_START_NETWORK_V1,
  RL_PHONE_VERIFICATION_START_TARGET_V1,
  RL_PHONE_VERIFICATION_START_TARGET_DAILY_V1,
  RL_PHONE_VERIFICATION_START_CREDENTIAL_V1,
  RL_PHONE_VERIFICATION_GLOBAL_V1,
])

export const PHONE_VERIFICATION_VERIFY_LOOKUP_POLICIES = Object.freeze([
  RL_PHONE_VERIFICATION_VERIFY_V1,
  RL_PHONE_VERIFICATION_VERIFY_NETWORK_V1,
  RL_PHONE_VERIFICATION_VERIFY_CREDENTIAL_V1,
  RL_PHONE_VERIFICATION_GLOBAL_V1,
])

export const PHONE_VERIFICATION_VERIFY_TARGET_POLICIES = Object.freeze([
  RL_PHONE_VERIFICATION_VERIFY_TARGET_V1,
])

export const PHONE_VERIFICATION_VERIFY_POLICIES = Object.freeze([
  ...PHONE_VERIFICATION_VERIFY_LOOKUP_POLICIES,
  ...PHONE_VERIFICATION_VERIFY_TARGET_POLICIES,
])

export const RL_STEP_UP_START_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-STEP-UP-START",
  version: "v1",
  windowMs: 10 * 60 * 1_000,
  limit: 5,
  dimension: "credential_action",
})

export const RL_STEP_UP_START_NETWORK_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-STEP-UP-START-NETWORK",
    version: "v1",
    windowMs: 10 * 60 * 1_000,
    limit: 20,
    dimension: "network_action",
  })

export const STEP_UP_START_POLICIES: readonly RateLimitPolicyDefinition[] =
  Object.freeze([RL_STEP_UP_START_V1, RL_STEP_UP_START_NETWORK_V1])

export const RL_SETTLEMENT_BENEFICIARY_WRITE_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-SETTLEMENT-BENEFICIARY-WRITE",
    version: "v1",
    windowMs: 60 * 60 * 1_000,
    limit: 5,
    dimension: "principal_action",
  })

export const RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-SETTLEMENT-BENEFICIARY-WRITE-NETWORK",
    version: "v1",
    windowMs: 60 * 60 * 1_000,
    limit: 20,
    dimension: "network_action",
  })

export const SETTLEMENT_BENEFICIARY_WRITE_POLICIES = Object.freeze([
  RL_SETTLEMENT_BENEFICIARY_WRITE_V1,
  RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1,
] as const)

export const RL_UPLOAD_INTENT_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-UPLOAD-INTENT",
  version: "v1",
  windowMs: 60 * 60 * 1000,
  limit: 10,
  dimension: "principal_action",
})

export const RL_UPLOAD_INTENT_NETWORK_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-UPLOAD-INTENT-NETWORK",
    version: "v1",
    windowMs: 60 * 60 * 1000,
    limit: 30,
    dimension: "network_action",
  })

export const UPLOAD_INTENT_POLICIES = Object.freeze([
  RL_UPLOAD_INTENT_V1,
  RL_UPLOAD_INTENT_NETWORK_V1,
  RL_GLOBAL_EMERGENCY_V1,
])

export const RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-SERVICE-SUBMIT-PROVIDER-HOURLY",
    version: "v1",
    windowMs: 60 * 60 * 1_000,
    limit: 5,
    dimension: "target_action",
  })

export const RL_SERVICE_SUBMIT_PROVIDER_DAILY_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-SERVICE-SUBMIT-PROVIDER-DAILY",
    version: "v1",
    windowMs: 24 * 60 * 60 * 1_000,
    limit: 20,
    dimension: "target_action",
  })

export const SERVICE_PUBLICATION_SUBMIT_POLICIES = Object.freeze([
  RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1,
  RL_SERVICE_SUBMIT_PROVIDER_DAILY_V1,
] as const)

export const RL_CHAT_START_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-CHAT-START",
  version: "v1",
  windowMs: 10 * 60 * 1_000,
  limit: 10,
  dimension: "target_action",
})

export const RL_CHAT_START_DAILY_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-CHAT-START-DAILY",
  version: "v1",
  windowMs: 24 * 60 * 60 * 1_000,
  limit: 50,
  dimension: "principal_action",
})

export const RL_CHAT_START_NETWORK_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-CHAT-START-NETWORK",
  version: "v1",
  windowMs: 10 * 60 * 1_000,
  limit: 30,
  dimension: "network_action",
})

export const CHAT_START_POLICIES = Object.freeze([
  RL_CHAT_START_V1,
  RL_CHAT_START_DAILY_V1,
  RL_CHAT_START_NETWORK_V1,
  RL_GLOBAL_EMERGENCY_V1,
])

export const RL_CHAT_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-CHAT",
  version: "v1",
  windowMs: 60 * 1_000,
  limit: 20,
  dimension: "target_action",
})

export const RL_CHAT_HOURLY_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-CHAT-HOURLY",
  version: "v1",
  windowMs: 60 * 60 * 1_000,
  limit: 120,
  dimension: "target_action",
})

export const RL_CHAT_NETWORK_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-CHAT-NETWORK",
  version: "v1",
  windowMs: 60 * 1_000,
  limit: 60,
  dimension: "network_action",
})

export const CHAT_MUTATION_POLICIES = Object.freeze([
  RL_CHAT_V1,
  RL_CHAT_HOURLY_V1,
  RL_CHAT_NETWORK_V1,
  RL_GLOBAL_EMERGENCY_V1,
])

export const RL_CHAT_READ_RECEIPT_V1: RateLimitPolicyDefinition = Object.freeze({
  policyId: "RL-CHAT-READ-RECEIPT",
  version: "v1",
  windowMs: 60 * 1_000,
  limit: 60,
  dimension: "target_action",
})

export const RL_CHAT_READ_RECEIPT_NETWORK_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-CHAT-READ-RECEIPT-NETWORK",
    version: "v1",
    windowMs: 60 * 1_000,
    limit: 120,
    dimension: "network_action",
  })

export const CHAT_READ_RECEIPT_POLICIES = Object.freeze([
  RL_CHAT_READ_RECEIPT_V1,
  RL_CHAT_READ_RECEIPT_NETWORK_V1,
  RL_GLOBAL_EMERGENCY_V1,
])

export function policyIdentity(policy: RateLimitPolicyDefinition): string {
  return `${policy.policyId}:${policy.version}`
}

export function windowStartFor(now: Date, windowMs: number): Date {
  const ms = now.getTime()
  const startMs = Math.floor(ms / windowMs) * windowMs
  return new Date(startMs)
}

export function windowEndFor(windowStart: Date, windowMs: number): Date {
  return new Date(windowStart.getTime() + windowMs)
}

export function coarseRetryAfterSeconds(now: Date, windowEnd: Date): number {
  const remainingMs = Math.max(0, windowEnd.getTime() - now.getTime())
  const seconds = Math.ceil(remainingMs / 1000)
  return Math.min(Math.max(seconds, 1), 3600)
}
