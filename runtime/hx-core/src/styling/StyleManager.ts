import {
  CONTROL_WILDCARD,
  EXPRESSION_PATTERN,
  extractParameters,
  joinFQPropertyName,
  mapStyleValueSources,
  mapTimelineNames,
  parseBindingExpression,
  parseRuleKey,
  resolveThemeTokenNode,
  SCOPE_QUALIFIER,
} from "@heleonix/hx-language"
import type {
  FQPropertyName,
  IBindingExpression,
  IQualifierUsage,
  IStyleDeclarations,
  IStyleDefinition,
  IThemeDefinition,
  IThemeTokenGroup,
} from "@heleonix/hx-language"
import { Component } from "../components/Component"
import { Children } from "../components/Children"
import { PlatformComponent } from "../components/PlatformComponent"
import type { BindingEvaluator } from "../bindings/BindingEvaluator"
import type { IState } from "../state/IState"
import type { StateChangedHandler } from "../state/StateChangedHandler"
import type { StateEmittedHandler } from "../state/StateEmittedHandler"
import type { IBindingScope } from "./qualifiers/IBindingScope"
import type { IStyleDriver } from "../platform/IStyleDriver"
import type { IStyleEffect } from "../platform/IStyleEffect"
import type { IStyleVariable } from "../platform/IStyleVariable"
import type { QualifierProvider } from "./qualifiers/QualifierProvider"
import { StyleDefinitionLoader } from "./StyleDefinitionLoader"
import type { StyleCondition } from "./StyleCondition"
import type { StyleQualifier } from "./qualifiers/StyleQualifier"
import type { IStyleRule } from "../platform/IStyleRule"
import { createStyleId } from "./createStyleId"
import { resolveThemedStyle } from "./resolveThemedStyle"
import type { ThemeManager } from "../theming/ThemeManager"
import { createThemeVariableId } from "../theming/createThemeVariableId"
import type { IClearable } from "../common/IClearable"
import type { IDisposable } from "../common/IDisposable"
import type { MaybePromise } from "../common/MaybePromise"
import { isThenable } from "../common/isThenable"
import { thenMaybe } from "../common/thenMaybe"

const SCOPE_PATH_SEPARATOR = "."

const NONE: readonly never[] = []

// The last segments of a definition's scope paths by how many levels below its
// component they reach; a path through a slot reaches content of any level.
interface ScopeEnds {
  byDepth: Map<number, Set<string>>
  anyDepth: Set<string>
}

function hasEnd(found: ReadonlySet<string> | undefined, ends: ReadonlySet<string>): boolean {
  if (!found) {
    return false
  }

  if (found.has(CONTROL_WILDCARD)) {
    return true
  }

  for (const end of found) {
    if (ends.has(end)) {
      return true
    }
  }

  return false
}

// What a segment of a scope path matches a control by: its name, a component's
// tag or a class it derives from - is-a - and `*`.
function collectSegmentNames(component: Component): Set<string> {
  const names = new Set<string>([CONTROL_WILDCARD, component.usage.tag])

  if (typeof component.usage.name === "string") {
    names.add(component.usage.name)
  }

  for (
    let type = Object.getPrototypeOf(component) as { constructor?: unknown } | null;
    type !== null && type !== Component.prototype;
    type = Object.getPrototypeOf(type) as { constructor?: unknown } | null
  ) {
    const constructor = type.constructor as { hxName?: unknown } | undefined

    if (constructor && Object.hasOwn(constructor, "hxName") && typeof constructor.hxName === "string") {
      names.add(constructor.hxName)
    }
  }

  return names
}

// A rule key as a style applies it: its qualifiers, and the segments of its
// scope path apart - `undefined` for a rule of the component itself.
interface RuleKey {
  qualified: readonly IQualifierUsage[]
  scope: readonly string[] | undefined
}

// The components of a scope's template standing anywhere below a node, by each
// name a segment matches them by, in the order they stand.
type ScopeLevel = Map<string, Component[]>

interface AppliedRule {
  id: string | undefined
  effects: readonly IStyleEffect[]
}

interface VariableBinding {
  variable: IStyleVariable
  binding: IBindingExpression
  // Whether its value changes with the dimension: a dictionary or config source.
  refreshes: boolean
}

interface QualifierAttachment {
  qualifier: StyleQualifier
  usage: IQualifierUsage
}

// A rule as every component its style applies to applies it. A rule whose
// conditions read no source is composed once, under its id.
interface RulePlan extends IStyleRule {
  scope: readonly string[] | undefined
  isFixed: boolean
  sources: readonly IBindingExpression[]
  // Whether its conditions change with the dimension: a dictionary or config source.
  refreshes: boolean
  attachments: readonly QualifierAttachment[]
  variables: readonly VariableBinding[]
}

// What applying a style does alike for each component it applies to, worked out
// once per definition.
interface StylePlan {
  // Whether the style has a `@hx-style(for: ...)` rule, so a newly built
  // descendant can trigger the component to re-resolve its scope and pick it up.
  scoped: boolean
  keyframes: readonly { id: string; frames: Record<string, IStyleDeclarations> }[]
  timelineVariables: readonly VariableBinding[]
  rules: readonly RulePlan[]
  // Whether a qualifier attaches with an argument changing with the dimension, so
  // the style applies anew on a switch rather than refreshing what changes.
  isDimensionBound: boolean
}

// A component's own fixed rules are known from its plan - those before the rule
// it reached - and so are its timelines, as many as it inserted; any other rule
// it applied is kept with the effects it reached.
interface Applied {
  plan: StylePlan
  own: IStyleEffect
  reached: number
  keyframes: number
  rules: AppliedRule[]
  variables: { effect: IStyleEffect; variable: IStyleVariable }[]
  disposers: (() => void)[]
  // What re-resolves the rules and variables changing with the dimension.
  refreshers: (() => MaybePromise<void>)[] | undefined
}

export class StyleManager implements IClearable {
  private readonly refs = new Map<string, number>()

  private readonly applied = new Map<Component, Applied>()

  // Every component handed to `apply` and not yet removed, styled or not, so a
  // style that loads after its component was removed is dropped.
  private readonly components = new Set<Component>()

  private readonly loads = new WeakMap<Component, Promise<IStyleDefinition | undefined>>()

  private readonly scopeEnds = new WeakMap<IStyleDefinition, ScopeEnds>()

  private readonly ruleKeys = new Map<string, RuleKey>()

  private readonly plans = new WeakMap<IStyleDefinition, StylePlan>()

  private readonly themed = new WeakMap<IStyleDefinition, { theme: IThemeDefinition; definition: IStyleDefinition }>()

  public constructor(
    // A thunk, not the driver itself: a runtime rebuilds its style driver on
    // every start (the web discards its sheet on stop), so the driver must be
    // resolved per use rather than captured once at composition time.
    private readonly driver: () => IStyleDriver,
    private readonly loader: StyleDefinitionLoader,
    private readonly themes: ThemeManager,
    private readonly state: IState,
    private readonly evaluator: BindingEvaluator,
    private readonly qualifiers: QualifierProvider,
  ) {}

  public apply(component: Component): MaybePromise<void> {
    this.components.add(component)

    return thenMaybe(this.applyOwn(component), () => this.applyScoped(component.parent))
  }

  // A style resolves its roots and scope paths when it applies, so once a
  // component changes its own children it is re-applied for every applied
  // component the children now root (up to the first host) or a scope reaches.
  public async restyle(component: Component): Promise<void> {
    let isRooted = true

    for (let node: Component | undefined = component; node; node = node.parent) {
      isRooted &&= !(node instanceof PlatformComponent)

      const record = this.applied.get(node)

      if (record && (isRooted || record.plan.scoped)) {
        await this.applyOwn(node)
      }
    }
  }

  // A component updated with the children it had - a dimension switch - keeps a
  // style resolving to the one it applied, re-resolving what of it changes with
  // the dimension; any other style applies anew.
  public refresh(component: Component): MaybePromise<void> {
    this.components.add(component)

    return this.applyOwn(component, true)
  }

  public async applyDefinition(component: Component, definition: IStyleDefinition): Promise<void> {
    await this.applyPlan(component, this.readPlan(definition))
  }

  public clear(): void {
    for (const component of [...this.applied.keys()]) {
      this.removeApplied(component)
    }

    this.components.clear()
    this.refs.clear()
  }

  public remove(component: Component): void {
    this.components.delete(component)

    this.removeApplied(component)
  }

  // Starts loading a tag's style as its component starts building, so what
  // its descendants ask of it is known by the time they ask again - a style
  // applies only once the component is built, everything inside it first. A
  // failure surfaces when the style is applied.
  public preload(tag: string): void {
    if (this.loader.findLoadedDefinition(tag) === undefined) {
      this.loader.loadDefinition(tag).catch(() => undefined)
    }
  }

  // Whether components of a tag are known to have no style for the current
  // dimension: `undefined` until one of them was styled.
  public isUnstyled(tag: string): boolean | undefined {
    const loaded = this.loader.findLoadedDefinition(tag)

    return loaded === undefined ? undefined : loaded === null
  }

  // Whether a style of a template, or of one it stands in, may scope a rule to a
  // control standing in it: a path as many levels long as the template stands
  // below the style's component, ending in one of the names or tags given, or in
  // `*` - `undefined` until each of theirs is known.
  public isLevelTargeted(scope: Component | undefined, ends: ReadonlySet<string>): boolean | undefined {
    let depth = 1

    for (let current = scope; current; current = current.scopedParent) {
      const loaded = this.loader.findLoadedDefinition(current.definition.tag)

      if (loaded === undefined) {
        return undefined
      }

      if (loaded !== null) {
        const found = this.collectScopeEnds(loaded)

        if (hasEnd(found.byDepth.get(depth), ends) || hasEnd(found.anyDepth, ends)) {
          return true
        }
      }

      depth++
    }

    return false
  }

  // The rules and timelines applied before are let go of only once the new ones
  // are taken, so those the style keeps never leave the sheet.
  private applyPlan(component: Component, plan: StylePlan): MaybePromise<void> {
    const previous = this.detachApplied(component)

    try {
      return this.applyNewPlan(component, plan)
    } finally {
      if (previous) {
        this.releaseApplied(previous)
      }
    }
  }

  private applyNewPlan(component: Component, plan: StylePlan): MaybePromise<void> {
    const driver = this.driver()
    const own = driver.createEffect(component)
    const record: Applied = {
      plan,
      own,
      reached: 0,
      keyframes: 0,
      rules: [],
      variables: [],
      disposers: [],
      refreshers: undefined,
    }
    let ownEffects: readonly IStyleEffect[] | undefined
    let effects: Map<Component, IStyleEffect> | undefined
    let levels: Map<Component, ScopeLevel> | undefined
    let bindings: IBindingScope | undefined
    let pending: Promise<void>[] | undefined

    this.applied.set(component, record)

    if (driver.insertKeyframes) {
      for (const { id, frames } of plan.keyframes) {
        this.acquireKeyframes(driver, id, frames)
        record.keyframes++
      }
    }

    for (let index = 0; index < plan.rules.length; index++) {
      const rule = plan.rules[index]
      let targetEffects: readonly IStyleEffect[]

      if (rule.scope) {
        const targets = this.resolveScope(component, rule.scope, (levels ??= new Map<Component, ScopeLevel>()))

        if (targets.length === 0) {
          continue
        }

        effects ??= new Map([[component, own]])
        targetEffects = targets.map((target) => this.readEffect(driver, effects!, target))
      } else {
        targetEffects = ownEffects ??= [own]
      }

      if (rule.isFixed) {
        this.acquireRule(driver, rule)

        for (const effect of targetEffects) {
          effect.addClass(rule.id)
        }

        if (rule.scope) {
          record.rules.push({ id: rule.id, effects: targetEffects })
        } else {
          record.reached = index + 1
        }
      } else {
        const work = this.applyRule(
          component,
          record,
          (bindings ??= this.createBindingScope(component)),
          rule,
          targetEffects,
        )

        if (isThenable(work)) {
          ;(pending ??= []).push(work)
        }
      }

      if (rule.attachments.length === 0 && rule.variables.length === 0) {
        continue
      }

      bindings ??= this.createBindingScope(component)

      for (const effect of targetEffects) {
        for (const { qualifier, usage } of rule.attachments) {
          const attached = qualifier.attach!(usage, bindings, effect)

          if (isThenable(attached)) {
            ;(pending ??= []).push(attached.then((disposable) => this.keep(component, record, disposable)))
          } else {
            this.keep(component, record, attached)
          }
        }

        for (const variable of rule.variables) {
          const work = this.bindVariable(component, effect, variable, record, bindings)

          if (isThenable(work)) {
            ;(pending ??= []).push(work)
          }
        }
      }
    }

    for (const variable of plan.timelineVariables) {
      const work = this.bindVariable(
        component,
        own,
        variable,
        record,
        (bindings ??= this.createBindingScope(component)),
      )

      if (isThenable(work)) {
        ;(pending ??= []).push(work)
      }
    }

    return pending && Promise.all(pending).then(() => undefined)
  }

  private readEffect(driver: IStyleDriver, effects: Map<Component, IStyleEffect>, target: Component): IStyleEffect {
    let effect = effects.get(target)

    if (!effect) {
      effect = driver.createEffect(target)
      effects.set(target, effect)
    }

    return effect
  }

  private readPlan(definition: IStyleDefinition): StylePlan {
    let plan = this.plans.get(definition)

    if (!plan) {
      plan = this.createPlan(definition)
      this.plans.set(definition, plan)
    }

    return plan
  }

  private createPlan(definition: IStyleDefinition): StylePlan {
    const keyframeIds = this.createKeyframeIds(definition)
    const timelineVariables = new Map<string, VariableBinding>()
    const keyframes: { id: string; frames: Record<string, IStyleDeclarations> }[] = []
    const rules: RulePlan[] = []
    let scoped = false
    let isDimensionBound = false

    for (const [name, written] of Object.entries(definition.keyframes ?? {})) {
      const frames: Record<string, IStyleDeclarations> = {}

      for (const [stop, declarations] of Object.entries(written)) {
        frames[stop] = [...this.scopeVariables(declarations, timelineVariables)]
      }

      keyframes.push({ id: keyframeIds.get(name)!, frames })
    }

    for (let i = 0; i < definition.rules.length; i += 2) {
      const { qualified, scope } = this.readRuleKey(definition.rules[i] as string)
      const written = definition.rules[i + 1] as IStyleDeclarations
      const conditions =
        qualified.length === 0
          ? NONE
          : qualified.flatMap((usage) => this.qualifiers.get(usage.name)?.build?.(usage) ?? [])
      const variables = new Map<string, VariableBinding>()
      const declarations = this.scopeVariables(
        keyframeIds.size > 0 ? mapTimelineNames(written, (name) => keyframeIds.get(name) ?? name) : written,
        variables,
      )
      const sources = conditions.length === 0 ? NONE : this.collectEnvironmentSources(conditions)
      const isFixed = sources.length === 0
      const reactive = isFixed ? NONE : sources.filter((source) => source.type !== "theme")
      let attachments: QualifierAttachment[] | undefined

      for (const usage of qualified) {
        const qualifier = this.qualifiers.get(usage.name)

        if (qualifier?.attach) {
          ;(attachments ??= []).push({ qualifier, usage })
          isDimensionBound ||= this.isDimensionBound(usage)
        }
      }

      scoped ||= scope !== undefined
      rules.push({
        id: isFixed ? createStyleId(`${JSON.stringify(conditions)} ${JSON.stringify(declarations)}`) : "",
        conditions,
        declarations,
        scope,
        isFixed,
        sources: reactive.length === 0 ? NONE : reactive,
        refreshes: reactive.some((source) => this.evaluator.isDimensionSensitive(source)),
        attachments: attachments ?? NONE,
        variables: variables.size === 0 ? NONE : [...variables.values()],
      })
    }

    return { scoped, keyframes, timelineVariables: [...timelineVariables.values()], rules, isDimensionBound }
  }

  private collectScopeEnds(definition: IStyleDefinition): ScopeEnds {
    let found = this.scopeEnds.get(definition)

    if (!found) {
      found = { byDepth: new Map(), anyDepth: new Set() }

      for (let i = 0; i < definition.rules.length; i += 2) {
        const segments = this.readRuleKey(definition.rules[i] as string).scope

        if (!segments || segments.length === 0) {
          continue
        }

        const end = segments[segments.length - 1]

        if (segments.includes(Children.hxName)) {
          found.anyDepth.add(end)
        } else {
          let ends = found.byDepth.get(segments.length)

          if (!ends) {
            ends = new Set()
            found.byDepth.set(segments.length, ends)
          }

          ends.add(end)
        }
      }

      this.scopeEnds.set(definition, found)
    }

    return found
  }

  private applyScoped(ancestor: Component | undefined): MaybePromise<void> {
    for (; ancestor; ancestor = ancestor.parent) {
      if (this.applied.get(ancestor)?.plan.scoped) {
        const scoped = ancestor

        return thenMaybe(this.applyOwn(scoped), () => this.applyScoped(scoped.parent))
      }
    }
  }

  // Only a component's latest load applies, so a definition that loads slowly
  // for a dimension already switched away from cannot overwrite a newer one. A
  // tag known to have no style is done with at once - most never have one.
  private applyOwn(component: Component, isRefresh = false): MaybePromise<void> {
    if (this.loader.findLoadedDefinition(component.definition.tag) === null) {
      this.loads.delete(component)
      this.removeApplied(component)

      return
    }

    return this.loadOwn(component, isRefresh)
  }

  private loadOwn(component: Component, isRefresh: boolean): MaybePromise<void> {
    const loading = this.resolveDefinition(component.definition.tag)

    if (!isThenable(loading)) {
      this.loads.delete(component)

      return this.applyResolved(component, loading, isRefresh)
    }

    this.loads.set(component, loading)

    return loading.then((definition) =>
      this.components.has(component) && this.loads.get(component) === loading
        ? this.applyResolved(component, definition, isRefresh)
        : undefined,
    )
  }

  private applyResolved(
    component: Component,
    definition: IStyleDefinition | undefined,
    isRefresh: boolean,
  ): MaybePromise<void> {
    if (!definition) {
      this.removeApplied(component)

      return
    }

    const plan = this.readPlan(definition)
    const record = this.applied.get(component)

    return isRefresh && record?.plan === plan && !plan.isDimensionBound
      ? this.refreshApplied(record)
      : this.applyPlan(component, plan)
  }

  private refreshApplied(record: Applied): MaybePromise<void> {
    const refreshers = record.refreshers

    if (!refreshers) {
      return
    }

    let pending: Promise<void>[] | undefined

    for (const refresh of refreshers) {
      const work = refresh()

      if (isThenable(work)) {
        ;(pending ??= []).push(work)
      }
    }

    return pending && Promise.all(pending).then(() => undefined)
  }

  // A style and theme loaded for the dimension resolve at once.
  private resolveDefinition(tag: string): MaybePromise<IStyleDefinition | undefined> {
    const loaded = this.loader.findLoadedDefinition(tag)
    const theme = this.themes.findLoadedTheme()

    if (loaded !== undefined && theme !== undefined) {
      return loaded ? this.applyTheme(loaded, theme ?? undefined) : undefined
    }

    return this.loadDefinition(tag)
  }

  private async loadDefinition(tag: string): Promise<IStyleDefinition | undefined> {
    const definition = await this.loader.loadDefinition(tag)

    return definition ? this.applyTheme(definition, await this.themes.loadTheme()) : undefined
  }

  private applyTheme(definition: IStyleDefinition, theme: IThemeDefinition | undefined): IStyleDefinition {
    if (!theme) {
      return definition
    }

    let themed = this.themed.get(definition)

    if (themed?.theme !== theme) {
      themed = { theme, definition: resolveThemedStyle(definition, theme) }
      this.themed.set(definition, themed)
    }

    return themed.definition
  }

  private removeApplied(component: Component): void {
    const record = this.detachApplied(component)

    if (record) {
      this.releaseApplied(record)
    }
  }

  // Undoes a component's styling on it, keeping hold of its rules and timelines.
  private detachApplied(component: Component): Applied | undefined {
    const record = this.applied.get(component)

    if (!record) {
      return undefined
    }

    for (const dispose of record.disposers) {
      dispose()
    }

    for (let index = 0; index < record.reached; index++) {
      const rule = record.plan.rules[index]

      if (rule.isFixed && !rule.scope) {
        record.own.removeClass(rule.id)
      }
    }

    for (const rule of record.rules) {
      if (rule.id) {
        for (const effect of rule.effects) {
          effect.removeClass(rule.id)
        }
      }
    }

    for (const { effect, variable } of record.variables) {
      effect.removeVariable(variable)
    }

    this.applied.delete(component)

    return record
  }

  private releaseApplied(record: Applied): void {
    for (let index = 0; index < record.reached; index++) {
      const rule = record.plan.rules[index]

      if (rule.isFixed && !rule.scope) {
        this.release(rule.id)
      }
    }

    for (const rule of record.rules) {
      if (rule.id) {
        this.release(rule.id)
      }
    }

    for (let index = 0; index < record.keyframes; index++) {
      this.release(record.plan.keyframes[index].id)
    }
  }

  private readRuleKey(signature: string): RuleKey {
    let key = this.ruleKeys.get(signature)

    if (!key) {
      const usages = parseRuleKey(signature)
      const scopeUsage = usages.find((usage) => usage.name === SCOPE_QUALIFIER)
      const path = scopeUsage?.args["for"]

      key = {
        qualified: scopeUsage ? usages.filter((usage) => usage !== scopeUsage) : usages,
        scope: scopeUsage ? (path ? path.split(SCOPE_PATH_SEPARATOR) : []) : undefined,
      }

      this.ruleKeys.set(signature, key)
    }

    return key
  }

  // Each segment steps one template level, as names do in a template: what the
  // template of the component reached builds - or, past a slot, the content
  // projected into it, which stands in the template passing it.
  private resolveScope(
    component: Component,
    segments: readonly string[],
    levels: Map<Component, ScopeLevel>,
  ): Component[] {
    let current = segments.length > 0 ? [component] : []

    for (const segment of segments) {
      const matches: Component[] = []

      for (const node of current) {
        const found = this.readLevel(node, levels).get(segment)

        if (found) {
          for (const match of found) {
            matches.push(match)
          }
        }
      }

      if (matches.length === 0) {
        return []
      }

      current = matches
    }

    return current
  }

  private readLevel(node: Component, levels: Map<Component, ScopeLevel>): ScopeLevel {
    let level = levels.get(node)

    if (!level) {
      const scope = node instanceof Children ? node.scopedParent?.scopedParent : node

      level = new Map()

      if (scope) {
        this.collectLevel(scope, node, level)
      }

      levels.set(node, level)
    }

    return level
  }

  // The components of the scope's template standing anywhere below the node.
  private collectLevel(scope: Component, node: Component, level: ScopeLevel): void {
    for (const child of node.children) {
      if (child.scopedParent === scope) {
        for (const name of collectSegmentNames(child)) {
          let members = level.get(name)

          if (!members) {
            members = []
            level.set(name, members)
          }

          members.push(child)
        }
      }

      this.collectLevel(scope, child, level)
    }
  }

  // Binding sources resolve relative to the component, through the same
  // evaluator component bindings use; theme tokens are a styling-only source,
  // read from the current theme through their aliases.
  private createBindingScope(component: Component): IBindingScope {
    return {
      resolve: (binding) =>
        binding.type === "theme"
          ? this.resolveThemeToken(binding.value)
          : this.evaluator.resolve(binding, component.fqName),
      subscribe: (binding, handler) =>
        thenMaybe(this.evaluator.collectParameters(binding, component.fqName), (names) =>
          this.subscribe(names, handler),
        ),
      listen: (event, handler) => this.listen(joinFQPropertyName(component.fqName, event), handler),
    }
  }

  // Listening counts as interest in the event, so the platform raises it.
  private listen(event: FQPropertyName, handler: () => void): () => void {
    const wrapped: StateEmittedHandler = () => handler()

    this.state.emitted.on(event, wrapped)

    return () => this.state.emitted.off(event, wrapped)
  }

  // A media condition cannot read a CSS variable, so the sources in a rule's
  // environment are resolved into it, and the rule recomposes - under the id of
  // its resolved input - whenever a property it reads changes, and on a dimension
  // switch when a source is a dictionary or config. A rule without sources
  // composes at once.
  private applyRule(
    component: Component,
    record: Applied,
    bindings: IBindingScope,
    rule: RulePlan,
    effects: readonly IStyleEffect[],
  ): MaybePromise<void> {
    const entry: AppliedRule = { id: undefined, effects }
    let latest = 0

    record.rules.push(entry)

    const recompose = (): MaybePromise<void> => {
      const run = ++latest

      return thenMaybe(this.resolveConditions(rule.conditions, bindings), (conditions) => {
        if (run !== latest || this.applied.get(component) !== record) {
          return
        }

        // The id is derived from the whole compose input, so only identical
        // rules share one inserted rule, and a resolved environment is part of
        // it; the signature is not, since it reaches the rule through both.
        const id = createStyleId(`${JSON.stringify(conditions)} ${JSON.stringify(rule.declarations)}`)

        if (id === entry.id) {
          return
        }

        if (this.acquire(id)) {
          this.driver().insertRule({ id, conditions, declarations: rule.declarations })
        }

        for (const effect of effects) {
          effect.addClass(id)

          if (entry.id) {
            effect.removeClass(entry.id)
          }
        }

        if (entry.id) {
          this.release(entry.id)
        }

        entry.id = id
      })
    }

    if (rule.refreshes) {
      ;(record.refreshers ??= []).push(recompose)
    }

    const subscribing = rule.sources
      .map((source) =>
        thenMaybe(
          bindings.subscribe(source, () => void recompose()),
          (unsubscribe) => this.keep(component, record, { dispose: unsubscribe }),
        ),
      )
      .filter(isThenable)

    return subscribing.length > 0
      ? Promise.all(subscribing.map((work) => Promise.resolve(work))).then(recompose)
      : recompose()
  }

  // Whether a qualifier's arguments read a source changing with the dimension.
  private isDimensionBound(usage: IQualifierUsage): boolean {
    for (const text of [...Object.values(usage.args), usage.positional ?? ""]) {
      for (const source of extractParameters(text)) {
        if (this.evaluator.isDimensionSensitive(parseBindingExpression(source))) {
          return true
        }
      }
    }

    return false
  }

  private collectEnvironmentSources(conditions: readonly StyleCondition[]): IBindingExpression[] {
    return conditions.flatMap((condition) =>
      "environment" in condition ? extractParameters(condition.environment).map(parseBindingExpression) : [],
    )
  }

  private resolveConditions(
    conditions: readonly StyleCondition[],
    bindings: IBindingScope,
  ): MaybePromise<readonly StyleCondition[]> {
    if (this.collectEnvironmentSources(conditions).length === 0) {
      return conditions
    }

    const resolved = conditions.map((condition) =>
      "environment" in condition
        ? thenMaybe(this.resolveEnvironment(condition.environment, bindings), (environment) => ({ environment }))
        : condition,
    )

    return resolved.some(isThenable)
      ? Promise.all(resolved.map((condition) => Promise.resolve(condition)))
      : (resolved as StyleCondition[])
  }

  // An unresolved source stays as written, which leaves the condition invalid,
  // so the rule never applies.
  private resolveEnvironment(text: string, bindings: IBindingScope): MaybePromise<string> {
    const parts: MaybePromise<string>[] = []
    let last = 0

    for (const match of text.matchAll(new RegExp(EXPRESSION_PATTERN, "g"))) {
      const whole = match[0]

      parts.push(text.slice(last, match.index))
      parts.push(
        thenMaybe(bindings.resolve(parseBindingExpression(match[1])), (value) =>
          value === undefined || value === null ? whole : this.formatValue(value),
        ),
      )
      last = match.index + whole.length
    }

    parts.push(text.slice(last))

    return parts.some(isThenable)
      ? Promise.all(parts.map((part) => Promise.resolve(part))).then((resolved) => resolved.join(""))
      : (parts as string[]).join("")
  }

  private formatValue(value: unknown): string {
    return typeof value === "string" ? value : JSON.stringify(value)
  }

  // Aliases resolve through to their terminal value; an unknown token, or one
  // on an alias cycle, is left as written.
  private resolveThemeText(text: string, tokens: IThemeTokenGroup, seen: ReadonlySet<string> = new Set()): string {
    return text.replace(new RegExp(EXPRESSION_PATTERN, "g"), (whole: string, inner: string) => {
      const binding = parseBindingExpression(inner)

      if (binding.type !== "theme" || seen.has(binding.value)) {
        return whole
      }

      const node = resolveThemeTokenNode(tokens, binding.value)

      return typeof node === "string" ? this.resolveThemeText(node, tokens, new Set([...seen, binding.value])) : whole
    })
  }

  private async resolveThemeToken(path: string): Promise<string | undefined> {
    const theme = await this.themes.loadTheme()
    const node = theme ? resolveThemeTokenNode(theme.tokens, path) : undefined

    return typeof node === "string" ? this.resolveThemeText(node, theme!.tokens, new Set([path])) : undefined
  }

  // A qualifier's attach or a variable's subscription may settle after the
  // component was re-styled or removed; it then belongs to no record and is
  // dropped at once.
  private keep(component: Component, record: Applied, disposable: IDisposable): void {
    if (this.applied.get(component) === record) {
      record.disposers.push(() => disposable.dispose())
    } else {
      disposable.dispose()
    }
  }

  // Each push is numbered so a slow resolve (a dictionary loading) cannot
  // overwrite a newer value, and nothing writes once the record is gone.
  private bindVariable(
    component: Component,
    effect: IStyleEffect,
    { variable, binding, refreshes }: VariableBinding,
    record: Applied,
    bindings: IBindingScope,
  ): MaybePromise<void> {
    let latest = 0

    const push = (): MaybePromise<void> => {
      const run = ++latest

      return thenMaybe(bindings.resolve(binding), (value) => {
        if (run === latest && this.applied.get(component) === record) {
          effect.setVariable(variable, value === undefined || value === null ? "" : this.formatValue(value))
        }
      })
    }

    record.variables.push({ effect, variable })

    if (refreshes) {
      ;(record.refreshers ??= []).push(push)
    }

    return thenMaybe(
      thenMaybe(
        bindings.subscribe(binding, () => void push()),
        (unsubscribe) => this.keep(component, record, { dispose: unsubscribe }),
      ),
      push,
    )
  }

  private subscribe(names: readonly FQPropertyName[], handler: () => void): () => void {
    const wrapped: StateChangedHandler = () => handler()

    for (const name of names) {
      this.state.changed.on(name, wrapped)
    }

    return () => {
      for (const name of names) {
        this.state.changed.off(name, wrapped)
      }
    }
  }

  // Whether the id was not held yet, so what it names is to be inserted.
  private acquire(id: string): boolean {
    const refs = this.refs.get(id) ?? 0

    this.refs.set(id, refs + 1)

    return refs === 0
  }

  private acquireRule(driver: IStyleDriver, rule: IStyleRule): void {
    if (this.acquire(rule.id)) {
      driver.insertRule(rule)
    }
  }

  private acquireKeyframes(
    driver: IStyleDriver,
    id: string,
    frames: Readonly<Record<string, IStyleDeclarations>>,
  ): void {
    if (this.acquire(id)) {
      driver.insertKeyframes!(id, frames)
    }
  }

  private release(id: string): void {
    const refs = this.refs.get(id)

    if (refs === undefined) {
      return
    }

    if (refs === 1) {
      this.refs.delete(id)
      this.driver().remove(id)
    } else {
      this.refs.set(id, refs - 1)
    }
  }

  // A timeline is named by its frames alone, so neither components nor
  // applications on one page can clash over a name, identical timelines share
  // one, and an overlay that retunes the frames gets a timeline of its own
  // instead of the one its siblings still play.
  private createKeyframeIds(definition: IStyleDefinition): ReadonlyMap<string, string> {
    return new Map(
      Object.entries(definition.keyframes ?? {}).map(([name, frames]) => [name, createStyleId(JSON.stringify(frames))]),
    )
  }

  // Every binding source becomes the id of the variable that carries it. An
  // unquoted theme token reads the one the theme publishes, application-wide;
  // every other source is delivered per instance, as text inside a quoted string.
  private scopeVariables(
    declarations: Readonly<IStyleDeclarations>,
    variables: Map<string, VariableBinding>,
  ): Readonly<IStyleDeclarations> {
    let scoped: IStyleDeclarations | undefined
    const scope = (source: string, text: boolean): string => {
      const binding = parseBindingExpression(source)

      if (!text && binding.type === "theme") {
        return createThemeVariableId(binding.value)
      }

      const id = createStyleId(`${text ? "text" : "raw"} ${source}`, source)

      variables.set(id, { variable: { id, text }, binding, refreshes: this.evaluator.isDimensionSensitive(binding) })

      return id
    }

    for (let i = 1; i < declarations.length; i += 2) {
      const value = declarations[i]
      const mapped = mapStyleValueSources(value, scope)

      if (mapped !== value) {
        scoped ??= [...declarations]
        scoped[i] = mapped
      }
    }

    return scoped ?? declarations
  }
}
