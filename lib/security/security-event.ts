import "server-only"

const CONTROL_CHAR = /[\u0000-\u001F\u007F]/g

export type SecurityEventStage =
  | "trusted_host"
  | "trusted_proxy"
  | "origin"
  | "fetch_metadata"
  | "csrf"
  | "content_type"
  | "method"
  | "json_parser"
  | "rate_limit"
  | "guard_exception"

export type SecurityEventInput = Readonly<{
  stage: SecurityEventStage
  action: string
  requestId: string
  reason: string
  principalDigest?: string
  correlationId?: string
}>

export type SecurityEventRecord = Readonly<{
  type: "security_event"
  stage: SecurityEventStage
  action: string
  requestId: string
  reason: string
  principalDigest?: string
  correlationId?: string
  at: string
}>

function sanitizeField(value: string, maxLength: number): string {
  return value.replace(CONTROL_CHAR, " ").trim().slice(0, maxLength)
}

let securityEventSink: ((event: SecurityEventRecord) => void) | null = null
const recentEvents = new Map<string, number>()
const LOG_SAMPLE_WINDOW_MS = 1000
const LOG_SAMPLE_MAX = 20

export function setSecurityEventSinkForTests(
  sink: ((event: SecurityEventRecord) => void) | null
): void {
  securityEventSink = sink
}

function shouldSample(event: SecurityEventRecord): boolean {
  const key = `${event.stage}|${event.action}|${event.reason}`
  const now = Date.now()
  const windowStart = recentEvents.get(key) ?? now
  if (now - windowStart > LOG_SAMPLE_WINDOW_MS) {
    recentEvents.set(key, now)
    recentEvents.set(`${key}:count`, 1)
    return true
  }
  const count = (recentEvents.get(`${key}:count`) ?? 0) + 1
  recentEvents.set(`${key}:count`, count)
  return count <= LOG_SAMPLE_MAX
}

export function recordSecurityEvent(input: SecurityEventInput): SecurityEventRecord | null {
  const event = Object.freeze({
    type: "security_event" as const,
    stage: input.stage,
    action: sanitizeField(input.action, 64),
    requestId: sanitizeField(input.requestId, 64),
    reason: sanitizeField(input.reason, 128),
    principalDigest: input.principalDigest
      ? sanitizeField(input.principalDigest, 64)
      : undefined,
    correlationId: input.correlationId
      ? sanitizeField(input.correlationId, 64)
      : undefined,
    at: new Date().toISOString(),
  })

  if (!shouldSample(event)) {
    return null
  }

  if (securityEventSink) {
    securityEventSink(event)
  } else if (process.env.NODE_ENV !== "test") {
    console.info(JSON.stringify(event))
  }

  return event
}
