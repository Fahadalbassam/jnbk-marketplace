import { createHmac, timingSafeEqual } from "node:crypto"

import type { ParticipantInboxCursor } from "@/lib/db/repositories/conversation-participant.repository"
import type { MessageListCursor } from "@/lib/db/repositories/message.repository"

const CURSOR_SECRET =
  process.env.JNBK_CURSOR_HMAC_KEY_V1 ??
  (process.env.NODE_ENV === "test"
    ? "jnbk-test-cursor-hmac-key-v1"
    : "jnbk-dev-cursor-hmac-key-v1")

function sign(payload: string): string {
  return createHmac("sha256", CURSOR_SECRET)
    .update("jnbk-cursor-v1:", "utf8")
    .update(payload, "utf8")
    .digest("hex")
}

function signaturesMatch(left: string, right: string): boolean {
  if (!/^[0-9a-f]{64}$/u.test(left) || !/^[0-9a-f]{64}$/u.test(right)) {
    return false
  }
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"))
}

function decodeSignedCursor(value: string): string {
  if (value.length < 10 || value.length > 2_048) {
    throw new TypeError("Invalid cursor length")
  }
  const decoded = Buffer.from(value, "base64url").toString("utf8")
  if (decoded.length > 1_024) throw new TypeError("Invalid cursor length")
  const separator = decoded.lastIndexOf(".")
  if (separator <= 0) throw new TypeError("Invalid cursor")
  const payload = decoded.slice(0, separator)
  const mac = decoded.slice(separator + 1)
  if (!signaturesMatch(mac, sign(payload))) {
    throw new TypeError("Invalid cursor signature")
  }
  return payload
}

export function encodeConversationCursor(
  cursor: ParticipantInboxCursor
): string {
  const payload = JSON.stringify({
    t: "inbox",
    a: cursor.lastActivityAt.toISOString(),
    c: cursor.conversationId,
  })
  return Buffer.from(`${payload}.${sign(payload)}`, "utf8").toString(
    "base64url"
  )
}

export function decodeConversationCursor(
  value: string
): ParticipantInboxCursor {
  const payload = decodeSignedCursor(value)
  const parsed = JSON.parse(payload) as {
    t?: string
    a?: string
    c?: string
  }
  if (
    parsed.t !== "inbox" ||
    !parsed.a ||
    !parsed.c ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      parsed.c
    )
  ) {
    throw new TypeError("Invalid cursor payload")
  }
  const lastActivityAt = new Date(parsed.a)
  if (!Number.isFinite(lastActivityAt.getTime())) {
    throw new TypeError("Invalid cursor time")
  }
  return Object.freeze({
    lastActivityAt,
    conversationId: parsed.c,
  })
}

export function encodeMessageCursor(cursor: MessageListCursor): string {
  const payload = JSON.stringify({
    t: "message",
    s: cursor.sequence,
    m: cursor.messageId,
  })
  return Buffer.from(`${payload}.${sign(payload)}`, "utf8").toString(
    "base64url"
  )
}

export function decodeMessageCursor(value: string): MessageListCursor {
  const payload = decodeSignedCursor(value)
  const parsed = JSON.parse(payload) as {
    t?: string
    s?: number
    m?: string
  }
  if (
    parsed.t !== "message" ||
    typeof parsed.s !== "number" ||
    !Number.isSafeInteger(parsed.s) ||
    parsed.s < 1 ||
    typeof parsed.m !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      parsed.m
    )
  ) {
    throw new TypeError("Invalid cursor payload")
  }
  return Object.freeze({ sequence: parsed.s, messageId: parsed.m })
}
