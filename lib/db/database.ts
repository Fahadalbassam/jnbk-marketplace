import "server-only"

import type { Db, Document } from "mongodb"

import { loadConfig } from "@/lib/config/load-config"

import { getMongoClient } from "@/lib/db/client"
import type { CollectionName } from "@/lib/db/collection-names"
import {
  assertWritableCollection,
  isCollectionName,
} from "@/lib/db/collection-names"
import { MongoConfigurationError } from "@/lib/db/errors"

export function getDatabase(): Db {
  const config = loadConfig()
  const dbName = config.mongodb.dbName

  if (!dbName || typeof dbName !== "string") {
    throw new MongoConfigurationError("MongoDB database name is not configured")
  }

  return getMongoClient().db(dbName)
}

export function getCollection<TSchema extends Document = Document>(
  name: CollectionName
) {
  return getDatabase().collection<TSchema>(name)
}

export function resolveCollectionName(value: string): CollectionName {
  if (!isCollectionName(value)) {
    throw new MongoConfigurationError("Unknown or disallowed collection name")
  }

  return value
}

export function getWritableCollection<TSchema extends Document = Document>(
  name: CollectionName
) {
  assertWritableCollection(name)
  return getCollection<TSchema>(name)
}
