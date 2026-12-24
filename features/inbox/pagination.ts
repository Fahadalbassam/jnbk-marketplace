export function appendUniqueInboxPage<T>(
  current: readonly T[],
  incoming: readonly T[],
  identity: (item: T) => string
): readonly T[] {
  const seen = new Set(current.map(identity))
  return Object.freeze([
    ...current,
    ...incoming.filter((item) => {
      const key = identity(item)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }),
  ])
}
