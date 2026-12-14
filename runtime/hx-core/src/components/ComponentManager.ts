import { Component } from "./Component"
import { ComponentDefinitionLoader } from "./ComponentDefinitionLoader"
import { PlatformComponent } from "./PlatformComponent"
import type { IStaticTemplate } from "./IStaticTemplate"
import type { IStaticNode } from "./IStaticNode"
import type { IStaticHole } from "./IStaticHole"
import type { IStaticProperty } from "./IStaticProperty"
import { formatContent } from "./formatContent"
import { ControlFollowers } from "./ControlFollowers"
import type { Handler } from "./Handler"
import type { IEventHandling } from "./IEventHandling"
import type { IHandledSource } from "./IHandledSource"
import { StateAccess } from "../state/StateAccess"
import type { StateHandle } from "../state/StateHandle"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"
import type {
  IBindingExpression,
  IComponentDefinition,
  IComponentOverride,
  IComponentProperty,
  IComponentUsage,
} from "@heleonix/hx-language"
import {
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  COMPONENT_PROPERTY_SEPARATOR,
  CONTROL_WILDCARD,
  findContentBinding,
  FQComponentName,
  FQPropertyName,
  getScopedPropertyName,
  joinFQComponentName,
  splitHandledPath,
  joinFQPropertyName,
} from "@heleonix/hx-language"
import type { ComponentConstructor } from "./ComponentConstructor"
import type { StyleManager } from "../styling/StyleManager"
import type { IComponentContext } from "./IComponentContext"
import type { IDimensionProvider } from "../dimensions/IDimensionProvider"
import type { BindingEvaluator } from "../bindings/BindingEvaluator"
import type { IComponentManager } from "./IComponentManager"
import type { IClearable } from "../common/IClearable"
import type { MaybePromise } from "../common/MaybePromise"
import { isThenable } from "../common/isThenable"
import { thenMaybe } from "../common/thenMaybe"

const EMPTY_OVERRIDES: readonly IComponentOverride[] = Object.freeze([])

const EMPTY_PROPERTIES: readonly IComponentProperty[] = Object.freeze([])

const DEFAULT_COMPONENT_TYPE = "DeclarativeComponent"

const CONTENT_TYPE = "Content"

const NO_NODES: readonly IStaticNode[] = Object.freeze([])

// What a template's children render as for a dimension: static content, or -
// `null` - components; and for the dimension before, so switching back finds it.
interface CachedTemplate {
  dimensionKey: string
  template: IStaticTemplate | null
  previous: CachedTemplate | undefined
}

// The content of an element as static nodes, or its text; `null` when not all of
// it is static, `undefined` when not known yet.
interface StaticContent {
  nodes: readonly IStaticNode[]
  text: string | undefined
  textHole: number | undefined
}

type StaticKind = "element" | "content" | null | undefined

// What builds a usage, worked out once its definition is loaded: valid for the
// run and the dimension it was worked out in, while no override is active.
interface BuildPlan {
  run: number
  dimensionKey: string
  definition: IComponentDefinition
  ctor: ComponentConstructor
}

interface ILevel {
  readonly tag: string
  readonly name?: string
}

// An event a handler handles, as it was raised.
interface IEventOccurrence {
  readonly payload: object
  readonly source: IHandledSource | undefined
  readonly origin: Component | undefined
  readonly held: StateHandle | undefined
}

interface IMatchedHandling {
  readonly handling: IEventHandling
  readonly scope: Component
  readonly source: IHandledSource | undefined
}

interface OverrideResolution {
  swap: IComponentOverride | undefined
  inherited: readonly IComponentOverride[]
}

const NO_RESOLUTION: OverrideResolution = Object.freeze({ swap: undefined, inherited: EMPTY_OVERRIDES })

const targetSegments = new WeakMap<IComponentOverride, readonly string[]>()

// The overrides active in a scope its own and inherited ones both make up, kept
// while neither changes.
const activeOverrides = new WeakMap<
  Component,
  {
    own: readonly IComponentOverride[]
    inherited: readonly IComponentOverride[]
    all: readonly IComponentOverride[]
  }
>()

function readTargetSegments(override: IComponentOverride): readonly string[] {
  let segments = targetSegments.get(override)

  if (segments === undefined) {
    segments = override.target.split(COMPONENT_NAME_SEGMENT_SEPARATOR)
    targetSegments.set(override, segments)
  }

  return segments
}

// The usages a template builds in its own scope - its controls, named or not,
// wherever they stand in it - by name, and their tags.
interface TemplateIndex {
  names: Map<string, IComponentUsage>
  tags: Set<string>
}

const templateIndexes = new WeakMap<readonly IComponentUsage[], TemplateIndex>()

// Whether a handled path of one name is a path of names alone in a template,
// for each path a handler in it handles: every instance of the template asks.
const namePaths = new WeakMap<readonly IComponentUsage[], Map<string, boolean>>()

function indexTemplate(usages: readonly IComponentUsage[], index: TemplateIndex): TemplateIndex {
  for (const usage of usages) {
    index.tags.add(usage.tag)

    if (usage.name !== undefined) {
      index.names.set(usage.name, usage)
    }

    if (usage.children) {
      indexTemplate(usage.children, index)
    }
  }

  return index
}

function readTemplateIndex(usages: readonly IComponentUsage[]): TemplateIndex {
  let index = templateIndexes.get(usages)

  if (!index) {
    index = indexTemplate(usages, { names: new Map(), tags: new Set() })
    templateIndexes.set(usages, index)
  }

  return index
}

// The names and tags of a static template's nodes, which a style may scope a
// rule to.
const templateEnds = new WeakMap<IStaticTemplate, ReadonlySet<string>>()

function collectNodeEnds(nodes: readonly IStaticNode[], ends: Set<string>): Set<string> {
  for (const node of nodes) {
    ends.add(node.tag)

    if (node.name !== undefined) {
      ends.add(node.name)
    }

    collectNodeEnds(node.children, ends)
  }

  return ends
}

function readTemplateEnds(template: IStaticTemplate): ReadonlySet<string> {
  let ends = templateEnds.get(template)

  if (!ends) {
    ends = collectNodeEnds(template.nodes, new Set())
    templateEnds.set(template, ends)
  }

  return ends
}

const addressedHeads = new WeakMap<readonly IComponentProperty[], ReadonlySet<string> | null>()

// The first name of each control a usage addresses a property to - `c1` of
// `c1.c2:p` - or `null` when it addresses none. Usages built together share
// their properties, so this is worked out once for them all.
function readAddressedHeads(usage: IComponentUsage): ReadonlySet<string> | null {
  const properties = usage.properties

  if (!properties?.length) {
    return null
  }

  let heads = addressedHeads.get(properties)

  if (heads === undefined) {
    let found: Set<string> | null = null

    for (const property of properties) {
      const end = property.name.indexOf(COMPONENT_PROPERTY_SEPARATOR)

      if (end >= 0) {
        const segment = property.name.indexOf(COMPONENT_NAME_SEGMENT_SEPARATOR)

        ;(found ??= new Set()).add(property.name.slice(0, segment >= 0 && segment < end ? segment : end))
      }
    }

    heads = found
    addressedHeads.set(properties, heads)
  }

  return heads
}

function formatAddressedNames(usage: IComponentUsage): string {
  let names = ""

  for (const property of usage.properties ?? EMPTY_PROPERTIES) {
    if (property.name.includes(COMPONENT_PROPERTY_SEPARATOR)) {
      names += `${property.name} `
    }
  }

  return names
}

function isScopeChanged(oldUsage: IComponentUsage, newUsage: IComponentUsage): boolean {
  if (oldUsage === newUsage) {
    return false
  }

  if (oldUsage.overrides !== newUsage.overrides) {
    return true
  }

  return (
    oldUsage.properties !== newUsage.properties && formatAddressedNames(oldUsage) !== formatAddressedNames(newUsage)
  )
}

function isSameOverrides(a: readonly IComponentOverride[], b: readonly IComponentOverride[]): boolean {
  if (a.length !== b.length) {
    return false
  }

  for (let i = 0; i < a.length; i++) {
    if (a[i].target !== b[i].target || a[i].children !== b[i].children || a[i].binding !== b[i].binding) {
      return false
    }
  }

  return true
}

function ignoreStale(e: unknown): void {
  if (!(e instanceof HeleonixError) || e.code !== Errors.staleComponent.code) {
    throw e
  }
}

function isSameChildren(a: readonly Component[], b: readonly Component[]): boolean {
  if (a.length !== b.length) {
    return false
  }

  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false
    }
  }

  return true
}

export class ComponentManager implements IComponentManager, IClearable {
  // What handles the controls paths of names, tags and wildcards reach.
  public readonly followers = new ControlFollowers((scope) => this.isPlanning(scope))

  private anonymousComponentCounter = 0

  private run = 0

  private readonly templates = new WeakMap<readonly IComponentUsage[], CachedTemplate>()

  private readonly plans = new WeakMap<IComponentUsage, BuildPlan>()

  // What an override puts in place of a tag in a dimension, shared by every
  // usage it replaces there.
  private readonly swapped = new WeakMap<IComponentOverride, IComponentDefinition>()

  // The handlers of events a template planned and built once one came, by the
  // component built from the template, until it is updated or destroyed.
  private readonly awakened = new Map<Component, Map<IComponentUsage, MaybePromise<Handler>>>()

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

  public get dimensionKey(): string {
    return this.dimensions.currentKey
  }

  public clear(): void {
    this.anonymousComponentCounter = 0

    this.followers.clear()
    this.awakened.clear()

    this.run += 1
  }

  // A build that fails is rejected, however early it fails, so every caller
  // hears of it the same way.
  public build(
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<Component> {
    try {
      return this.buildComponent(usage, parent, scopedParent, platformParent)
    } catch (e) {
      return Promise.reject(e as Error)
    }
  }

  // An update that resolves to another component - a dimension or a bound
  // override naming a different one - replaces the instance rather than giving it
  // a definition its class was not built for; the caller keeps what is returned.
  // One that fails is rejected, as a build is.
  public update(component: Component, newUsage: IComponentUsage): MaybePromise<Component> {
    try {
      return this.updateComponent(component, newUsage)
    } catch (e) {
      return Promise.reject(e as Error)
    }
  }

  // An instance replaced by an update stays among its parent's children until
  // the parent's reconcile settles, so a stop in between reaches it again.
  public destroy(component: Component): void {
    if (component["_isDestroyed"]) {
      return
    }

    component["_isDestroyed"] = true
    component["_inherited"] = EMPTY_OVERRIDES

    if (component["_run"] < 0) {
      component["_run"] = this.run
    }

    component.unmount()

    this.followers.detach(component)

    if (this.awakened.size > 0) {
      this.sleep(component)
    }

    this.styles?.remove(component)

    component.destroy()
  }

  public async restyle(component: Component): Promise<void> {
    if (component["_isDestroyed"]) {
      return
    }

    const run = this.runOf(component)
    const tag = component.usage.tag

    this.ensureRun(run, tag)

    await this.styles?.restyle(component)

    this.ensureRun(run, tag)
  }

  public raiseEvent(
    control: Component,
    eventName: string,
    createPayload: () => object,
    origin: Component | undefined = control.scopedParent,
  ): void {
    if (!control["_isDestroyed"]) {
      this.raise(control.usage, control, control.scopedParent, control.fqName, origin, eventName, createPayload)
    }
  }

  public raiseStaticEvent(
    host: PlatformComponent,
    node: IStaticNode,
    eventName: string,
    createPayload: () => object,
  ): void {
    if (host["_isDestroyed"]) {
      return
    }

    const scope = host.scopedParent
    const fqName = node.name === undefined ? undefined : joinFQComponentName(scope?.fqName, node.name)

    this.raise(node, undefined, scope, fqName, scope, eventName, createPayload)
  }

  public isHeard(eventName: string): boolean {
    return this.followers.isHandled(eventName) || this.context().state.isInterestedInAny(eventName)
  }

  // The children of a component's template to build: the template's own
  // `<OnRaising>` given only a literal path, while nothing overrides in it, is
  // planned with the template instead, and built once an event it handles comes.
  // An update plans them anew.
  public planChildren(
    scope: Component,
    usages: readonly IComponentUsage[] | undefined,
  ): readonly IComponentUsage[] | undefined {
    if (this.awakened.size > 0) {
      this.sleep(scope)
    }

    return usages && this.getActiveOverrides(scope).length === 0 ? this.followers.plan(usages) : usages
  }

  public getTargetFQPropertyName(component: Component, propertyName: string): FQPropertyName {
    return joinFQPropertyName(component.fqName, propertyName)
  }

  public getTargetScopedPropertyName(component: Component, fqPropertyName: FQPropertyName): string {
    return getScopedPropertyName(component.fqName, fqPropertyName)
  }

  public collectAddressedProperties(component: Component): readonly string[] {
    const properties = new Set<string>()
    let path = component.usage.name
    let scope = component.scopedParent

    while (path !== undefined && scope) {
      const prefix = `${path}${COMPONENT_PROPERTY_SEPARATOR}`

      for (const property of scope.usage.properties ?? []) {
        if (property.name.startsWith(prefix)) {
          properties.add(property.name.slice(prefix.length))
        }
      }

      path = scope.usage.name === undefined ? undefined : joinFQComponentName(scope.usage.name, path)
      scope = scope.scopedParent
    }

    return [...properties]
  }

  public findOverride(usage: IComponentUsage, scopedParent: Component): IComponentOverride | undefined {
    return this.resolveScopeOverrides(usage, scopedParent).swap
  }

  public isCurrent(component: Component): boolean {
    return this.runOf(component) === this.run
  }

  // Known only once each of its tags was built as a component in the dimension,
  // so the first instance of a template builds as usual and the rest render it.
  // A template rendered before keeps rendering as the same template while it
  // stays static, across dimension switches too.
  public findStaticTemplate(host: PlatformComponent, usage: IComponentUsage): IStaticTemplate | undefined {
    const children = usage.children

    if (!children?.length || this.getActiveOverrides(host.scopedParent).length > 0) {
      return undefined
    }

    const dimensionKey = this.dimensions.currentKey
    let cached = this.templates.get(children)

    if (cached && cached.dimensionKey !== dimensionKey && cached.previous?.dimensionKey === dimensionKey) {
      cached = { ...cached.previous, previous: { ...cached, previous: undefined } }
      this.templates.set(children, cached)
    }

    if (cached?.dimensionKey === dimensionKey) {
      return cached.template && !this.isControlReached(cached.template, host) ? cached.template : undefined
    }

    const hostType = host.definition.type ?? DEFAULT_COMPONENT_TYPE
    const holes: IStaticHole[] = []
    const names: string[] = []
    const content = this.compileStaticContent(children, hostType, holes, names)

    if (content === undefined) {
      return undefined
    }

    const template = content && (cached?.template ?? { ...content, holes, names })

    this.templates.set(children, {
      dimensionKey,
      template,
      previous: cached && { dimensionKey: cached.dimensionKey, template: cached.template, previous: undefined },
    })

    return template && !this.isControlReached(template, host) ? template : undefined
  }

  // The control a path of names reaches through the templates defining it, while
  // none of its names is also a tag at its level, which would reach more: what a
  // path of state alone reaches, from the template it is read in. The templates on
  // the way are loaded as needed; a level whose template is built by code, or put
  // in place by a bound override, leaves the path unresolved.
  public resolveNamedPath(scope: Component, controls: readonly string[]): MaybePromise<IComponentUsage | undefined> {
    return this.resolveNamedFrom(scope, controls, 0, scope.definition.children, false)
  }

  // Whether a handled path - controls before `:` - is a path of names alone, as
  // `resolveNamedPath` resolves it; read once per template for a path of one name.
  public isNamePath(scope: Component, path: string): MaybePromise<boolean> {
    const children = scope.definition.children
    const separator = path.indexOf(COMPONENT_PROPERTY_SEPARATOR)

    if (!children || path.lastIndexOf(COMPONENT_NAME_SEGMENT_SEPARATOR, separator) >= 0) {
      const { controls } = splitHandledPath(path)

      if (controls.some((segment) => segment.startsWith(CONTROL_WILDCARD))) {
        return false
      }

      const named = this.resolveNamedPath(scope, controls)

      return isThenable(named) ? named.then((usage) => usage !== undefined) : named !== undefined
    }

    let known = namePaths.get(children)

    if (!known) {
      known = new Map()
      namePaths.set(children, known)
    }

    let isNamed = known.get(path)

    if (isNamed === undefined) {
      const segment = path.slice(0, separator)
      const index = readTemplateIndex(children)

      isNamed = index.names.has(segment) && !index.tags.has(segment)
      known.set(path, isNamed)
    }

    return isNamed
  }

  public isSettled(component: Component, usage: IComponentUsage): boolean {
    return (
      component["_run"] >= 0 &&
      component.usage === usage &&
      component["_dimensionKey"] === this.dimensions.currentKey &&
      component["_scopeSeen"] === this.readScopeRevision(component.scopedParent)
    )
  }

  private updateComponent(component: Component, newUsage: IComponentUsage): MaybePromise<Component> {
    const run = this.runOf(component)

    this.ensureRun(run, newUsage.tag)

    const isManaged = component["_run"] >= 0
    const dimensionKey = this.dimensions.currentKey
    const scopeSeen = this.readScopeRevision(component.scopedParent)

    // Given the usage it has, a component is refreshed - a dimension switch, a
    // scope that changed around it - and so is everything in its scope.
    const isRefresh =
      !isManaged ||
      component["_dimensionKey"] !== dimensionKey ||
      component["_scopeSeen"] !== scopeSeen ||
      newUsage === component.usage

    const resolution = this.resolveScopeOverrides(newUsage, component.scopedParent)

    return thenMaybe(this.resolveDefinition(newUsage, resolution.swap, component.scopedParent), (newDefinition) =>
      this.updateTo(component, newUsage, newDefinition, resolution, run, isRefresh, dimensionKey, scopeSeen),
    )
  }

  private updateTo(
    component: Component,
    newUsage: IComponentUsage,
    newDefinition: IComponentDefinition | undefined,
    resolution: OverrideResolution,
    run: number,
    isRefresh: boolean,
    dimensionKey: string,
    scopeSeen: number,
  ): MaybePromise<Component> {
    this.ensureRun(run, newUsage.tag)

    const isManaged = component["_run"] >= 0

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

    if (isManaged) {
      if (
        isRefresh ||
        isScopeChanged(component.usage, newUsage) ||
        !isSameOverrides(component["_inherited"], resolution.inherited)
      ) {
        component["_scopeRevision"] += 1
      }

      component["_inherited"] = resolution.inherited
      component["_dimensionKey"] = dimensionKey
      component["_scopeSeen"] = scopeSeen
    }

    if (
      component instanceof PlatformComponent &&
      component["_isDirect"] &&
      !this.isUnobserved(newDefinition.tag, newUsage, component.scopedParent)
    ) {
      component["exposeProperties"]()
    }

    const children = component.children

    return thenMaybe(component.update(newDefinition, newUsage), () => {
      this.ensureRun(run, newUsage.tag)

      // A new usage keeping the children leaves every style where it was: the
      // component's own is chosen by its tag and the dimension, and the scoped
      // ones above it resolve the same roots - so a refresh keeping them only
      // refreshes its own.
      const styled = !isSameChildren(children, component.children)
        ? this.styles?.apply(component)
        : isRefresh
          ? this.styles?.refresh(component)
          : undefined

      return thenMaybe(styled, () => {
        this.ensureRun(run, newUsage.tag)

        return component
      })
    })
  }

  private classifyStatic(usage: IComponentUsage, hostType: string): StaticKind {
    if (usage.overrides?.length) {
      return null
    }

    const definition = this.loader?.findLoadedDefinition(usage.tag)

    if (definition === undefined) {
      return undefined
    }

    if (definition === null || definition.children?.length) {
      return null
    }

    const type = definition.type ?? DEFAULT_COMPONENT_TYPE

    if (type !== CONTENT_TYPE && type !== hostType) {
      return null
    }

    const isUnstyled = this.styles ? this.styles.isUnstyled(usage.tag) : true

    if (isUnstyled !== true) {
      return isUnstyled === undefined ? undefined : null
    }

    if (type !== CONTENT_TYPE) {
      return "element"
    }

    return usage.name === undefined ? "content" : null
  }

  // Whether nothing but its element reads what an unnamed element is given: no
  // style of its tag reads it, and no handler of changes follows it.
  private isUnobserved(tag: string, usage: IComponentUsage, scopedParent: Component | undefined): boolean {
    return (
      (this.styles === undefined || this.styles.isUnstyled(tag) === true) &&
      !this.followers.isFollowed(usage, scopedParent)
    )
  }

  // Static content stays components where something reaches its nodes as
  // controls: a property addressed to a named one, a handled path's tags or
  // wildcards, or a style scoping a rule to their level by a name, a tag or `*`.
  private isControlReached(template: IStaticTemplate, host: PlatformComponent): boolean {
    return (
      this.isNamedReached(template, host) ||
      this.followers.isStaticReached(template, host) ||
      (this.styles !== undefined &&
        this.styles.isLevelTargeted(host.scopedParent, readTemplateEnds(template)) !== false)
    )
  }

  // A named node stays a named control to a property its scope addresses to it.
  private isNamedReached(template: IStaticTemplate, host: PlatformComponent): boolean {
    for (const name of template.names) {
      if (this.isAddressed(name, host.scopedParent)) {
        return true
      }
    }

    return false
  }

  // As `collectAddressedProperties` finds them, for a control of the name in the
  // scope. The path a scope would address it by starts with the name of the
  // scope below, so the path is joined only for a scope addressing a control of
  // that name.
  private isAddressed(name: string, scopedParent: Component | undefined): boolean {
    let head = name

    for (let scope = scopedParent; scope; scope = scope.scopedParent) {
      if (readAddressedHeads(scope.usage)?.has(head) && this.isAddressedBy(scope, name, scopedParent)) {
        return true
      }

      if (scope.usage.name === undefined) {
        return false
      }

      head = scope.usage.name
    }

    return false
  }

  private isAddressedBy(addressing: Component, name: string, scopedParent: Component | undefined): boolean {
    let path = name

    for (let scope = scopedParent; scope && scope !== addressing; scope = scope.scopedParent) {
      path = joinFQComponentName(scope.usage.name, path)
    }

    const length = path.length

    for (const property of addressing.usage.properties ?? EMPTY_PROPERTIES) {
      if (property.name[length] === COMPONENT_PROPERTY_SEPARATOR && property.name.startsWith(path)) {
        return true
      }
    }

    return false
  }

  private compileStaticContent(
    usages: readonly IComponentUsage[] | undefined,
    hostType: string,
    holes: IStaticHole[],
    names: string[],
  ): StaticContent | null | undefined {
    if (!usages?.length) {
      return { nodes: NO_NODES, text: undefined, textHole: undefined }
    }

    if (usages.length === 1) {
      const kind = this.classifyStatic(usages[0], hostType)

      if (kind !== "element") {
        return kind === "content" ? this.compileStaticText(usages[0], holes) : kind
      }
    }

    const nodes: IStaticNode[] = []

    for (const usage of usages) {
      const kind = this.classifyStatic(usage, hostType)

      if (kind !== "element") {
        return kind === "content" ? null : kind
      }

      const properties: IStaticProperty[] = []

      for (const property of usage.properties ?? EMPTY_PROPERTIES) {
        if (property.name.includes(COMPONENT_PROPERTY_SEPARATOR) || property.name.includes(".")) {
          return null
        }

        properties.push(this.compileStaticProperty(property, usage.name, holes))
      }

      const content = this.compileStaticContent(usage.children, hostType, holes, names)

      if (!content) {
        return content
      }

      if (usage.name !== undefined) {
        names.push(usage.name)
      } else {
        this.followers.addStaticTag(usage.tag)
      }

      nodes.push({
        tag: usage.tag,
        name: usage.name,
        properties,
        text: content.text,
        textHole: content.textHole,
        children: content.nodes,
      })
    }

    return { nodes, text: undefined, textHole: undefined }
  }

  // Every property of a named node is its own, bound at its path even when literal.
  private compileStaticProperty(
    property: IComponentProperty,
    owner: string | undefined,
    holes: IStaticHole[],
  ): IStaticProperty {
    const binding: IBindingExpression = property

    if (owner === undefined && binding.type === "literal" && !binding.converters?.length) {
      return { name: property.name, value: JSON.parse(binding.value), hole: undefined }
    }

    const hole: IStaticHole =
      owner === undefined
        ? { binding, isText: false, owner: undefined, property: undefined }
        : { binding, isText: false, owner, property: property.name }

    return { name: property.name, value: undefined, hole: holes.push(hole) - 1 }
  }

  private compileStaticText(usage: IComponentUsage, holes: IStaticHole[]): StaticContent {
    const binding = findContentBinding(usage)

    if (!binding) {
      return { nodes: NO_NODES, text: undefined, textHole: undefined }
    }

    if (binding.type === "literal" && !binding.converters?.length) {
      return { nodes: NO_NODES, text: formatContent(JSON.parse(binding.value)), textHole: undefined }
    }

    return {
      nodes: NO_NODES,
      text: undefined,
      textHole: holes.push({ binding, isText: true, owner: undefined, property: undefined }) - 1,
    }
  }

  // A component this manager did not build belongs to no earlier run.
  private runOf(component: Component | undefined): number {
    const run = component ? component["_run"] : -1

    return run < 0 ? this.run : run
  }

  private readScopeRevision(scopedParent: Component | undefined): number {
    return scopedParent ? scopedParent["_scopeRevision"] : 0
  }

  private ensureRun(run: number, tag: string): void {
    if (run !== this.run) {
      throw new HeleonixError(Errors.staleComponent, tag)
    }
  }

  private resolveNamedFrom(
    scope: Component,
    controls: readonly string[],
    level: number,
    usages: readonly IComponentUsage[] | undefined,
    isOverridden: boolean,
  ): MaybePromise<IComponentUsage | undefined> {
    const segment = controls[level]

    if (!usages || segment.startsWith(CONTROL_WILDCARD)) {
      return undefined
    }

    const index = readTemplateIndex(usages)
    const reached = index.names.get(segment)

    if (!reached || index.tags.has(segment)) {
      return undefined
    }

    if (level === controls.length - 1) {
      return reached
    }

    let swap: IComponentOverride | undefined

    if (level === 0) {
      const resolution = this.resolveScopeOverrides(reached, scope)

      swap = resolution.swap
      isOverridden = resolution.inherited.length > 0
    } else if (isOverridden) {
      return undefined
    }

    isOverridden ||= Boolean(reached.overrides?.length)

    if (swap) {
      return swap.binding
        ? undefined
        : this.resolveNamedFrom(scope, controls, level + 1, swap.children ?? [], isOverridden)
    }

    const definition = this.loadDefinition(reached.tag)
    const resolveBelow = (loaded: IComponentDefinition | undefined): MaybePromise<IComponentUsage | undefined> =>
      this.resolveNamedFrom(scope, controls, level + 1, loaded?.children, isOverridden)

    return isThenable(definition) ? definition.then(resolveBelow, () => undefined) : resolveBelow(definition)
  }

  // Only a declarative component plans its template, keyed by the template.
  private isPlanning(scope: Component): boolean {
    return this.getActiveOverrides(scope).length === 0
  }

  // The event is raised at the control's path when something reads it there,
  // and handled by each handler it reaches; its payload stays at the path until
  // they are done with it.
  private raise(
    level: ILevel,
    self: Component | undefined,
    scopedParent: Component | undefined,
    fqName: string | undefined,
    origin: Component | undefined,
    eventName: string,
    createPayload: () => object,
  ): void {
    const state = this.context().state
    let matched: IMatchedHandling[] | undefined

    this.followers.matchEvent(level, self, scopedParent, eventName, (handling, scope, source) => {
      ;(matched ??= []).push({ handling, scope, source })
    })

    if (
      matched === undefined &&
      (fqName === undefined ||
        !state.isInterestedInAny(eventName) ||
        !state.isInterested(joinFQPropertyName(fqName, eventName)))
    ) {
      return
    }

    const fqEventName = fqName === undefined ? undefined : joinFQPropertyName(fqName, eventName)

    const payload = createPayload()
    const held = matched !== undefined && fqName !== undefined ? StateAccess.open(state, fqName, eventName) : undefined

    if (held !== undefined) {
      for (let i = 0; i < matched!.length; i++) {
        StateAccess.retain(state, held)
      }
    }

    if (fqEventName !== undefined) {
      state.emitEvent(fqEventName, payload)
    }

    for (const { handling, scope, source } of matched ?? []) {
      const occurrence: IEventOccurrence = { payload, source, origin, held }

      if (handling.handler) {
        handling.handler["receiveEvent"](occurrence)
      } else {
        this.deliverPlanned(scope, handling.usage, occurrence)
      }
    }
  }

  private deliverPlanned(scope: Component, usage: IComponentUsage, occurrence: IEventOccurrence): void {
    const handler = this.awaken(scope, usage)

    if (!isThenable(handler)) {
      handler["receiveEvent"](occurrence)

      return
    }

    void handler.then(
      (built) => built["receiveEvent"](occurrence),
      (e: unknown) => {
        if (occurrence.held !== undefined) {
          StateAccess.release(this.context().state, occurrence.held)
        }

        ignoreStale(e)
      },
    )
  }

  private awaken(scope: Component, usage: IComponentUsage): MaybePromise<Handler> {
    let awake = this.awakened.get(scope)
    const known = awake?.get(usage)

    if (known !== undefined) {
      return known
    }

    const built = this.build(usage, scope, scope, scope.platformParent) as MaybePromise<Handler>

    if (!awake) {
      awake = new Map()
      this.awakened.set(scope, awake)
    }

    if (!isThenable(built)) {
      awake.set(usage, built)

      return built
    }

    // Events coming while it builds are handled after the first, in order.
    const awaiting: Promise<Handler> = built.then(
      (handler) => {
        const current = this.awakened.get(scope)

        if (current?.get(usage) === awaiting) {
          current.set(usage, handler)
        } else {
          this.destroy(handler)
        }

        return handler
      },
      (e: unknown) => {
        if (this.awakened.get(scope)?.get(usage) === awaiting) {
          this.awakened.get(scope)!.delete(usage)
        }

        throw e
      },
    )

    awake.set(usage, awaiting)

    return awaiting
  }

  private sleep(scope: Component): void {
    const awake = this.awakened.get(scope)

    if (!awake) {
      return
    }

    this.awakened.delete(scope)

    for (const handler of awake.values()) {
      if (!isThenable(handler)) {
        this.destroy(handler)
      }
    }
  }

  private resolveScopeOverrides(usage: IComponentUsage, scopedParent: Component | undefined): OverrideResolution {
    const active = this.getActiveOverrides(scopedParent)

    if (active.length === 0) {
      return NO_RESOLUTION
    }

    let nameLeaf: IComponentOverride | undefined
    let tagLeaf: IComponentOverride | undefined
    const byName: IComponentOverride[] = []
    const byTag: IComponentOverride[] = []

    for (const override of active) {
      const segments = readTargetSegments(override)
      const first = segments[0]
      const isName = usage.name !== undefined && first === usage.name
      const isTag = !isName && first === usage.tag

      if (segments.length === 1) {
        if (isName) {
          nameLeaf = override
        } else if (isTag) {
          tagLeaf = override
        }
      } else if (isName || isTag) {
        ;(isName ? byName : byTag).push({
          ...override,
          target: segments.slice(1).join(COMPONENT_NAME_SEGMENT_SEPARATOR),
        })
      }
    }

    if (!nameLeaf && !tagLeaf && byName.length === 0 && byTag.length === 0) {
      return NO_RESOLUTION
    }

    // A name outranks a tag at every segment, not only the last.
    return {
      swap: nameLeaf ?? tagLeaf,
      inherited: byName.length + byTag.length === 0 ? EMPTY_OVERRIDES : [...byTag, ...byName],
    }
  }

  private getActiveOverrides(scopedParent: Component | undefined): readonly IComponentOverride[] {
    if (!scopedParent) {
      return EMPTY_OVERRIDES
    }

    const own = scopedParent.usage.overrides ?? EMPTY_OVERRIDES
    const inherited = scopedParent["_inherited"]

    if (own.length === 0) {
      return inherited
    }

    if (inherited.length === 0) {
      return own
    }

    let active = activeOverrides.get(scopedParent)

    if (active?.own !== own || active.inherited !== inherited) {
      active = { own, inherited, all: [...own, ...inherited] }
      activeOverrides.set(scopedParent, active)
    }

    return active.all
  }

  // A usage built before in the run and dimension, with no override in scope, is
  // built from its plan; any other resolves its definition, loading it if need be.
  private buildComponent(
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<Component> {
    const run = this.runOf(parent)

    this.ensureRun(run, usage.tag)

    const fqComponentName = this.computeNewFQComponentName(usage, parent, scopedParent)
    const dimensionKey = this.dimensions.currentKey
    const scopeSeen = this.readScopeRevision(scopedParent)
    const resolution = this.resolveScopeOverrides(usage, scopedParent)
    const plan = resolution === NO_RESOLUTION ? this.plans.get(usage) : undefined

    if (plan && plan.run === run && plan.dimensionKey === dimensionKey) {
      return this.createAndBuild(
        plan.definition,
        plan.ctor,
        usage,
        fqComponentName,
        parent,
        scopedParent,
        platformParent,
        run,
        resolution,
        dimensionKey,
        scopeSeen,
      )
    }

    const definition = this.resolveDefinition(usage, resolution.swap, scopedParent)

    if (isThenable(definition)) {
      return definition.then((resolved) =>
        this.buildFrom(
          resolved,
          usage,
          fqComponentName,
          parent,
          scopedParent,
          platformParent,
          run,
          resolution,
          dimensionKey,
          scopeSeen,
        ),
      )
    }

    return this.buildFrom(
      definition,
      usage,
      fqComponentName,
      parent,
      scopedParent,
      platformParent,
      run,
      resolution,
      dimensionKey,
      scopeSeen,
    )
  }

  private buildFrom(
    definition: IComponentDefinition | undefined,
    usage: IComponentUsage,
    fqComponentName: FQComponentName,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
    run: number,
    resolution: OverrideResolution,
    dimensionKey: string,
    scopeSeen: number,
  ): MaybePromise<Component> {
    this.ensureRun(run, usage.tag)

    if (!definition) {
      throw new HeleonixError(Errors.unknownComponent, usage.tag)
    }

    const ctor = this.findConstructor(definition)

    if (
      resolution === NO_RESOLUTION &&
      dimensionKey === this.dimensions.currentKey &&
      definition === this.loader?.findLoadedDefinition(usage.tag)
    ) {
      this.plans.set(usage, { run, dimensionKey, definition, ctor })
    }

    return this.createAndBuild(
      definition,
      ctor,
      usage,
      fqComponentName,
      parent,
      scopedParent,
      platformParent,
      run,
      resolution,
      dimensionKey,
      scopeSeen,
    )
  }

  // An instance that fails to build, or that a stop overtakes, is still
  // unmounted and belongs to no one, so it is destroyed here, releasing
  // whatever it bound and listened to before the failure.
  private createAndBuild(
    definition: IComponentDefinition,
    ctor: ComponentConstructor,
    usage: IComponentUsage,
    fqComponentName: FQComponentName,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
    run: number,
    resolution: OverrideResolution,
    dimensionKey: string,
    scopeSeen: number,
  ): MaybePromise<Component> {
    this.styles?.preload(definition.tag)

    const instance = new ctor(this.context())

    if (usage.name === undefined && instance instanceof PlatformComponent) {
      instance["_isDirect"] = this.isUnobserved(definition.tag, usage, scopedParent)
    }

    instance["_run"] = run
    instance["_inherited"] = resolution.inherited
    instance["_dimensionKey"] = dimensionKey
    instance["_scopeSeen"] = scopeSeen

    let built: MaybePromise<Component>

    try {
      const own = instance.build(fqComponentName, definition, usage, parent, scopedParent, platformParent)

      built = isThenable(own)
        ? own.then(() => this.styleBuilt(instance, usage, run))
        : this.styleBuilt(instance, usage, run)
    } catch (e) {
      this.destroy(instance)

      throw e
    }

    if (isThenable(built)) {
      return built.then(undefined, (e: unknown) => {
        this.destroy(instance)

        throw e
      })
    }

    return built
  }

  private styleBuilt(instance: Component, usage: IComponentUsage, run: number): MaybePromise<Component> {
    this.ensureRun(run, usage.tag)

    this.followers.attachBuilt(instance)

    const styled = this.styles?.apply(instance)

    if (isThenable(styled)) {
      return styled.then(() => {
        this.ensureRun(run, usage.tag)

        return this.mount(instance)
      })
    }

    return this.mount(instance)
  }

  private mount(instance: Component): Component {
    instance.mount()

    return instance
  }

  private resolveDefinition(
    usage: IComponentUsage,
    swap: IComponentOverride | undefined,
    scopedParent: Component | undefined,
  ): MaybePromise<IComponentDefinition | undefined> {
    if (!swap) {
      return this.loadDefinition(usage.tag)
    }

    if (swap.binding) {
      return this.resolveBoundOverride(swap, scopedParent)
    }

    const dimension = this.dimensions.current
    const known = this.swapped.get(swap)

    if (known?.tag === usage.tag && known.dimension === dimension) {
      return known
    }

    const definition: IComponentDefinition = swap.children
      ? { tag: usage.tag, dimension, children: swap.children }
      : { tag: usage.tag, dimension }

    this.swapped.set(swap, definition)

    return definition
  }

  // At hand once loaded for the current dimension.
  private loadDefinition(tag: string): MaybePromise<IComponentDefinition | undefined> {
    const loaded = this.loader?.findLoadedDefinition(tag)

    return loaded === undefined ? this.loader?.loadDefinition(tag) : (loaded ?? undefined)
  }

  private async resolveBoundOverride(
    swap: IComponentOverride,
    scopedParent: Component | undefined,
  ): Promise<IComponentDefinition> {
    const name = await this.resolveOverrideName(swap, scopedParent)
    const definition = name ? await this.loadDefinition(name) : undefined

    if (!definition) {
      throw new HeleonixError(Errors.invalidOverrideComponent, name ?? "", swap.target)
    }

    return definition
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

  private findConstructor(definition: IComponentDefinition): ComponentConstructor {
    const typeName = definition.type ?? DEFAULT_COMPONENT_TYPE

    const ctor = this.componentCtors.get(typeName)

    if (!ctor) {
      throw new HeleonixError(Errors.componentCreation, typeName)
    }

    return ctor
  }

  // A named usage is reached through the templates defining it, so its name
  // extends the scope's, whatever unnamed elements stand in between; an unnamed
  // one is reached by nothing, so a counter keeps it apart under its parent.
  private computeNewFQComponentName(
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
  ): FQComponentName {
    if (usage.name !== undefined) {
      return joinFQComponentName(scopedParent?.fqName, usage.name)
    }

    return joinFQComponentName(parent?.fqName, `${this.anonymousComponentCounter++}`)
  }
}
