// @vitest-environment node
import { createHmac, randomBytes, randomUUID } from "node:crypto"
import { SignJWT } from "jose"
import { describe, it, expect, vi } from "vitest"
import type { Db } from "mongodb"
import {
  newSocketTicketClaims,
  signSocketTicket,
  verifySocketTicket,
  socketTicketClaimsSchema,
  type SocketTicketConfig,
} from "@/lib/security/socket-ticket"
import { SocketTicketReplayRepository } from "@/lib/db/repositories/socket-ticket-replay.repository"
import {
  SOCKET_TICKET_POLICIES,
  SOCKET_ROOM_POLICIES,
} from "@/lib/security/socket-rate-limit"

const config: SocketTicketConfig = {
  path: "/socket.io",
  allowedOrigins: ["https://jnbk.sa"],
  ticketIssuer: "jnbk-test",
  ticketAudience: "jnbk.socket.v1",
  ticketSecret: randomBytes(48).toString("base64url"),
  ticketTtlSeconds: 60,
  recoveryMaxMs: 120000,
}
const identity = {
  userId: randomUUID(),
  sessionId: randomUUID(),
  securityVersion: 3,
}
const now = new Date("2026-09-11T12:00:00Z")
const claims = () => newSocketTicketClaims(config, identity, now)
const arbitrary = (
  payload: Record<string, unknown>,
  key = config.ticketSecret,
  header = { alg: "HS256", typ: "JWT", kid: "socket-ticket-v1" }
) =>
  new SignJWT(payload)
    .setProtectedHeader(header)
    .sign(
      createHmac("sha256", key).update("jnbk.socket-ticket.signing.v1").digest()
    )

describe("dedicated single-use socket ticket", () => {
  it("signs only nine web/session claims for exactly 60 seconds with random nonce", async () => {
    const original = claims()
    expect(Object.keys(original).sort()).toEqual([
      "aud",
      "clientType",
      "exp",
      "iat",
      "iss",
      "jti",
      "securityVersion",
      "sid",
      "sub",
    ])
    expect(original.exp - original.iat).toBe(60)
    expect(claims().jti).not.toBe(original.jti)
    const ticket = await signSocketTicket(config, original)
    expect(await verifySocketTicket(config, ticket, now)).toEqual(original)
  })
  it("rotates by replacing the dedicated key: old tickets fail and freshly minted tickets verify", async () => {
    const oldTicket = await signSocketTicket(config, claims())
    const rotated = {
      ...config,
      ticketSecret: randomBytes(48).toString("base64url"),
    }
    await expect(verifySocketTicket(rotated, oldTicket, now)).rejects.toThrow(
      "SOCKET_TICKET_INVALID"
    )
    const freshClaims = newSocketTicketClaims(rotated, identity, now)
    const freshTicket = await signSocketTicket(rotated, freshClaims)
    expect(await verifySocketTicket(rotated, freshTicket, now)).toEqual(
      freshClaims
    )
    await expect(verifySocketTicket(config, freshTicket, now)).rejects.toThrow(
      "SOCKET_TICKET_INVALID"
    )
  })
  it.each([
    ["issuer", { iss: "other" }],
    ["audience", { aud: "jnbk-socket" }],
    ["audience array", { aud: ["jnbk.socket.v1"] }],
    ["mobile", { clientType: "mobile" }],
    ["extra authority", { role: "admin" }],
    ["security version", { securityVersion: 0 }],
    ["long lifetime", { exp: Math.floor(now.getTime() / 1000) + 61 }],
    [
      "future issue",
      {
        iat: Math.floor(now.getTime() / 1000) + 6,
        exp: Math.floor(now.getTime() / 1000) + 66,
      },
    ],
  ])(
    "rejects %s even with a valid dedicated signature",
    async (_name, change) => {
      await expect(
        verifySocketTicket(
          config,
          await arbitrary({ ...claims(), ...change }),
          now
        )
      ).rejects.toThrow("SOCKET_TICKET_INVALID")
    }
  )
  it("allows five seconds of issue skew but never an expired replay window", async () => {
    const future = newSocketTicketClaims(
      config,
      identity,
      new Date(now.getTime() + 5000)
    )
    await expect(
      verifySocketTicket(config, await signSocketTicket(config, future), now)
    ).resolves.toEqual(future)
    const token = await signSocketTicket(config, claims())
    await expect(
      verifySocketTicket(config, token, new Date(now.getTime() + 60_000))
    ).rejects.toThrow("SOCKET_TICKET_INVALID")
    await expect(
      verifySocketTicket(config, token, new Date(NaN))
    ).rejects.toThrow("SOCKET_TICKET_INVALID")
  })
  it("rejects wrong purpose/key/header and malformed input without leaking it", async () => {
    const variants = [
      await arbitrary(claims(), randomBytes(48).toString("base64url")),
      await arbitrary(claims(), config.ticketSecret, {
        alg: "HS256",
        kid: "web-session",
        typ: "JWT",
      }),
      "x".repeat(2049),
      null,
      {},
      "a.b.c",
    ]
    for (const ticket of variants)
      await expect(verifySocketTicket(config, ticket, now)).rejects.toThrow(
        "SOCKET_TICKET_INVALID"
      )
    expect(
      socketTicketClaimsSchema.safeParse({
        ...claims(),
        session: identity.sessionId,
      }).success
    ).toBe(false)
  })
  it("rejects duplicate and prototype keys before crypto verification", async () => {
    const head = Buffer.from('{"alg":"HS256","alg":"HS256"}').toString(
      "base64url"
    )
    const body = Buffer.from(JSON.stringify(claims())).toString("base64url")
    await expect(
      verifySocketTicket(config, `${head}.${body}.abc`, now)
    ).rejects.toThrow("SOCKET_TICKET_INVALID")
  })
  it("stores only keyed bindings with two-minute TTL; consume is atomic and expiry-filtered", async () => {
    const insertOne = vi.fn().mockResolvedValue({ acknowledged: true })
    const findOneAndUpdate = vi
      .fn()
      .mockResolvedValueOnce({ state: "consumed" })
      .mockResolvedValue(null)
    const collection = vi.fn().mockReturnValue({ insertOne, findOneAndUpdate })
    const repo = new SocketTicketReplayRepository({
      db: { collection } as unknown as Db,
      keyMaterial: config.ticketSecret,
    })
    const value = claims()
    await repo.reserve(value)
    const row = insertOne.mock.calls[0][0]
    expect(row.purgeAfter.getTime() - row.createdAt.getTime()).toBe(120_000)
    expect(row.audience).toBe("jnbk.socket.v1")
    for (const raw of [value.jti, value.sid, value.sub])
      expect(JSON.stringify(row)).not.toContain(raw)
    expect(await repo.consume(value, now)).toBe(true)
    expect(await repo.consume(value, now)).toBe(false)
    expect(findOneAndUpdate.mock.calls[0][0]).toMatchObject({
      entryType: "replay",
      state: "unconsumed",
      expiresAt: { $gt: now },
    })
    expect(await repo.consume(value, new Date(NaN))).toBe(false)
  })
  it("locks both principal and session ticket budgets and shared room probe bounds", () => {
    for (const dimension of ["principal", "credential_action"]) {
      expect(
        SOCKET_TICKET_POLICIES.filter((p) => p.dimension === dimension).map(
          (p) => [p.limit, p.windowMs]
        )
      ).toEqual([
        [10, 60000],
        [60, 3600000],
      ])
      expect(
        SOCKET_ROOM_POLICIES.find((p) => p.dimension === dimension)?.limit
      ).toBe(30)
    }
  })
})
