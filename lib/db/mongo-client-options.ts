import "server-only"

import type { MongoClientOptions } from "mongodb"

import type { MongoIpFamily } from "@/lib/db/mongo-ip-family"

export const MONGO_CALLBACK_SERVER_SELECTION_TIMEOUT_MS = 10_000 as const
export const MONGO_CALLBACK_CONNECT_TIMEOUT_MS = 10_000 as const
export const MONGO_CALLBACK_SOCKET_TIMEOUT_MS = 20_000 as const

export function buildMongoClientOptions(input: {
  appEnv: string
  ipFamily?: MongoIpFamily
}): MongoClientOptions {
  const options: MongoClientOptions = {
    appName: `jnbk-v2-${input.appEnv}`,
    serverSelectionTimeoutMS: MONGO_CALLBACK_SERVER_SELECTION_TIMEOUT_MS,
    connectTimeoutMS: MONGO_CALLBACK_CONNECT_TIMEOUT_MS,
    socketTimeoutMS: MONGO_CALLBACK_SOCKET_TIMEOUT_MS,
  }

  if (input.ipFamily !== undefined) {
    options.family = input.ipFamily
  }

  return options
}
