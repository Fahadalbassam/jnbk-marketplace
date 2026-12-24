const SECRET_PATTERN =
  /(SECRET|PASSWORD|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY|DSN|URI|MONGODB)/i

export class ConfigValidationError extends Error {
  readonly code = "CONFIG_VALIDATION_FAILED"

  constructor(message: string) {
    super(message)
    this.name = "ConfigValidationError"
  }
}

export function redactEnvKey(key: string): string {
  if (SECRET_PATTERN.test(key)) {
    return `${key}=<redacted>`
  }

  return key
}

export function formatValidationError(keys: string[]): string {
  const redacted = keys.map(redactEnvKey)
  return `Configuration validation failed for: ${redacted.join(", ")}`
}
