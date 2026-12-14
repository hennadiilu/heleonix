/**
 * The key of an inline override's template among a template's state scopes: the enclosing scope's key - the template's
 * name, at the outermost - then the usage the override is given on and its target.
 */
export function joinStateScopeKey(enclosing: string, host: string, target: string): string {
  return `${enclosing}\u0001${host}:${target}`
}
