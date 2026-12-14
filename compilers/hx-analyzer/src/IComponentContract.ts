import type { IMemberType } from "./IMemberType"

/** What a component takes and how it behaves, as its declaration, class or manifest says. */
export interface IComponentContract {
  // Its props and events together.
  members: Map<string, IMemberType>

  events: Map<string, IMemberType>

  // Its usages are checked against its members: it declares them, and they resolve.
  declares: boolean

  // It takes properties beyond its members (an element's `class`, `data-*`).
  open: boolean

  // It builds its children each time it handles something.
  handler: boolean

  // It acts once, when it is built.
  statement: boolean

  typeParameters?: string[]
}
