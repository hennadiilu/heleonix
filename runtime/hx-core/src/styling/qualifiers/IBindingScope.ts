import type { IBindingExpression } from "@heleonix/hx-language"
import type { MaybePromise } from "../../common/MaybePromise"

export interface IBindingScope {
  resolve(binding: IBindingExpression): MaybePromise<unknown>

  subscribe(binding: IBindingExpression, handler: () => void): MaybePromise<() => void>

  /** Calls `handler` each time an event is raised, named as the styled component's template reads it: `saved`, `add:click`. */
  listen(event: string, handler: () => void): () => void
}
