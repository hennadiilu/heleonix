import type { FQPropertyName, IComponentUsage } from "@heleonix/hx-language"
import type { Component } from "./Component"
import type { PlatformComponent } from "./PlatformComponent"

export interface IComponentManager {
  build(
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): Promise<Component>

  update(component: Component, newUsage: IComponentUsage): Promise<Component>

  destroy(component: Component): void

  // For a component that changed its own children outside an update - an
  // update restyles every component it reaches, this restyles only the ones
  // whose styles may now reach other components.
  restyle(component: Component): Promise<void>

  getTargetFQPropertyName(component: Component, propertyName: string): FQPropertyName

  getTargetScopedPropertyName(component: Component, fqPropertyName: FQPropertyName): string
}
