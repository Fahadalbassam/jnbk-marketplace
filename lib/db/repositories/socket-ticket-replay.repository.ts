import "server-only"

import { createHmac, randomUUID } from "node:crypto"
import type { Db } from "mongodb"
import {
  socketTicketClaimsSchema,
  type SocketTicketClaims,
} from "@/lib/security/socket-ticket"

type Replay = {
  _id: string
  entryType: "replay"
  namespace: "socket_ticket"
  policyCode: "socket-ticket-v1"
  keyDigest: string
  bindingDigest: string
  audience: "jnbk.socket.v1"
  userBindingDigest: string
  sessionBindingDigest: string
  state: "unconsumed" | "consumed"
  createdAt: Date
  expiresAt: Date
  purgeAfter: Date
  consumedAt?: Date
  version: number
}

export class SocketTicketReplayRepository {
  constructor(
    private readonly deps: Readonly<{ db: Db; keyMaterial: string }>
  ) {
    if (Buffer.byteLength(deps.keyMaterial) < 32)
      throw new Error("Replay store unavailable")
  }
  private digest(purpose: string, value: string): string {
    return createHmac("sha256", this.deps.keyMaterial)
      .update(`jnbk.socket-ticket.${purpose}.v1\0`)
      .update(value)
      .digest("hex")
  }
  private bindings(raw: SocketTicketClaims) {
    const claims = socketTicketClaimsSchema.parse(raw)
    return {
      keyDigest: this.digest("nonce", claims.jti),
      bindingDigest: this.digest("binding", JSON.stringify(claims)),
      audience: claims.aud,
      userBindingDigest: this.digest("user", claims.sub),
      sessionBindingDigest: this.digest("session", claims.sid),
    }
  }
  async reserve(claims: SocketTicketClaims): Promise<void> {
    if (claims.exp - claims.iat !== 60)
      throw new Error("Replay store unavailable")
    const result = await this.deps.db
      .collection<Replay>("rate_limit_state")
      .insertOne({
        _id: randomUUID(),
        entryType: "replay",
        namespace: "socket_ticket",
        policyCode: "socket-ticket-v1",
        ...this.bindings(claims),
        state: "unconsumed",
        createdAt: new Date(claims.iat * 1000),
        expiresAt: new Date(claims.exp * 1000),
        purgeAfter: new Date((claims.iat + 120) * 1000),
        version: 1,
      })
    if (!result.acknowledged) throw new Error("Replay store unavailable")
  }
  async consume(
    claims: SocketTicketClaims,
    now = new Date()
  ): Promise<boolean> {
    if (!Number.isFinite(now.getTime()) || claims.exp - claims.iat !== 60)
      return false
    const result = await this.deps.db
      .collection<Replay>("rate_limit_state")
      .findOneAndUpdate(
        {
          entryType: "replay",
          namespace: "socket_ticket",
          policyCode: "socket-ticket-v1",
          ...this.bindings(claims),
          state: "unconsumed",
          expiresAt: { $gt: now },
          createdAt: { $lte: new Date(now.getTime() + 5000) },
        },
        { $set: { state: "consumed", consumedAt: now }, $inc: { version: 1 } },
        { returnDocument: "after" }
      )
    return result !== null
  }
}
