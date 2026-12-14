import { Component } from "./Component"
import { TextProperties } from "@heleonix/hx-language"
import type { FQPropertyName, IComponentDefinition, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import { StateChangedHandler } from "../state/StateChangedHandler"
import type { MaybePromise } from "../common/MaybePromise"
import { thenMaybe } from "../common/thenMaybe"
import type { PlatformComponent } from "./PlatformComponent"
import { isDirectProperty } from "./isDirectProperty"
import { formatContent } from "./formatContent"

const VALUE_PROPERTY = "value"

function findValueProperty(usage: IComponentUsage): IComponentProperty | undefined {
  for (const property of TextProperties.read(usage)) {
    if (property.name === VALUE_PROPERTY) {
      return property
    }
  }

  return undefined
}

export class Content extends Component {
  public static readonly hxName = "Content"

  private currentBinding: IComponentProperty | undefined

  private watchedValue: FQPropertyName | undefined

  public override build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    return thenMaybe(super.build(fqName, definition, usage, parent, scopedParent, platformParent), () => {
      const property = findValueProperty(usage)

      // Static text renders once, kept nowhere else.
      if (property && isDirectProperty(usage, property)) {
        this.platformParent?.setContent(formatContent(JSON.parse(property.value)))

        return
      }

      this.watchValue(property)

      if (property) {
        this.currentBinding = property

        return this.applyBinding(property)
      }
    })
  }

  public override update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): MaybePromise<void> {
    const oldProp = this.currentBinding
    const newProp = findValueProperty(newUsage)

    if (newProp && isDirectProperty(newUsage, newProp)) {
      const old = findValueProperty(this.usage)

      if (oldProp) {
        this.removeBinding(oldProp)

        this.currentBinding = undefined
      }

      this.unwatchValue()

      if (!old || !isDirectProperty(this.usage, old) || old.value !== newProp.value) {
        this.platformParent?.setContent(formatContent(JSON.parse(newProp.value)))
      }

      return super.update(newDefinition, newUsage)
    }

    this.watchValue(newProp)

    let work: MaybePromise<void> = undefined

    if (!oldProp && newProp) {
      this.currentBinding = newProp

      work = this.applyBinding(newProp)
    } else if (oldProp && !newProp) {
      this.removeBinding(oldProp)

      this.currentBinding = undefined
    } else if (oldProp && newProp && this.hasBindingChanged(oldProp, newProp)) {
      this.currentBinding = newProp

      work = this.applyBinding(newProp)
    } else if (oldProp && newProp) {
      work = this.context.binder.rebind(
        this.context.components.getTargetFQPropertyName(this, newProp.name),
        newProp,
        this.scopedParent?.fqName ?? "",
      )
    }

    return thenMaybe(work, () => super.update(newDefinition, newUsage))
  }

  public override destroy(): void {
    if (this.currentBinding) {
      this.removeBinding(this.currentBinding)

      this.currentBinding = undefined
    }

    this.unwatchValue()

    super.destroy()
  }

  private hasBindingChanged(oldProp: IComponentProperty, newProp: IComponentProperty): boolean {
    return (
      oldProp.type !== newProp.type ||
      oldProp.value !== newProp.value ||
      (oldProp.converters ?? []).join("|") !== (newProp.converters ?? []).join("|")
    )
  }

  // Watched before binding, so the binder's first write renders as content. A
  // value an enclosing usage sets was written before this component existed, so
  // it is rendered once it is first watched.
  private watchValue(property: IComponentProperty | undefined): void {
    const isAddressed = this.context.components.collectAddressedProperties(this).includes(VALUE_PROPERTY)

    if (!property && !isAddressed) {
      this.unwatchValue()

      return
    }

    if (this.watchedValue) {
      return
    }

    this.watchedValue = this.context.components.getTargetFQPropertyName(this, VALUE_PROPERTY)

    this.context.state.changed.on(this.watchedValue, this.handleStateChanged)

    const value = isAddressed ? this.context.state.getValue(this.watchedValue) : undefined

    if (value !== undefined) {
      this.platformParent?.setContent(formatContent(value))
    }
  }

  private unwatchValue(): void {
    if (!this.watchedValue) {
      return
    }

    this.context.state.changed.off(this.watchedValue, this.handleStateChanged)

    this.watchedValue = undefined
  }

  private applyBinding(property: IComponentProperty): MaybePromise<void> {
    return this.context.binder.bind(
      this.context.components.getTargetFQPropertyName(this, property.name),
      property,
      this.scopedParent?.fqName ?? "",
    )
  }

  private removeBinding(property: IComponentProperty): void {
    this.context.binder.unbind(
      this.context.components.getTargetFQPropertyName(this, property.name),
      this.scopedParent?.fqName ?? "",
    )
  }

  private readonly handleStateChanged: StateChangedHandler = (_fqPropertyName, newValue) => {
    this.platformParent?.setContent(formatContent(newValue))
  }
}
