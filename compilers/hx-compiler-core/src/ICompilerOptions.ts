import type { INodeLocation } from "./INodeLocation"

export interface ICompilerOptions {
  name?: string

  /** Filled with where each compiled node is written in the source, for tools reporting on them. */
  locations?: WeakMap<object, INodeLocation>
}
