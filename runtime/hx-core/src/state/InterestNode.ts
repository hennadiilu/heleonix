import type { FQPropertyName } from "@heleonix/hx-language"
import type { BindingClaim } from "../bindings/BindingClaim"
import type { StateChangedHandler } from "./StateChangedHandler"
import type { StateEmittedHandler } from "./StateEmittedHandler"
import type { NodeWatcher } from "./NodeWatcher"
import type { InterestMembers } from "./InterestMembers"

// A path something is interested in, in a tree mirroring the paths of the
// state: a root per component, a child per field. Whoever holds a node holds
// interest in it - a binding, a listener, a retain - so it is never pruned
// from under them.
export interface InterestNode {
  parent: InterestNode | null

  // The component, for a root; the field of the parent's value, for any other.
  key: string

  // Formatted once it is first needed.
  fq: FQPropertyName | null

  // One child stands alone, a few are looked through in order, many found by their keys.
  children: InterestNode | readonly InterestNode[] | Map<string, InterestNode> | null

  bindings: InterestMembers<InterestNode> | null

  handlers: InterestMembers<StateChangedHandler | NodeWatcher> | null

  listeners: InterestMembers<StateEmittedHandler> | null

  retainers: number

  // Every scope binding it as a target. Most targets are bound by one scope,
  // whose claim stands alone.
  claims: BindingClaim | BindingClaim[] | null

  // How many nodes at or below it are stale: fed by one source alone, with
  // nothing reading, watching or holding them, they take what that source
  // passes on only once something reads, writes or watches them. A stale node
  // has no children, so one with children counts those below it.
  stale: number

  // The write that last wrote it, so nothing that write reaches writes it again.
  writtenIn: number
}
