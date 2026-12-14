// How a qualifier, a pseudo-class or a pseudo-element is spelled in a style:
// `OnRaising` -> `on-raising`, `FirstLine` -> `first-line`.
export function formatQualifierName(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()
}
