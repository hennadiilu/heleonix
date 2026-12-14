// A value as the text a platform element renders: nothing for nothing.
export function formatContent(value: unknown): string {
  if (value === null || value === undefined) {
    return ""
  }

  if (typeof value === "string") {
    return value
  }

  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  return String(value)
}
