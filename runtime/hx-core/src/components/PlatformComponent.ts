import { Component } from "./Component"
import type {
  IBindingExpression,
  IComponentDefinition,
  IComponentProperty,
  IComponentUsage,
} from "@heleonix/hx-language"
import { joinFQComponentName } from "@heleonix/hx-language"
import type { MaybePromise } from "../common/MaybePromise"
import { isThenable } from "../common/isThenable"
import { thenMaybe } from "../common/thenMaybe"
import { reconcileBindings } from "./reconcileBindings"
import type { IStaticTemplate } from "./IStaticTemplate"
import type { IStaticHole } from "./IStaticHole"
import type { IStaticProperty } from "./IStaticProperty"
import { formatContent } from "./formatContent"
import type { NodeWatcher } from "../state/NodeWatcher"
import type { StateHandle } from "../state/StateHandle"
import { StateAccess } from "../state/StateAccess"
import type { UsagePlan } from "./UsagePlan"
import { readUsagePlan } from "./readUsagePlan"
import { readDirectValue } from "./readDirectValue"
import { Binder } from "../bindings/Binder"
import { DirectBinding } from "../bindings/DirectBinding"

const NO_NAMES: readonly string[] = Object.freeze([])

const NO_LITERALS: readonly IStaticProperty[] = Object.freeze([])

// A hole showing a value of state as it is - no converter, no named node owning
// it - reads that value straight from where it is.
function isPlainHole(hole: IStaticHole): boolean {
  return hole.owner === undefined && isPlainBinding(hole.binding)
}

// A binding showing a value of state as it is.
function isPlainBinding(binding: IBindingExpression): boolean {
  return binding.type === "state" && !binding.converters?.length && binding.value !== ""
}

// A hole of no named node reading no state - a dictionary or config entry - is
// written as its value, which changes with the dimension alone, and resolved
// again as the element updates; one reading state is bound as any other.
function isConstantCandidate(hole: IStaticHole): boolean {
  return hole.owner === undefined && hole.binding.type !== "state"
}

// A hole is written through a path of the element's own, named so that no
// property of it is.
const HOLE_MARKER = "#"

const holeNames: string[] = []

function readHoleName(index: number): string {
  return (holeNames[index] ??= `${HOLE_MARKER}${index}`)
}

// Tells its element which of the nodes it watches changed.
class ElementWatcher implements NodeWatcher {
  public constructor(private readonly element: PlatformComponent) {}

  public applyNodeChange(node: StateHandle, newValue: unknown): void {
    this.element["applyStateChange"](node, newValue)
  }
}

export abstract class PlatformComponent extends Component {
  // The properties it watches, and where each is watched.
  private watchedNames: readonly string[] | undefined

  private watchedHandles: StateHandle[] | undefined

  // Created once something is watched: most elements watch nothing.
  private watcher: ElementWatcher | undefined

  // The static content it renders in place of its children, when it does.
  private template: IStaticTemplate | undefined

  // Where each hole is watched, by hole: a named node's property, the value of
  // state a hole shows as it is, or the binding writing it straight to its node;
  // none for a hole written as its value, and none at all while every hole is.
  private holeHandles: (StateHandle | DirectBinding | undefined)[] | undefined

  // Whether its bound properties are written straight to it, nothing but it
  // reading them: unnamed, its tag unstyled and no handler of changes following
  // it, as the manager building it knows - until one starts to.
  private _isDirect = false

  // Its bound properties written straight to it, by property: the value of state
  // one shows as it is, or the binding resolving it.
  private directs: (StateHandle | DirectBinding | undefined)[] | undefined

  private directNames: readonly string[] | undefined

  protected override get ownHost(): PlatformComponent {
    return this
  }

  public override build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    return thenMaybe(super.build(fqName, definition, usage, parent, scopedParent, platformParent), () => {
      const plan = readUsagePlan(usage)
      const template = this.context.components.findStaticTemplate(this, usage)
      const literals = plan.literals
      const isWhole =
        this.renderOwn?.(literals === undefined ? undefined : template, literals ?? NO_LITERALS) === true &&
        template !== undefined

      if (isWhole) {
        this.template = template
      } else {
        this.applyDirect(plan, undefined)
      }

      const attach = (): MaybePromise<void> =>
        isWhole ? this.bindHoles(template) : this.attachContent(usage, false, template)

      if (this._isDirect && !StateAccess.canAlias(this.context)) {
        this._isDirect = false
      }

      if (this._isDirect) {
        return thenMaybe(this.bindDirects(plan), attach)
      }

      this.watchProperties(plan)

      return thenMaybe(this.applyBindings(plan.bound), attach)
    })
  }

  public override update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): MaybePromise<void> {
    const oldPlan = readUsagePlan(this.usage)
    const plan = readUsagePlan(newUsage)

    if (this._isDirect) {
      const direct = newUsage === this.usage ? this.refreshDirects(plan) : this.rebindDirects(plan)

      return thenMaybe(direct, () => {
        this.applyDirect(plan, oldPlan)

        return thenMaybe(this.updateContent(newUsage), () => super.update(newDefinition, newUsage))
      })
    }

    this.watchProperties(plan)

    const bound = reconcileBindings(
      oldPlan.bound,
      plan.bound,
      (property) => this.applyBinding(property),
      (property) => this.removeBinding(property),
      (property) => this.refreshBinding(property),
    )

    return thenMaybe(bound, () => {
      this.applyDirect(plan, oldPlan)

      return thenMaybe(this.updateContent(newUsage), () => super.update(newDefinition, newUsage))
    })
  }

  public override destroy(): void {
    if (this._isDirect) {
      this.unbindDirects()
    } else {
      for (const property of readUsagePlan(this.usage).bound) {
        this.removeBinding(property)
      }
    }

    if (this.template) {
      this.unbindHoles(this.template)

      this.template = undefined
    }

    for (const handle of this.watchedHandles ?? []) {
      StateAccess.unwatch(this.context.state, handle, this.watcher!)
    }

    this.watchedNames = undefined
    this.watchedHandles = undefined
    this.watcher = undefined

    super.destroy()
  }

  // Creates what it renders of its own as it is built: given static content, a
  // platform may create it with it - its own literals written, which are then
  // written no more - and return true, the content then only bound; otherwise it
  // creates its own alone, and the content is rendered as usual. One creating
  // nothing of its own as it is built leaves this out.
  protected renderOwn?(template: IStaticTemplate | undefined, literals: readonly IStaticProperty[]): boolean

  // A platform rendering static content in place of children renders its nodes
  // and literals at once - while unrendered right away, once rendered in the
  // commit phase with every other write - and writes each hole as its binding
  // does. A platform that cannot leaves these out, and the children are components.
  protected renderStatic?(template: IStaticTemplate, isRendered: boolean): boolean

  protected writeStatic?(hole: number, value: unknown): void

  // Removes the static content, in the commit phase.
  protected clearStatic?(): void

  // Renders components in place of the static content it renders, once a handler
  // follows controls among it, which static content renders none of.
  private async dissolveStatic(): Promise<void> {
    if (this.template && !this.isDestroyed) {
      await this.updateContent(this.usage)
    }
  }

  private attachContent(
    usage: IComponentUsage,
    isRendered: boolean,
    template = this.context.components.findStaticTemplate(this, usage),
  ): MaybePromise<void> {
    if (template && this.renderStatic?.(template, isRendered)) {
      this.template = template

      return this.bindHoles(template)
    }

    return this.attachChildren(usage.children, this, this.scopedParent, this)
  }

  // What renders the same children keeps rendering them: a template its content,
  // its holes following a dimension switch, and components themselves.
  private updateContent(newUsage: IComponentUsage): MaybePromise<void> {
    const current = this.template
    const template = this.context.components.findStaticTemplate(this, newUsage)

    if (!current && this.children.length > 0 && newUsage.children === this.usage.children) {
      return this.reconcileChildren(newUsage.children, this, this.scopedParent, this)
    }

    if (current && template === current) {
      return this.refreshHoles(current, 0)
    }

    if (current) {
      this.unbindHoles(current)
      this.clearStatic?.()

      this.template = undefined
    }

    // Children giving way to static content leave first, and are attached anew
    // when it gives way to them.
    const left = template ? this.reconcileChildren(undefined, this, this.scopedParent, this) : undefined

    return thenMaybe(left, () =>
      this.children.length === 0
        ? this.attachContent(newUsage, true)
        : this.reconcileChildren(newUsage.children, this, this.scopedParent, this),
    )
  }

  // One hole after another, each waited for only when it is not done at once.
  private refreshHoles(template: IStaticTemplate, start: number): MaybePromise<void> {
    for (let hole = start; hole < template.holes.length; hole++) {
      if (isPlainHole(template.holes[hole])) {
        continue
      }

      const handle = this.holeHandles?.[hole]
      const work =
        handle === undefined
          ? this.bindHole(template, hole, this.scopedParent)
          : handle instanceof DirectBinding
            ? this.refreshDirect(handle, () => this.bindHole(template, hole, this.scopedParent))
            : StateAccess.rebind(this.context, handle, template.holes[hole].binding, this.scopedParent)

      if (isThenable(work)) {
        return work.then(() => this.refreshHoles(template, hole + 1))
      }
    }
  }

  // A hole of a named node is that node's property, at its path - the node named
  // in its scope, as the named control it stands for; a hole showing a value of
  // state as it is, that value's path; any other the element's own.
  private openHole(hole: IStaticHole, index: number, scope: Component | undefined): StateHandle {
    const state = this.context.state

    if (isPlainHole(hole)) {
      return StateAccess.open(state, scope, hole.binding.value)
    }

    if (hole.owner === undefined) {
      return StateAccess.open(state, this, readHoleName(index))
    }

    return StateAccess.open(state, joinFQComponentName(scope?.fqName ?? "", hole.owner), hole.property!)
  }

  // One showing a value of state as it is needs no binding, only that value.
  private bindHoles(template: IStaticTemplate): MaybePromise<void> {
    const state = this.context.state
    const scope = this.scopedParent
    const holes = template.holes
    let chain: MaybePromise<void> = undefined

    this.holeHandles = undefined

    for (let index = 0; index < holes.length; index++) {
      const hole = holes[index]

      if (isPlainHole(hole)) {
        const handle = this.watchHole(hole, index, scope)
        const value = StateAccess.readHandle(state, handle)

        if (value !== undefined) {
          this.writeHole(template, index, value)
        }

        continue
      }

      chain = isThenable(chain)
        ? chain.then(() => this.bindHole(template, index, scope))
        : this.bindHole(template, index, scope)
    }

    return chain
  }

  private bindHole(template: IStaticTemplate, index: number, scope: Component | undefined): MaybePromise<void> {
    if (this.isDestroyed || this.template !== template) {
      return
    }

    const hole = template.holes[index]

    if (!isConstantCandidate(hole)) {
      return this.bindStateHole(hole, index, scope)
    }

    return thenMaybe(StateAccess.resolveConstant(this.context, hole.binding, scope), (value) => {
      if (this.isDestroyed || this.template !== template) {
        return
      }

      if (value === Binder.VARYING) {
        return this.bindStateHole(hole, index, scope)
      }

      if (value !== undefined) {
        this.writeHole(template, index, value)
      }
    })
  }

  // Watched before it is bound, so its first value is written too; one of no
  // named node, which nothing else reads, is written straight to its node.
  private bindStateHole(hole: IStaticHole, index: number, scope: Component | undefined): MaybePromise<void> {
    if (hole.owner === undefined && StateAccess.canAlias(this.context)) {
      const direct = this.createDirect(-index - 1, hole.binding, scope)

      ;(this.holeHandles ??= new Array<StateHandle | DirectBinding | undefined>(this.template!.holes.length))[index] =
        direct

      return (this.context.binder as Binder).bindDirect(direct)
    }

    return StateAccess.bind(this.context, this.watchHole(hole, index, scope), hole.binding, scope)
  }

  private watchHole(hole: IStaticHole, index: number, scope: Component | undefined): StateHandle {
    const handle = this.openHole(hole, index, scope)

    ;(this.holeHandles ??= new Array<StateHandle | undefined>(this.template!.holes.length))[index] = handle
    StateAccess.watch(this.context.state, handle, this.readWatcher())

    return handle
  }

  private unbindHoles(template: IStaticTemplate): void {
    const scope = this.scopedParent
    const handles = this.holeHandles ?? []

    for (let hole = 0; hole < handles.length; hole++) {
      const handle = handles[hole]

      if (handle === undefined) {
        continue
      }

      if (handle instanceof DirectBinding) {
        ;(this.context.binder as Binder).unbindDirect(handle)

        continue
      }

      StateAccess.unwatch(this.context.state, handle, this.watcher!)

      if (!isPlainHole(template.holes[hole])) {
        StateAccess.unbind(this.context, handle, scope)
      }
    }

    this.holeHandles = undefined
  }

  // An unnamed element's literal is its own, never addressed or watched from
  // outside, so it goes straight to the platform, kept nowhere else.
  private applyDirect(plan: UsagePlan, oldPlan: UsagePlan | undefined): void {
    const direct = plan.direct

    for (let i = 0; i < direct.length; i++) {
      const property = direct[i]
      const old = oldPlan?.direct.find((candidate) => candidate.name === property.name)

      if (!old || old.value !== property.value) {
        this.setProperty(property.name, readDirectValue(plan, i))
      }
    }
  }

  // Watched before binding, so the binder's first write reaches the host. A
  // property an enclosing usage sets was written before this component existed,
  // so its current value is pushed once it is first watched.
  private watchProperties(plan: UsagePlan): void {
    const state = this.context.state
    const addressed =
      this.usage.name === undefined ? NO_NAMES : this.context.components.collectAddressedProperties(this)
    const oldNames = this.watchedNames
    const oldHandles = this.watchedHandles
    let names = plan.boundNames

    if (addressed.length > 0) {
      const merged = [...names]

      for (const name of addressed) {
        if (!merged.includes(name)) {
          merged.push(name)
        }
      }

      names = merged
    }

    if (names === oldNames) {
      return
    }

    for (let i = 0; oldNames && i < oldNames.length; i++) {
      if (!names.includes(oldNames[i])) {
        StateAccess.unwatch(state, oldHandles![i], this.watcher!)
      }
    }

    if (names.length === 0) {
      this.watchedNames = undefined
      this.watchedHandles = undefined

      return
    }

    const handles = new Array<StateHandle>(names.length)

    for (let i = 0; i < names.length; i++) {
      const name = names[i]
      const old = oldNames ? oldNames.indexOf(name) : -1

      if (old >= 0) {
        handles[i] = oldHandles![old]

        continue
      }

      const handle = StateAccess.open(state, this, name)

      StateAccess.watch(state, handle, this.readWatcher())
      handles[i] = handle

      const value = addressed.includes(name) ? StateAccess.readHandle(state, handle) : undefined

      if (value !== undefined) {
        this.setProperty(name, value)
      }
    }

    this.watchedNames = names
    this.watchedHandles = handles
  }

  // A property it watches is reached where it is watched.
  private openProperty(name: string): StateHandle {
    const index = this.watchedNames ? this.watchedNames.indexOf(name) : -1

    return index >= 0 ? this.watchedHandles![index] : StateAccess.open(this.context.state, this, name)
  }

  private applyBindings(properties: readonly IComponentProperty[]): MaybePromise<void> {
    let chain: MaybePromise<void> = undefined

    for (const property of properties) {
      chain = isThenable(chain) ? chain.then(() => this.applyBinding(property)) : this.applyBinding(property)
    }

    return chain
  }

  private applyBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return StateAccess.bind(this.context, this.openProperty(property.name), property, this.scopedParent)
  }

  private removeBinding(property: IComponentProperty): void {
    const index = this.watchedNames ? this.watchedNames.indexOf(property.name) : -1
    const handle = index >= 0 ? this.watchedHandles![index] : StateAccess.find(this.context.state, this, property.name)

    if (handle !== undefined) {
      StateAccess.unbind(this.context, handle, this.scopedParent)
    }
  }

  // Re-resolves a surviving binding on a dimension switch. The watch stays put;
  // the binder's rewrite flows the new value through it.
  private refreshBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return StateAccess.rebind(this.context, this.openProperty(property.name), property, this.scopedParent)
  }

  private readWatcher(): ElementWatcher {
    return (this.watcher ??= new ElementWatcher(this))
  }

  // Several holes and properties may show one value, each written.
  private applyStateChange(handle: StateHandle, newValue: unknown): void {
    const template = this.template
    const holes = this.holeHandles
    const directs = this.directs
    let isShown = false

    if (template && holes) {
      for (let hole = 0; hole < holes.length; hole++) {
        if (holes[hole] === handle) {
          isShown = true

          this.writeHole(template, hole, newValue)
        }
      }
    }

    if (directs) {
      for (let i = 0; i < directs.length; i++) {
        if (directs[i] === handle) {
          isShown = true

          this.setProperty(this.directNames![i], newValue)
        }
      }
    }

    if (isShown) {
      return
    }

    const handles = this.watchedHandles

    for (let i = 0; handles && i < handles.length; i++) {
      if (handles[i] === handle) {
        this.setProperty(this.watchedNames![i], newValue)

        return
      }
    }
  }

  // Bound one after another, each waited for only when it is not done at once.
  private bindDirects(plan: UsagePlan): MaybePromise<void> {
    const bound = plan.bound

    if (bound.length === 0) {
      return
    }

    this.directs = new Array<StateHandle | DirectBinding | undefined>(bound.length)
    this.directNames = plan.boundNames

    let chain: MaybePromise<void> = undefined

    for (let i = 0; i < bound.length; i++) {
      chain = isThenable(chain) ? chain.then(() => this.bindDirect(bound[i], i)) : this.bindDirect(bound[i], i)
    }

    return chain
  }

  // One showing a value of state as it is needs no binding, only that value.
  private bindDirect(property: IComponentProperty, index: number): MaybePromise<void> {
    const directs = this.directs

    if (this.isDestroyed || !this._isDirect || directs === undefined) {
      return
    }

    const scope = this.scopedParent

    if (isPlainBinding(property)) {
      const state = this.context.state
      const handle = StateAccess.open(state, scope, property.value)

      directs[index] = handle
      StateAccess.watch(state, handle, this.readWatcher())

      const value = StateAccess.readHandle(state, handle)

      if (value !== undefined) {
        this.setProperty(property.name, value)
      }

      return
    }

    const direct = this.createDirect(index, property, scope)

    directs[index] = direct

    return (this.context.binder as Binder).bindDirect(direct)
  }

  private rebindDirects(plan: UsagePlan): MaybePromise<void> {
    this.unbindDirects()

    return this.bindDirects(plan)
  }

  // On a dimension switch, what resolves differently in it is bound anew.
  private refreshDirects(plan: UsagePlan): MaybePromise<void> {
    const directs = this.directs
    let chain: MaybePromise<void> = undefined

    for (let i = 0; directs && i < directs.length; i++) {
      const direct = directs[i]

      if (direct instanceof DirectBinding) {
        const work = this.refreshDirect(direct, () => this.bindDirect(plan.bound[i], i))

        chain = isThenable(chain) ? chain.then(() => work) : work
      }
    }

    return chain
  }

  private refreshDirect(direct: DirectBinding, bind: () => MaybePromise<void>): MaybePromise<void> {
    const binder = this.context.binder as Binder

    if (!binder.isDimensionSensitive(direct.binding)) {
      return
    }

    binder.unbindDirect(direct)

    return bind()
  }

  private unbindDirects(): void {
    const directs = this.directs

    this.directs = undefined
    this.directNames = undefined

    for (let i = 0; directs && i < directs.length; i++) {
      const direct = directs[i]

      if (direct instanceof DirectBinding) {
        ;(this.context.binder as Binder).unbindDirect(direct)
      } else if (direct !== undefined) {
        StateAccess.unwatch(this.context.state, direct, this.watcher!)
      }
    }
  }

  // A hole is given a slot below zero, a property its own index.
  private createDirect(slot: number, binding: IBindingExpression, scope: Component | undefined): DirectBinding {
    return new DirectBinding(
      this.context.binder as Binder,
      this,
      slot,
      binding,
      scope?.fqName ?? "",
      scope && StateAccess.findRoot(this.context.state, scope),
    )
  }

  // What a binding written straight to it resolved: a property's value, or a hole's.
  private writeDirect(slot: number, value: unknown): void {
    if (slot >= 0) {
      const names = this.directNames

      if (names !== undefined) {
        this.setProperty(names[slot], value)
      }

      return
    }

    const template = this.template

    if (template) {
      this.writeHole(template, -slot - 1, value)
    }
  }

  // A handler follows its properties from now on, reading them in state: each is
  // bound there rather than straight to it.
  private exposeProperties(): void {
    if (!this._isDirect) {
      return
    }

    this._isDirect = false

    if (this.isDestroyed) {
      return
    }

    const plan = readUsagePlan(this.usage)

    this.unbindDirects()
    this.watchProperties(plan)

    void this.applyBindings(plan.bound)
  }

  private writeHole(template: IStaticTemplate, hole: number, value: unknown): void {
    this.writeStatic?.(hole, template.holes[hole].isText ? formatContent(value) : value)
  }

  public abstract override mount(anchor?: PlatformComponent): void

  public abstract setProperty(property: string, value: unknown): void

  public abstract setContent(text: string): void
}
