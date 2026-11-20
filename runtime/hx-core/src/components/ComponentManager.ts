import { Component } from "./Component"
import { ComponentDefinitionLoader } from "./ComponentDefinitionLoader"
import type { PlatformComponent } from "./PlatformComponent"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"
import type { IComponentDefinition, IComponentOverride, IComponentUsage } from "@heleonix/hx-language"
import {
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  FQComponentName,
  FQPropertyName,
  getScopedPropertyName,
  joinFQComponentName,
  joinFQPropertyName,
} from "@heleonix/hx-language"
import type { ComponentConstructor } from "./ComponentConstructor"
import type { StyleManager } from "../styling/StyleManager"
import type { IComponentContext } from "./IComponentContext"
import type { IDimensionProvider } from "../dimensions/IDimensionProvider"
import type { BindingEvaluator } from "../bindings/BindingEvaluator"
import type { IComponentManager } from "./IComponentManager"
import type { IClearable } from "../common/IClearable"

const EMPTY_OVERRIDES: readonly IComponentOverride[] = Object.freeze([])

const DEFAULT_COMPONENT_TYPE = "DeclarativeComponent"

interface OverrideResolution {
  swap: IComponentOverride | undefined
  inherited: IComponentOverride[]
}

export class ComponentManager implements IComponentManager, IClearable {
  private anonymousComponentCounter = 0

  // Descent remainders (`sub.Button:Component`) pushed onto the instance that
  // starts the deeper scope; consulted when that instance renders its own
  // definition. Keyed weakly so entries drop when the component is collected.
  private readonly inheritedOverrides = new WeakMap<Component, readonly IComponentOverride[]>()

  private run = 0

  // Each component remembers the run it was built in, and a child inherits its
  // parent's, so work resumed after a stop is recognized as stale even when it
  // only reaches this manager once the stop has already happened.
  private readonly runs = new WeakMap<Component, number>()

  // An instance replaced by an update stays among its parent's children until
  // the parent's reconcile settles, so a stop in between reaches it again.
  private readonly destroyed = new WeakSet<Component>()

  public constructor(
    // Absent when the application bootstraps no component definitions: it has no
    // components at all, so every tag resolves to nothing.
    private readonly loader: ComponentDefinitionLoader | undefined,
    private readonly dimensions: IDimensionProvider,
    private readonly evaluator: BindingEvaluator,
    private readonly componentCtors: ReadonlyMap<string, ComponentConstructor>,
    // A thunk: the context holds this manager as its `components`, so it is
    // created after the manager. Resolved lazily when a component is first built.
    private readonly context: () => IComponentContext,
    // Absent when the application bootstraps no style definitions.
    private readonly styles: StyleManager | undefined,
  ) {}

  public clear(): void {
    this.anonymousComponentCounter = 0

    this.run += 1
  }

  public async build(
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): Promise<Component> {
    const run = this.runOf(parent)

    this.ensureRun(run, usage.tag)

    const fqComponentName = this.computeNewFQComponentName(usage, parent)

    const resolution = this.resolveScopeOverrides(usage, scopedParent)
    const definition = await this.resolveDefinition(usage, resolution.swap, scopedParent)

    this.ensureRun(run, usage.tag)

    if (!definition) {
      throw new HeleonixError(Errors.unknownComponent, usage.tag)
    }

    const instance = this.createComponent(definition)

    this.runs.set(instance, run)

    if (resolution.inherited.length > 0) {
      this.inheritedOverrides.set(instance, resolution.inherited)
    }

    // A stop while the instance is still unmounted leaves it to no one, so it
    // is destroyed here, releasing whatever it bound before the stop.
    try {
      await instance.build(fqComponentName, definition, usage, parent, scopedParent, platformParent)

      this.ensureRun(run, usage.tag)

      await this.styles?.apply(instance)

      this.ensureRun(run, usage.tag)
    } catch (e) {
      if (run !== this.run) {
        this.destroy(instance)
      }

      throw e
    }

    instance.mount()

    return instance
  }

  // An update that resolves to another component - a dimension or a bound
  // override naming a different one - replaces the instance rather than giving it
  // a definition its class was not built for; the caller keeps what is returned.
  public async update(component: Component, newUsage: IComponentUsage): Promise<Component> {
    const run = this.runOf(component)

    this.ensureRun(run, newUsage.tag)

    const resolution = this.resolveScopeOverrides(newUsage, component.scopedParent)
    const newDefinition = await this.resolveDefinition(newUsage, resolution.swap, component.scopedParent)

    this.ensureRun(run, newUsage.tag)

    if (!newDefinition) {
      throw new HeleonixError(Errors.unknownComponent, newUsage.tag)
    }

    if (!this.isSameComponent(component.definition, newDefinition)) {
      const { parent, scopedParent, platformParent } = component

      // Before the build: a named usage keeps its fully-qualified name, so
      // destroying afterwards would unbind what the replacement just bound.
      this.destroy(component)

      return this.build(newUsage, parent, scopedParent, platformParent)
    }

    if (resolution.inherited.length > 0) {
      this.inheritedOverrides.set(component, resolution.inherited)
    } else {
      this.inheritedOverrides.delete(component)
    }

    await component.update(newDefinition, newUsage)

    this.ensureRun(run, newUsage.tag)

    await this.styles?.apply(component)

    this.ensureRun(run, newUsage.tag)

    return component
  }

  public destroy(component: Component): void {
    if (this.destroyed.has(component)) {
      return
    }

    this.destroyed.add(component)

    component.unmount()

    this.styles?.remove(component)

    this.inheritedOverrides.delete(component)

    component.destroy()
  }

  public async restyle(component: Component): Promise<void> {
    if (this.destroyed.has(component)) {
      return
    }

    const run = this.runOf(component)
    const tag = component.usage.tag

    this.ensureRun(run, tag)

    await this.styles?.restyle(component)

    this.ensureRun(run, tag)
  }

  public getTargetFQPropertyName(component: Component, propertyName: string): FQPropertyName {
    return joinFQPropertyName(component.fqName, propertyName)
  }

  public getTargetScopedPropertyName(component: Component, fqPropertyName: FQPropertyName): string {
    return getScopedPropertyName(component.fqName, fqPropertyName)
  }

  // A component this manager did not build belongs to no earlier run.
  private runOf(component: Component | undefined): number {
    return (component ? this.runs.get(component) : undefined) ?? this.run
  }

  private ensureRun(run: number, tag: string): void {
    if (run !== this.run) {
      throw new HeleonixError(Errors.staleComponent, tag)
    }
  }

  private resolveScopeOverrides(usage: IComponentUsage, scopedParent: Component | undefined): OverrideResolution {
    const active = this.getActiveOverrides(scopedParent)

    if (active.length === 0) {
      return { swap: undefined, inherited: [] }
    }

    let nameLeaf: IComponentOverride | undefined
    let tagLeaf: IComponentOverride | undefined
    const inherited: IComponentOverride[] = []

    for (const override of active) {
      const segments = override.target.split(COMPONENT_NAME_SEGMENT_SEPARATOR)
      const first = segments[0]

      if (segments.length === 1) {
        if (usage.name !== undefined && first === usage.name) {
          nameLeaf = override
        } else if (first === usage.tag) {
          tagLeaf = override
        }
      } else if (usage.name !== undefined && first === usage.name) {
        inherited.push({ ...override, target: segments.slice(1).join(COMPONENT_NAME_SEGMENT_SEPARATOR) })
      }
    }

    return { swap: nameLeaf ?? tagLeaf, inherited }
  }

  private getActiveOverrides(scopedParent: Component | undefined): readonly IComponentOverride[] {
    if (!scopedParent) {
      return EMPTY_OVERRIDES
    }

    const own = scopedParent.usage.overrides ?? EMPTY_OVERRIDES
    const inherited = this.inheritedOverrides.get(scopedParent) ?? EMPTY_OVERRIDES

    if (own.length === 0) {
      return inherited
    }

    if (inherited.length === 0) {
      return own
    }

    return [...own, ...inherited]
  }

  private async resolveDefinition(
    usage: IComponentUsage,
    swap: IComponentOverride | undefined,
    scopedParent: Component | undefined,
  ): Promise<IComponentDefinition | undefined> {
    if (!swap) {
      return this.loader?.loadDefinition(usage.tag)
    }

    const dimension = this.dimensions.current

    if (swap.children) {
      return { tag: usage.tag, dimension, children: swap.children }
    }

    if (swap.binding) {
      const name = await this.resolveOverrideName(swap, scopedParent)
      const definition = name ? await this.loader?.loadDefinition(name) : undefined

      if (!definition) {
        throw new HeleonixError(Errors.invalidOverrideComponent, name ?? "", swap.target)
      }

      return definition
    }

    return { tag: usage.tag, dimension }
  }

  private async resolveOverrideName(
    override: IComponentOverride,
    scopedParent: Component | undefined,
  ): Promise<string | undefined> {
    const binding = override.binding!

    switch (binding.type) {
      case "state":
        return binding.value
      case "config":
      case "dictionary": {
        const value = await this.evaluator.resolve(binding, scopedParent?.fqName ?? "")

        return typeof value === "string" ? value : undefined
      }
      case "literal": {
        // Quoted static text names the replacement component directly.
        const value: unknown = JSON.parse(binding.value)

        return typeof value === "string" ? value : undefined
      }
    }
  }

  private isSameComponent(current: IComponentDefinition, next: IComponentDefinition): boolean {
    return (
      current.tag === next.tag && (current.type ?? DEFAULT_COMPONENT_TYPE) === (next.type ?? DEFAULT_COMPONENT_TYPE)
    )
  }

  private createComponent(definition: IComponentDefinition): Component {
    const typeName = definition.type ?? DEFAULT_COMPONENT_TYPE

    const ctor = this.componentCtors.get(typeName)

    if (!ctor) {
      throw new HeleonixError(Errors.componentCreation, typeName)
    }

    return new ctor(this.context())
  }

  private computeNewFQComponentName(usage: IComponentUsage, parent: Component | undefined): FQComponentName {
    const name = usage.name ?? `${this.anonymousComponentCounter++}`

    return joinFQComponentName(parent?.fqName, name)
  }
}
