const hasOwn = Object.prototype.hasOwnProperty

export function isPlainRecord(
  value: unknown
): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * Copies and deeply freezes JSON-shaped domain input. Mutable caller references
 * are never retained, and prototype-bearing values fail closed.
 */
export function cloneAndDeepFreeze<T>(value: T): T {
  const visiting = new WeakSet<object>()

  function isEnumerableDataDescriptor(
    descriptor: PropertyDescriptor | undefined
  ): descriptor is PropertyDescriptor & Readonly<{ value: unknown }> {
    return (
      descriptor !== undefined &&
      descriptor.enumerable === true &&
      hasOwn.call(descriptor, "value")
    )
  }

  function dataDescriptor(
    owner: object,
    key: PropertyKey
  ): PropertyDescriptor & Readonly<{ value: unknown }> {
    const descriptor = Object.getOwnPropertyDescriptor(owner, key)
    if (!isEnumerableDataDescriptor(descriptor)) {
      throw new TypeError(
        "Domain values cannot contain accessors or hidden properties"
      )
    }
    return descriptor
  }

  function clone(current: unknown): unknown {
    if (
      current === null ||
      typeof current === "string" ||
      typeof current === "number" ||
      typeof current === "boolean" ||
      typeof current === "bigint"
    ) {
      return current
    }
    if (typeof current !== "object") {
      throw new TypeError("Domain values must be data-only")
    }
    if (visiting.has(current)) {
      throw new TypeError("Cyclic domain values are not supported")
    }
    visiting.add(current)

    try {
      if (Array.isArray(current)) {
        if (Object.getPrototypeOf(current) !== Array.prototype) {
          throw new TypeError("Domain arrays must use the standard prototype")
        }
        const keys = Reflect.ownKeys(current)
        if (keys.length !== current.length + 1) {
          throw new TypeError("Domain arrays cannot have holes or extra keys")
        }
        const copy: unknown[] = []
        for (let index = 0; index < current.length; index += 1) {
          copy.push(clone(dataDescriptor(current, String(index)).value))
        }
        for (const key of keys) {
          if (key === "length") continue
          if (
            typeof key !== "string" ||
            !/^(?:0|[1-9][0-9]*)$/u.test(key) ||
            BigInt(key) >= BigInt(current.length)
          ) {
            throw new TypeError("Domain arrays cannot have extra keys")
          }
        }
        return Object.freeze(copy)
      }
      if (!isPlainRecord(current)) {
        throw new TypeError("Domain values must use plain objects")
      }
      const copy: Record<string, unknown> = {}
      for (const key of Reflect.ownKeys(current)) {
        if (typeof key !== "string") {
          throw new TypeError("Domain values cannot contain symbol keys")
        }
        if (/^(?:__proto__|prototype|constructor)$/u.test(key)) {
          throw new TypeError("Domain values cannot contain prototype keys")
        }
        Object.defineProperty(copy, key, {
          configurable: true,
          enumerable: true,
          value: clone(dataDescriptor(current, key).value),
          writable: true,
        })
      }
      return Object.freeze(copy)
    } finally {
      visiting.delete(current)
    }
  }

  return clone(value) as T
}
