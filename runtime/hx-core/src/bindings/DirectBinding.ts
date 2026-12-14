import type { FQComponentName, IBindingExpression } from "@heleonix/hx-language"
import type { InterestNode } from "../state/InterestNode"
import type { NodeWatcher } from "../state/NodeWatcher"
import type { PlatformComponent } from "../components/PlatformComponent"
import type { Binder } from "./Binder"

const NO_PATHS: readonly string[] = Object.freeze([])

const UNWRITTEN: unique symbol = Symbol("unwritten")

// A binding nothing reads but the element it writes - a property of an unnamed
// element, a hole of its static content: resolved from the nodes it holds, each
// read there, and handed to the element as they change. One way, with no node
// of its own in state.
export class DirectBinding implements NodeWatcher {
  // The node of each path, in the order of the paths.
  public params: InterestNode[] = []

  public paths: readonly string[] = NO_PATHS

  public formats = 0

  // What it last wrote, so a value resolved again alike is not written again.
  public written: unknown = UNWRITTEN

  public isLive = true

  public constructor(
    private readonly binder: Binder,
    public readonly element: PlatformComponent,
    public readonly slot: number,
    public readonly binding: IBindingExpression,
    public readonly scope: FQComponentName,
    public readonly scopeRoot: InterestNode | undefined,
  ) {}

  public applyNodeChange(): void {
    this.binder.applyDirectChange(this)
  }

  public readState(path: string): unknown {
    return this.binder.readDirectState(this, path)
  }
}
