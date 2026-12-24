import "server-only"

import { ObjectId } from "mongodb"

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type InternalUserId = string & { readonly __brand: "InternalUserId" }
export type Auth0Subject = string & { readonly __brand: "Auth0Subject" }

export class InvalidIdentifierError extends Error {
  readonly code = "INVALID_IDENTIFIER"

  constructor(kind: string) {
    super(`Invalid ${kind}`)
    this.name = "InvalidIdentifierError"
  }
}

export function isUuidV4(value: string): boolean {
  return UUID_V4_PATTERN.test(value)
}

export function parseInternalUserId(value: unknown): InternalUserId {
  if (typeof value !== "string" || !isUuidV4(value)) {
    throw new InvalidIdentifierError("internal user id")
  }
  return value as InternalUserId
}

export function parseAuth0Subject(value: unknown): Auth0Subject {
  if (typeof value !== "string" || value.length === 0) {
    throw new InvalidIdentifierError("Auth0 subject")
  }
  return value as Auth0Subject
}

export function parseObjectId(value: unknown): ObjectId {
  if (value instanceof ObjectId) {
    return value
  }
  if (typeof value !== "string" || !ObjectId.isValid(value) || value.length !== 24) {
    throw new InvalidIdentifierError("ObjectId")
  }
  return new ObjectId(value)
}

export function serializeObjectId(value: ObjectId): string {
  return value.toHexString()
}

export function objectIdsEqual(left: unknown, right: unknown): boolean {
  try {
    return parseObjectId(left).equals(parseObjectId(right))
  } catch {
    return false
  }
}
