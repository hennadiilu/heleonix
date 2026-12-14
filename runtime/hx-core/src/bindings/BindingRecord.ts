import type { IBindingExpression } from "@heleonix/hx-language"
import type { InterestNode } from "../state/InterestNode"
import type { NodeWatcher } from "../state/NodeWatcher"
import type { BindingClaim } from "./BindingClaim"
import type { Binder } from "./Binder"

// A binding whose value is resolved rather than passed along: it watches what
// the value is formatted from - its parameters, the source a parse writes back
// to among them - and, when it parses back, its target. Each parameter's path
// is read at the node it holds for it.
export class BindingRecord implements NodeWatcher {
  // The node of each path, in the order of the paths.
  public readonly params: InterestNode[]

  public source: InterestNode | undefined = undefined

  public writing = false

  public formats = 0

  public parses = 0

  public constructor(
    private readonly binder: Binder,
    public readonly claim: BindingClaim,
    public readonly binding: IBindingExpression,
    public readonly target: InterestNode,
    public readonly skipUndefined: boolean,
    public readonly paths: readonly string[],
  ) {
    this.params = new Array<InterestNode>(paths.length)
  }

  public applyNodeChange(node: InterestNode | string): void {
    this.binder.applyRecordChange(this, node)
  }

  public readState(path: string): unknown {
    return this.binder.readRecordState(this, path)
  }
}
