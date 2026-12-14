import { COMPONENT_NAME_SEGMENT_SEPARATOR, CONTROL_WILDCARD, DEEP_CONTROL_WILDCARD } from "@heleonix/hx-language"
import type { Component } from "./Component"
import type { ControlFollowers } from "./ControlFollowers"
import type { IHandledSource } from "./IHandledSource"
import type { IState } from "../state/IState"
import type { NodeWatcher } from "../state/NodeWatcher"
import type { StateHandle } from "../state/StateHandle"
import { StateAccess } from "../state/StateAccess"

// Where a follower watches: the path of one control it reached.
export class Reach implements NodeWatcher {
  public constructor(
    private readonly follower: PatternFollower,
    public readonly control: Component,
    public readonly handle: StateHandle,
  ) {}

  public applyNodeChange(_node: unknown, newValue: unknown): void {
    this.follower.receive(this, newValue)
  }
}

// Watches the changes a handled path of tags and wildcards names, in its
// handler's template: at each control the path reaches, as the control comes
// and goes.
export class PatternFollower {
  // The most levels below its scope it reaches, and the segment a control must
  // match to end its path - none when that is a wildcard.
  public readonly depth: number

  public readonly end: string | undefined

  private reaches: Map<Component, Reach> | undefined

  public constructor(
    public readonly owner: Component,
    public readonly scope: Component,
    public readonly controls: readonly string[],
    private readonly member: string,
    private readonly state: IState,
    private readonly followers: ControlFollowers,
    public readonly receive: (reach: Reach, value: unknown) => void,
  ) {
    const last = controls[controls.length - 1]

    this.depth = controls.includes(DEEP_CONTROL_WILDCARD) ? Infinity : controls.length
    this.end = last === CONTROL_WILDCARD || last === DEEP_CONTROL_WILDCARD ? undefined : last
  }

  public start(): void {
    this.followers.follow(this, this.scope)
  }

  public stop(): void {
    this.followers.unfollow(this, this.scope)

    if (this.reaches) {
      for (const reach of this.reaches.values()) {
        StateAccess.unwatch(this.state, reach.handle, reach)
      }

      this.reaches = undefined
    }
  }

  public reach(control: Component, fqName: string): void {
    const reaches = (this.reaches ??= new Map())

    if (!reaches.has(control)) {
      const reach = new Reach(this, control, StateAccess.open(this.state, fqName, this.member))

      reaches.set(control, reach)

      StateAccess.watch(this.state, reach.handle, reach)
    }
  }

  public leave(control: Component): void {
    const reach = this.reaches?.get(control)

    if (reach) {
      this.reaches!.delete(control)

      StateAccess.unwatch(this.state, reach.handle, reach)
    }
  }

  // Where a change comes from, read as it is heard, while its control is there.
  public describe(reach: Reach): IHandledSource {
    const control = reach.control
    let path = ""

    for (let current: Component | undefined = control; current && current !== this.scope; ) {
      const usage = current.usage

      path = path ? `${usage.name ?? usage.tag}${COMPONENT_NAME_SEGMENT_SEPARATOR}${path}` : (usage.name ?? usage.tag)
      current = current.scopedParent
    }

    return { path, name: control.usage.name, tag: control.usage.tag }
  }
}
