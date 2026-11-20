import {
  EXPRESSION_PATTERN,
  extractParameters,
  mapStyleValueSources,
  parseBindingExpression,
  parseRuleKey,
  resolveThemeTokenNode,
} from "@heleonix/hx-language"
import type {
  FQPropertyName,
  IBindingExpression,
  IStyleDeclarations,
  IStyleDefinition,
  IThemeTokenGroup,
} from "@heleonix/hx-language"
import { Component } from "../components/Component"
import { PlatformComponent } from "../components/PlatformComponent"
import type { BindingEvaluator } from "../bindings/BindingEvaluator"
import type { IState } from "../state/IState"
import type { StateChangedHandler } from "../state/StateChangedHandler"
import type { IBindingScope } from "./qualifiers/IBindingScope"
import type { IStyleDriver } from "../platform/IStyleDriver"
import type { IStyleEffect } from "../platform/IStyleEffect"
import type { IStyleVariable } from "../platform/IStyleVariable"
import type { QualifierProvider } from "./qualifiers/QualifierProvider"
import { StyleDefinitionLoader } from "./StyleDefinitionLoader"
import type { StyleCondition } from "./StyleCondition"
import { mapCounterStyleNames } from "./mapCounterStyleNames"
import { createStyleId } from "./createStyleId"
import { createCounterStyleIds } from "../theming/createCounterStyleIds"
import type { ThemeManager } from "../theming/ThemeManager"
import { createThemeVariableId } from "../theming/createThemeVariableId"
import type { IClearable } from "../common/IClearable"
import type { IDisposable } from "../common/IDisposable"
import type { MaybePromise } from "../common/MaybePromise"
import { isThenable } from "../common/isThenable"
import { thenMaybe } from "../common/thenMaybe"

const SCOPE_QUALIFIER = "Style"

const SCOPE_PATH_SEPARATOR = "."

const ANIMATION_PROPERTIES = new Set(["animation", "animation-name"])

const ANIMATION_TOKEN = /[^\s,]+/g

const COUNTER_STYLE_PROPERTIES = new Set(["list-style", "list-style-type"])

const COUNTER_FUNCTION = /counters?\(/

interface AppliedRule {
  id: string | undefined
  effects: readonly IStyleEffect[]
}

interface Applied {
  // Whether the style has a `@hx-style(for: ...)` rule, so a newly built
  // descendant can trigger the component to re-resolve its scope and pick it up.
  scoped: boolean
  keyframes: string[]
  rules: AppliedRule[]
  variables: { effect: IStyleEffect; variable: IStyleVariable }[]
  disposers: (() => void)[]
}

interface VariableBinding {
  variable: IStyleVariable
  binding: IBindingExpression
}

export class StyleManager implements IClearable {
  private readonly refs = new Map<string, number>()

  private readonly applied = new Map<Component, Applied>()

  // Every component handed to `apply` and not yet removed, styled or not, so a
  // style that loads after its component was removed is dropped.
  private readonly components = new Set<Component>()

  private readonly loads = new WeakMap<Component, Promise<IStyleDefinition | undefined>>()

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

  public async apply(component: Component): Promise<void> {
    this.components.add(component)

    await this.applyOwn(component)

    for (let ancestor = component.parent; ancestor; ancestor = ancestor.parent) {
      if (this.applied.get(ancestor)?.scoped) {
        await this.applyOwn(ancestor)
      }
    }
  }

  // A style resolves its roots and scope paths when it applies, so once a
  // component changes its own children it is re-applied for every applied
  // component the children now root (up to the first host) or a scope reaches.
  public async restyle(component: Component): Promise<void> {
    let isRooted = true

    for (let node: Component | undefined = component; node; node = node.parent) {
      isRooted &&= !(node instanceof PlatformComponent)

      const record = this.applied.get(node)

      if (record && (isRooted || record.scoped)) {
        await this.applyOwn(node)
      }
    }
  }

  public async applyDefinition(component: Component, definition: IStyleDefinition): Promise<void> {
    this.removeApplied(component)

    const record: Applied = { scoped: false, keyframes: [], rules: [], variables: [], disposers: [] }

    this.applied.set(component, record)

    const ownEffect = this.driver().createEffect(component)
    const effects = new Map<Component, IStyleEffect>([[component, ownEffect]])
    const getEffect = (target: Component): IStyleEffect => {
      let effect = effects.get(target)

      if (!effect) {
        effect = this.driver().createEffect(target)
        effects.set(target, effect)
      }

      return effect
    }

    const bindings = this.createBindingScope(component)
    const pending: Promise<void>[] = []
    const settle = (work: MaybePromise<void>): void => {
      if (isThenable(work)) {
        pending.push(work)
      }
    }

    const keyframes = this.createKeyframeIds(definition)
    const timelineVariables = new Map<string, VariableBinding>()
    const driver = this.driver()

    for (const [name, written] of Object.entries(definition.keyframes ?? {})) {
      const id = keyframes.get(name)!
      const frames: Record<string, IStyleDeclarations> = {}

      for (const [stop, declarations] of Object.entries(written)) {
        frames[stop] = this.scopeVariables(declarations, timelineVariables)
      }

      if (driver.insertKeyframes) {
        this.acquire(id, () => driver.insertKeyframes!(id, frames))
        record.keyframes.push(id)
      }
    }

    for (const [signature, written] of Object.entries(definition.rules)) {
      const usages = parseRuleKey(signature)
      const scopeUsage = usages.find((usage) => usage.name === SCOPE_QUALIFIER)
      const qualified = scopeUsage ? usages.filter((usage) => usage !== scopeUsage) : usages
      const targets = scopeUsage ? this.resolveScope(component, scopeUsage.args["for"]) : [component]

      record.scoped ||= scopeUsage !== undefined

      if (targets.length === 0) {
        continue
      }

      const conditions = qualified.flatMap((usage) => this.qualifiers.get(usage.name)?.build?.(usage) ?? [])
      const variables = new Map<string, VariableBinding>()
      const declarations = this.scopeVariables(this.scopeAnimations(written, keyframes), variables)
      const targetEffects = targets.map(getEffect)

      settle(this.applyRule(component, record, bindings, { declarations, conditions }, targetEffects))

      for (const effect of targetEffects) {
        for (const usage of qualified) {
          const attached = this.qualifiers.get(usage.name)?.attach?.(usage, bindings, effect)

          if (attached) {
            settle(thenMaybe(attached, (disposable) => this.keep(component, record, disposable)))
          }
        }

        for (const variable of variables.values()) {
          settle(this.bindVariable(component, effect, variable, record, bindings))
        }
      }
    }

    for (const variable of timelineVariables.values()) {
      settle(this.bindVariable(component, ownEffect, variable, record, bindings))
    }

    await Promise.all(pending)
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

  // Only a component's latest load applies, so a definition that loads slowly
  // for a dimension already switched away from cannot overwrite a newer one.
  private async applyOwn(component: Component): Promise<void> {
    const loading = this.resolveDefinition(component.definition.tag)

    this.loads.set(component, loading)

    const definition = await loading

    if (!this.components.has(component) || this.loads.get(component) !== loading) {
      return
    }

    if (definition) {
      await this.applyDefinition(component, definition)
    } else {
      this.removeApplied(component)
    }
  }

  private async resolveDefinition(tag: string): Promise<IStyleDefinition | undefined> {
    const definition = await this.loader.loadDefinition(tag)

    if (
      !definition ||
      (!definition.applies && !this.playsAnimations(definition) && !this.namesCounterStyles(definition))
    ) {
      return definition
    }

    const theme = await this.themes.loadTheme()

    if (!theme) {
      return definition
    }

    const expanded = this.adoptTimelines(this.expandApplies(definition, theme.tokens), theme.keyframes ?? {})

    return this.scopeCounterStyles(expanded, createCounterStyleIds(theme.counterStyles))
  }

  private removeApplied(component: Component): void {
    const record = this.applied.get(component)

    if (!record) {
      return
    }

    for (const dispose of record.disposers) {
      dispose()
    }

    for (const rule of record.rules) {
      if (rule.id) {
        for (const effect of rule.effects) {
          effect.removeClass(rule.id)
        }

        this.release(rule.id)
      }
    }

    for (const id of record.keyframes) {
      this.release(id)
    }

    for (const { effect, variable } of record.variables) {
      effect.removeVariable(variable)
    }

    this.applied.delete(component)
  }

  private resolveScope(component: Component, path: string | undefined): Component[] {
    if (!path) {
      return []
    }

    let current = [component]

    for (const segment of path.split(SCOPE_PATH_SEPARATOR)) {
      const matches: Component[] = []

      for (const node of current) {
        this.collectNamed(node, segment, matches)
      }

      if (matches.length === 0) {
        return []
      }

      current = matches
    }

    return current
  }

  private collectNamed(node: Component, name: string, matches: Component[]): void {
    for (const child of node.children) {
      if (child.usage.name === name) {
        matches.push(child)
      }

      this.collectNamed(child, name, matches)
    }
  }

  // Binding sources resolve relative to the component, through the same
  // evaluator component bindings use; theme tokens are a styling-only source,
  // read from the current theme.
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
    }
  }

  // A media condition cannot read a CSS variable, so the sources in a rule's
  // environment are resolved into it, and the rule recomposes - under the id of
  // its resolved input - whenever a property it reads changes; a dimension
  // switch re-applies the whole style. A rule without sources composes at once.
  private applyRule(
    component: Component,
    record: Applied,
    bindings: IBindingScope,
    rule: { declarations: Readonly<Record<string, string>>; conditions: readonly StyleCondition[] },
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

        this.acquire(id, () => this.driver().insertRule({ id, conditions, declarations: rule.declarations }))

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

    const subscribing = this.collectEnvironmentSources(rule.conditions)
      .filter((source) => source.type !== "theme")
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
      const binding = parseBindingExpression(match[1])

      parts.push(text.slice(last, match.index))
      parts.push(
        binding.type === "theme"
          ? thenMaybe(this.themes.loadTheme(), (theme) => (theme ? this.resolveThemeText(whole, theme.tokens) : whole))
          : thenMaybe(bindings.resolve(binding), (value) =>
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

    return typeof node === "string" ? node : undefined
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
    { variable, binding }: VariableBinding,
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

  private acquire(id: string, insert: () => void): void {
    const refs = this.refs.get(id) ?? 0

    if (refs === 0) {
      insert()
    }

    this.refs.set(id, refs + 1)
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

  // An animation reference to one of the style's timelines, its own or one it
  // adopted from the theme, points at that timeline's id; any other name is left
  // as written.
  private scopeAnimations(
    declarations: Readonly<Record<string, string>>,
    keyframes: ReadonlyMap<string, string>,
  ): Readonly<Record<string, string>> {
    if (keyframes.size === 0) {
      return declarations
    }

    const scoped: Record<string, string> = {}

    for (const [property, value] of Object.entries(declarations)) {
      scoped[property] = ANIMATION_PROPERTIES.has(property)
        ? value.replace(ANIMATION_TOKEN, (token) => keyframes.get(token) ?? token)
        : value
    }

    return scoped
  }

  private playsAnimations(definition: IStyleDefinition): boolean {
    return Object.values(definition.rules).some((declarations) =>
      Object.keys(declarations).some((property) => ANIMATION_PROPERTIES.has(property)),
    )
  }

  // A theme timeline a rule plays joins the style's own, unless a local one of
  // the same name shadows it, so it is inserted, referenced and parametrized for
  // the component that plays it exactly like a local one.
  private adoptTimelines(
    definition: IStyleDefinition,
    shared: NonNullable<IStyleDefinition["keyframes"]>,
  ): IStyleDefinition {
    const keyframes = { ...definition.keyframes }

    for (const declarations of Object.values(definition.rules)) {
      for (const [property, value] of Object.entries(declarations)) {
        if (!ANIMATION_PROPERTIES.has(property)) {
          continue
        }

        for (const name of value.match(ANIMATION_TOKEN) ?? []) {
          if (!Object.hasOwn(keyframes, name) && Object.hasOwn(shared, name)) {
            keyframes[name] = shared[name]
          }
        }
      }
    }

    return { ...definition, keyframes }
  }

  private namesCounterStyles(definition: IStyleDefinition): boolean {
    return Object.values(definition.rules).some((declarations) =>
      Object.entries(declarations).some(
        ([property, value]) => COUNTER_STYLE_PROPERTIES.has(property) || COUNTER_FUNCTION.test(value),
      ),
    )
  }

  // The theme publishes its counter styles under ids, so a reference to one, in
  // a rule or in a frame, points at its id, like a timeline reference does.
  private scopeCounterStyles(definition: IStyleDefinition, ids: ReadonlyMap<string, string>): IStyleDefinition {
    if (ids.size === 0) {
      return definition
    }

    const rules: IStyleDefinition["rules"] = {}
    const keyframes: NonNullable<IStyleDefinition["keyframes"]> = {}

    for (const [signature, declarations] of Object.entries(definition.rules)) {
      rules[signature] = mapCounterStyleNames(declarations, COUNTER_STYLE_PROPERTIES, ids)
    }

    for (const [name, frames] of Object.entries(definition.keyframes ?? {})) {
      keyframes[name] = {}

      for (const [stop, declarations] of Object.entries(frames)) {
        keyframes[name][stop] = mapCounterStyleNames(declarations, COUNTER_STYLE_PROPERTIES, ids)
      }
    }

    return { ...definition, rules, keyframes }
  }

  private expandApplies(definition: IStyleDefinition, tokens: IThemeTokenGroup): IStyleDefinition {
    if (!definition.applies) {
      return definition
    }

    const rules: IStyleDefinition["rules"] = {}
    const signatures = new Set([...Object.keys(definition.rules), ...Object.keys(definition.applies)])

    for (const signature of signatures) {
      const declarations: Record<string, string> = {}

      for (const path of definition.applies[signature] ?? []) {
        const node = resolveThemeTokenNode(tokens, path)

        if (node && typeof node === "object") {
          for (const [name, value] of Object.entries(node)) {
            if (typeof value === "string") {
              declarations[name] = value
            }
          }
        }
      }

      Object.assign(declarations, definition.rules[signature])
      rules[signature] = declarations
    }

    const result: IStyleDefinition = { ...definition, rules }

    delete result.applies

    return result
  }

  // Every binding source becomes the id of the variable that carries it. An
  // unquoted theme token reads the one the theme publishes, application-wide;
  // every other source is delivered per instance, as text inside a quoted string.
  private scopeVariables(
    declarations: Readonly<Record<string, string>>,
    variables: Map<string, VariableBinding>,
  ): IStyleDeclarations {
    const scoped: IStyleDeclarations = {}

    for (const [property, value] of Object.entries(declarations)) {
      scoped[property] = mapStyleValueSources(value, (source, text) => {
        const binding = parseBindingExpression(source)

        if (!text && binding.type === "theme") {
          return createThemeVariableId(binding.value)
        }

        const id = createStyleId(`${text ? "text" : "raw"} ${source}`, source)

        variables.set(id, { variable: { id, text }, binding })

        return id
      })
    }

    return scoped
  }
}
