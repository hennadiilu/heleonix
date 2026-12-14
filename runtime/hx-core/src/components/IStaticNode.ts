import type { IStaticProperty } from "./IStaticProperty"

export interface IStaticNode {
  readonly tag: string

  // A named node raises its events at its name's paths, as a named control does.
  readonly name: string | undefined

  readonly properties: readonly IStaticProperty[]

  readonly text: string | undefined

  readonly textHole: number | undefined

  readonly children: readonly IStaticNode[]
}
