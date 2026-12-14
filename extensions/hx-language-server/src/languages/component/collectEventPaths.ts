import type { IComponentInfo } from "@heleonix/hx-analyzer"

/** The events a component raises, each followed by its payload's fields (`saved`, `saved.id`) unless only events are wanted. */
export function collectEventPaths(
  component: string,
  registry: ReadonlyMap<string, IComponentInfo>,
  isEventOnly = false,
): string[] {
  const paths: string[] = []

  for (const event of registry.get(component)?.events ?? []) {
    paths.push(event.name)

    for (const field of isEventOnly ? [] : (event.members ?? [])) {
      paths.push(`${event.name}.${field.name}`)
    }
  }

  return paths
}
