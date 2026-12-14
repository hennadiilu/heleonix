import { Component } from "./Component"
import type { ComponentData } from "./ComponentData"
import type { IComponentDefinition, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import type { PlatformComponent } from "./PlatformComponent"
import type { MaybePromise } from "../common/MaybePromise"
import { thenMaybe } from "../common/thenMaybe"
import { reconcileBindings } from "./reconcileBindings"
import type { ComponentParts } from "./ComponentParts"
import { isThenable } from "../common/isThenable"
import { StateAccess } from "../state/StateAccess"
import { ComponentManager } from "./ComponentManager"

export class DeclarativeComponent<
  TProps extends ComponentData<TProps> = object,
  TParts extends ComponentParts<TParts> | undefined = undefined,
> extends Component<TProps, object, TParts> {
  public static readonly hxName: string = "DeclarativeComponent"

  public override build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    return thenMaybe(super.build(fqName, definition, usage, parent, scopedParent, platformParent), () =>
      thenMaybe(this.applyBindings(usage.properties), () =>
        this.attachChildren(this.planChildren(definition.children), this, this, platformParent),
      ),
    )
  }

  public override update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): MaybePromise<void> {
    const bound = reconcileBindings(
      this.usage.properties,
      newUsage.properties,
      (property) => this.applyBinding(property),
      (property) => this.removeBinding(property),
      (property) => this.refreshBinding(property),
    )

    return thenMaybe(bound, () =>
      thenMaybe(
        this.reconcileChildren(this.planChildren(newDefinition.children), this, this, this.platformParent),
        () => super.update(newDefinition, newUsage),
      ),
    )
  }

  public override destroy(): void {
    this.removeBindings(this.usage.properties)

    super.destroy()
  }

  private planChildren(usages: readonly IComponentUsage[] | undefined): readonly IComponentUsage[] | undefined {
    const components = this.context.components

    return components instanceof ComponentManager ? components.planChildren(this, usages) : usages
  }

  private applyBindings(properties: IComponentProperty[] | undefined): MaybePromise<void> {
    let chain: MaybePromise<void> = undefined

    for (const property of properties ?? []) {
      chain = isThenable(chain) ? chain.then(() => this.applyBinding(property)) : this.applyBinding(property)
    }

    return chain
  }

  private applyBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return StateAccess.bindAt(this.context, this, property.name, property, this.scopedParent)
  }

  private removeBindings(properties: IComponentProperty[] | undefined): void {
    if (!properties) {
      return
    }

    for (const property of properties) {
      this.removeBinding(property)
    }
  }

  private removeBinding(property: IComponentProperty): void {
    StateAccess.unbindAt(this.context, this, property.name, this.scopedParent)
  }

  private refreshBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return StateAccess.rebindAt(this.context, this, property.name, property, this.scopedParent)
  }
}
