import type { FQPropertyName, IComponentUsage, IComponentOverride } from "@heleonix/hx-language"
import type { Component } from "./Component"
import type { PlatformComponent } from "./PlatformComponent"
import type { MaybePromise } from "../common/MaybePromise"
import type { IStaticTemplate } from "./IStaticTemplate"
import type { IStaticNode } from "./IStaticNode"

export interface IComponentManager {
  // Built right away unless something it needs is not at hand yet.
  build(
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<Component>

  update(component: Component, newUsage: IComponentUsage): MaybePromise<Component>

  destroy(component: Component): void

  // For a component that changed its own children outside an update - an
  // update restyles every component it reaches, this restyles only the ones
  // whose styles may now reach other components.
  restyle(component: Component): Promise<void>

  // Raises an event of a control: at its path, for what reads it there, and to
  // each `<OnRaising>` whose path reaches the control - from the control's own
  // template, then the one it stands in, and each enclosing that one. `origin` is
  // the template the event comes from, the one the control is written in unless
  // given; `createPayload` is called only when something hears the event.
  raiseEvent(control: Component, eventName: string, createPayload: () => object, origin?: Component): void

  // Raises an event of a node of the static content `host` renders in place of
  // its children, as the element it stands for would.
  raiseStaticEvent(host: PlatformComponent, node: IStaticNode, eventName: string, createPayload: () => object): void

  // Whether raising the event could reach anything: an `<OnRaising>` handling an
  // event of its name, or something interested in one at some control's path. A
  // platform asks once per event before raising it on each control it passes.
  isHeard(eventName: string): boolean

  getTargetFQPropertyName(component: Component, propertyName: string): FQPropertyName

  getTargetScopedPropertyName(component: Component, fqPropertyName: FQPropertyName): string

  // The properties the usages of enclosing templates set on a named component
  // through its name (`c1.c2:p` reaches `p`), which its own usage may not name.
  collectAddressedProperties(component: Component): readonly string[]

  // The override an enclosing template puts in place of a usage built in
  // `scopedParent`'s scope - a part a component renders only when given one.
  findOverride(usage: IComponentUsage, scopedParent: Component): IComponentOverride | undefined

  // Whether a component belongs to the current run of the application - no
  // longer once the application stops, though its build may still be going on.
  isCurrent(component: Component): boolean

  // Whether updating a component with a usage would change nothing: it already
  // has that usage, and neither the dimension nor what its scope gives it - the
  // overrides, the properties addressed to it - changed since it was resolved.
  isSettled(component: Component, usage: IComponentUsage): boolean

  // The static content a platform element renders in place of its usage's
  // children, when every one of them is static; otherwise they are components.
  findStaticTemplate(host: PlatformComponent, usage: IComponentUsage): IStaticTemplate | undefined
}
