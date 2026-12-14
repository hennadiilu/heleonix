/** A shallow copy of a plain container: an array stays an array, an object keeps its prototype. */
export function copyContainer(container: Record<string, unknown>): Record<string, unknown> {
  if (Array.isArray(container)) {
    return container.slice() as unknown as Record<string, unknown>
  }

  const prototype = Object.getPrototypeOf(container) as object | null
  const keys = Object.keys(container)

  if (prototype === Object.prototype && keys.length <= 128) {
    return { ...container }
  }

  const copy = Object.create(null) as Record<PropertyKey, unknown>

  for (const key of keys) {
    copy[key] = container[key]
  }

  for (const symbol of Object.getOwnPropertySymbols(container)) {
    if (Object.prototype.propertyIsEnumerable.call(container, symbol)) {
      copy[symbol] = (container as Record<PropertyKey, unknown>)[symbol]
    }
  }

  return Object.setPrototypeOf(copy, prototype) as Record<string, unknown>
}
