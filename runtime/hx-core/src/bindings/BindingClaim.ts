import type { FQComponentName, IBindingExpression } from "@heleonix/hx-language"
import type { InterestNode } from "../state/InterestNode"
import type { BindingRecord } from "./BindingRecord"

// One scope's binding of a target. While active - the outermost scope's binding
// of a property, each capture of an event field - it retains the target and
// holds what feeds it: a state edge's source, a reactive record, or the token of
// parameters still resolving, which a newer activation or an unbind cancels.
export interface BindingClaim {
  scope: FQComponentName

  // The root the scope's component holds, below which the binding's paths are
  // opened while it holds it; by the scope's name otherwise.
  scopeRoot: InterestNode | null

  binding: IBindingExpression

  target: InterestNode | null

  source: InterestNode | null

  record: BindingRecord | null

  starting: object | null
}
