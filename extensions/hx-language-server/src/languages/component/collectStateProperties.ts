import type { IComponentInfo } from "@heleonix/hx-analyzer"
import type { IAnalyzerSnapshot } from "../../analysis/IAnalyzerSnapshot"

/** The properties a component has: its template's state, typed by the analyzer, and its contract's props. */
export function collectStateProperties(
  component: string,
  scopes: IAnalyzerSnapshot["scopes"],
  registry: ReadonlyMap<string, IComponentInfo>,
): string[] {
  const info = registry.get(component)
  const events = new Set(info?.events.map((event) => event.name))
  const names = new Set((scopes.get(component) ?? []).map((slot) => slot.name))

  for (const member of info?.members ?? []) {
    if (!events.has(member.name)) {
      names.add(member.name)
    }
  }

  return [...names].sort()
}
