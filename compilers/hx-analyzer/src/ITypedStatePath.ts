import type { ITypeFact } from "@heleonix/hx-language"

/** A state path's type as a scope reads it, with its docs and where its state's type comes from. */
export interface ITypedStatePath {
  readonly type: ITypeFact

  readonly docs?: string

  readonly origins: readonly string[]
}
