import "server-only"

import { createHmac, randomBytes } from "node:crypto"
import { jwtVerify, SignJWT } from "jose"
import { z } from "zod"
import { parseStrictJsonObjectFromText } from "@/lib/api/v1/strict-json-object"
import type { AppConfig } from "@/lib/config/schema"
import {
  SOCKET_AUDIENCE,
  SOCKET_CLOCK_SKEW_SECONDS,
  SOCKET_TICKET_TTL_SECONDS,
} from "@/lib/contracts/realtime/socket-v1"

export const socketTicketClaimsSchema = z
  .object({
    iss: z.string().min(1).max(128),
    aud: z.literal(SOCKET_AUDIENCE),
    sub: z.uuid(),
    sid: z.uuid(),
    clientType: z.literal("web"),
    securityVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    jti: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
    iat: z.number().int().nonnegative(),
    exp: z.number().int().positive(),
  })
  .strict()
export type SocketTicketClaims = z.infer<typeof socketTicketClaimsSchema>
export type SocketTicketConfig = AppConfig["socket"]

function signingKey(config: SocketTicketConfig): Uint8Array {
  if (
    config.ticketAudience !== SOCKET_AUDIENCE ||
    config.ticketTtlSeconds !== SOCKET_TICKET_TTL_SECONDS ||
    Buffer.byteLength(config.ticketSecret) < 32
  )
    throw new Error("SOCKET_TICKET_INVALID")
  return createHmac("sha256", config.ticketSecret)
    .update("jnbk.socket-ticket.signing.v1")
    .digest()
}

export function newSocketTicketClaims(
  config: SocketTicketConfig,
  identity: Readonly<{
    userId: string
    sessionId: string
    securityVersion: number
  }>,
  now = new Date()
): SocketTicketClaims {
  const iat = Math.floor(now.getTime() / 1000)
  return socketTicketClaimsSchema.parse({
    iss: config.ticketIssuer,
    aud: SOCKET_AUDIENCE,
    sub: identity.userId,
    sid: identity.sessionId,
    clientType: "web",
    securityVersion: identity.securityVersion,
    jti: randomBytes(32).toString("base64url"),
    iat,
    exp: iat + SOCKET_TICKET_TTL_SECONDS,
  })
}

export async function signSocketTicket(
  config: SocketTicketConfig,
  claims: SocketTicketClaims
): Promise<string> {
  const parsed = socketTicketClaimsSchema.parse(claims)
  if (
    parsed.iss !== config.ticketIssuer ||
    parsed.exp - parsed.iat !== SOCKET_TICKET_TTL_SECONDS
  )
    throw new Error("SOCKET_TICKET_INVALID")
  return new SignJWT(parsed)
    .setProtectedHeader({ alg: "HS256", typ: "JWT", kid: "socket-ticket-v1" })
    .sign(signingKey(config))
}

export async function verifySocketTicket(
  config: SocketTicketConfig,
  ticket: unknown,
  now = new Date()
): Promise<SocketTicketClaims> {
  try {
    if (!Number.isFinite(now.getTime())) throw new Error()
    if (
      typeof ticket !== "string" ||
      Buffer.byteLength(ticket) > 2048 ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(ticket)
    )
      throw new Error()
    const parts = ticket.split(".")
    for (const part of parts.slice(0, 2)) {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(
        Buffer.from(part, "base64url")
      )
      if (!parseStrictJsonObjectFromText(decoded).ok) throw new Error()
    }
    const result = await jwtVerify(ticket, signingKey(config), {
      algorithms: ["HS256"],
      issuer: config.ticketIssuer,
      audience: SOCKET_AUDIENCE,
      clockTolerance: SOCKET_CLOCK_SKEW_SECONDS,
      currentDate: now,
      requiredClaims: [
        "iss",
        "aud",
        "sub",
        "sid",
        "clientType",
        "securityVersion",
        "jti",
        "iat",
        "exp",
      ],
    })
    if (
      Object.keys(result.protectedHeader).sort().join() !== "alg,kid,typ" ||
      result.protectedHeader.typ !== "JWT" ||
      result.protectedHeader.kid !== "socket-ticket-v1"
    )
      throw new Error()
    const claims = socketTicketClaimsSchema.parse(result.payload)
    const seconds = now.getTime() / 1000
    if (
      claims.exp - claims.iat !== SOCKET_TICKET_TTL_SECONDS ||
      claims.iat > seconds + SOCKET_CLOCK_SKEW_SECONDS ||
      claims.exp <= seconds
    )
      throw new Error()
    return claims
  } catch {
    throw new Error("SOCKET_TICKET_INVALID")
  }
}
