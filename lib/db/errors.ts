import "server-only"

const SECRET_PATTERN =
  /(mongodb(\+srv)?:\/\/[^\s]+|:[^@\s/]+@|password|secret|token|api[_-]?key)/i

export class MongoConfigurationError extends Error {
  readonly code = "MONGODB_CONFIGURATION_FAILED"

  constructor(message: string) {
    super(message)
    this.name = "MongoConfigurationError"
  }
}

export class MongoConnectionError extends Error {
  readonly code = "MONGODB_CONNECTION_FAILED"
  readonly cause?: unknown

  constructor(message: string, options?: { cause?: unknown }) {
    super(message)
    this.name = "MongoConnectionError"
    this.cause = options?.cause
  }
}

export class ReservedCollectionError extends Error {
  readonly code = "MONGODB_RESERVED_COLLECTION"

  constructor(collection: string) {
    super(`Collection "${collection}" is reserved and inactive until a feature gate enables it`)
    this.name = "ReservedCollectionError"
  }
}

export function sanitizeMongoError(error: unknown): MongoConnectionError {
  const message =
    error instanceof Error ? sanitizeMessage(error.message) : "MongoDB connection failed"
  return new MongoConnectionError(message, { cause: error })
}

export function sanitizeMessage(message: string): string {
  if (SECRET_PATTERN.test(message)) {
    return "MongoDB operation failed (<redacted>)"
  }
  return message.replace(/mongodb(\+srv)?:\/\/\S+/gi, "mongodb+srv://<redacted>")
}
