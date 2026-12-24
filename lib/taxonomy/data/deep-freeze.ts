import "server-only"

/**
 * Recursively freezes candidate JSON singletons at module load so resolver output
 * cannot corrupt shared module state through nested object mutation.
 */
export function deepFreeze<T>(value: T, seen: WeakSet<object> = new WeakSet()): T {
  if (value === null || typeof value !== "object") {
    return value
  }
  if (Object.isFrozen(value)) {
    return value
  }
  if (seen.has(value)) {
    return value
  }
  seen.add(value)

  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item, seen)
    }
    return Object.freeze(value)
  }

  const record = value as Record<string, unknown>
  for (const key of Object.getOwnPropertyNames(record)) {
    deepFreeze(record[key], seen)
  }
  return Object.freeze(value)
}
