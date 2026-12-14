import type { IStaticHole } from "./IStaticHole"
import type { IStaticNode } from "./IStaticNode"

// The content a platform element renders itself in place of its children when
// every one of them is static: elements of its platform, with no style of their
// own and nothing overriding them, holding literal properties and texts or bound
// ones - holes, each written through as its binding changes. A named one keeps
// what makes it a named control - its properties at its own paths, its events
// raised there - so a template uses it only where nothing else reaches it as one.
export interface IStaticTemplate {
  readonly nodes: readonly IStaticNode[]

  // The names of its named nodes.
  readonly names: readonly string[]

  // The element's own text, when its only child is one.
  readonly text: string | undefined

  readonly textHole: number | undefined

  readonly holes: readonly IStaticHole[]
}
