/** Whether a value is plain data holding other values: an array, or an object of no class of its own. */
export function isPlainContainer(value: unknown): value is Record<string, unknown> {
  if (Array.isArray(value)) {
    return true
  }

  if (value === null || typeof value !== "object") {
    return false
  }

  const prototype: unknown = Object.getPrototypeOf(value)

  return prototype === Object.prototype || prototype === null
}
