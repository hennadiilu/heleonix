import { thenMaybe } from "../common/thenMaybe"
import { Component } from "./Component"
import type { IComponentDefinition, IComponentUsage } from "@heleonix/hx-language"
import type { PlatformComponent } from "./PlatformComponent"
import type { MaybePromise } from "../common/MaybePromise"

/**
 * Projects the content a component's usage passes it. The content belongs to the template it is written in, so it
 * binds and is reached by name there, not in the component projecting it.
 */
export class Children extends Component {
  public static readonly hxName = "Children"

  public override async build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): Promise<void> {
    await super.build(fqName, definition, usage, parent, scopedParent, platformParent)

    await this.attachChildren(scopedParent?.usage.children, parent, scopedParent?.scopedParent, platformParent)
  }

  public override update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): MaybePromise<void> {
    const reconciled = this.reconcileChildren(
      this.scopedParent?.usage.children,
      this.parent,
      this.scopedParent?.scopedParent,
      this.platformParent,
    )

    return thenMaybe(reconciled, () => super.update(newDefinition, newUsage))
  }
}
