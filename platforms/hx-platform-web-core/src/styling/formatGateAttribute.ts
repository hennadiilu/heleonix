// The attribute a gate is set as; the gate id is already an attribute-safe slug,
// and must match the `data-hx-<id>` its qualifier sets verbatim.
export function formatGateAttribute(gate: string): string {
  return `data-hx-${gate}`
}
