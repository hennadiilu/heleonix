import { Component } from "./Component"
import type { ComponentData } from "./ComponentData"
import type { FQPropertyName, IComponentDefinition, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import { joinFQPropertyName } from "@heleonix/hx-language"
import type { PlatformComponent } from "./PlatformComponent"
import type { NoParts } from "./NoParts"
import type { MaybePromise } from "../common/MaybePromise"
import { thenMaybe } from "../common/thenMaybe"
import { reconcileBindings } from "./reconcileBindings"
import { isThenable } from "../common/isThenable"
import { StateAccess } from "../state/StateAccess"

/**
 * A component that acts once, when it is built, and renders nothing - `<Raise>`, `<Update>` and every statement a
 * template, an `<If>` or a handler holds. Its properties are bound before it acts and stay bound until it is
 * destroyed; a dimension switch rebinds them without acting again. Declare a property that names a path or an event as
 * static text with `StateTarget`, `StatePath`, `EventPath` or `EventName`, and editors complete and check it.
 * @example
 * export class Log extends Statement<{ readonly message: string }> {
 *   public static readonly hxName = "Log"
 *
 *   protected act(): void {
 *     console.log(this.readProperty("message"))
 *   }
 * }
 */
export abstract class Statement<
  TProps extends ComponentData<TProps> = object,
  TEvents extends ComponentData<TEvents> = object,
> extends Component<TProps, TEvents, NoParts> {
  public override build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    return thenMaybe(super.build(fqName, definition, usage, parent, scopedParent, platformParent), () =>
      thenMaybe(this.applyBindings(usage.properties), () => (this.isDestroyed ? undefined : this.act())),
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

    return thenMaybe(bound, () => super.update(newDefinition, newUsage))
  }

  public override destroy(): void {
    for (const property of this.usage.properties ?? []) {
      this.removeBinding(property)
    }

    super.destroy()
  }

  /** The current value of one of its properties. */
  protected readProperty(name: string): unknown {
    return StateAccess.read(this.context.state, this, name)
  }

  /** The state a path names as a binding in the statement's template reads it: `count`, `card:title`. */
  protected resolvePath(path: string): FQPropertyName {
    return joinFQPropertyName(this.scopedParent?.fqName ?? "", path)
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

  private removeBinding(property: IComponentProperty): void {
    StateAccess.unbindAt(this.context, this, property.name, this.scopedParent)
  }

  private refreshBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return StateAccess.rebindAt(this.context, this, property.name, property, this.scopedParent)
  }

  /** Acts, once its properties are bound. */
  protected abstract act(): MaybePromise<void>
}
