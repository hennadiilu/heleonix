// The name a qualifier spelled in a style is known by: `on-raising` -> `OnRaising`.
export function parseQualifierName(spelled: string): string {
  return spelled
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")
}
