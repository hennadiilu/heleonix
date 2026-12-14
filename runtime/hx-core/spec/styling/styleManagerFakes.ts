import { BindingEvaluator } from "../../src/bindings/BindingEvaluator"
import { LiteralBindingValueSource } from "../../src/bindings/LiteralBindingValueSource"
import type { IBindingValueSource } from "../../src/bindings/IBindingValueSource"
import { StateBindingValueSource } from "../../src/state/StateBindingValueSource"
import { QualifierProvider } from "../../src/styling/qualifiers/QualifierProvider"
import { StyleManager } from "../../src/styling/StyleManager"
import { ThemeManager } from "../../src/theming/ThemeManager"
import { ConverterProvider } from "../../src/converters/ConverterProvider"
import { DimensionManager } from "../../src/dimensions/DimensionManager"
import { DefinitionSource, ThemeDefinitionLoader } from "@heleonix/hx-core"
import type {
  Component,
  IState,
  IStyleDriver,
  IStyleEffect,
  IStyleVariable,
  ITheme,
  StyleDefinitionLoader,
} from "@heleonix/hx-core"
import type { IStyleDefinition, IThemeDefinition } from "@heleonix/hx-language"

const components = new Map<string, Component>()

export function getComponent(fqName: string): Component {
  let component = components.get(fqName)

  if (!component) {
    component = { fqName, children: [], usage: {} } as unknown as Component
    components.set(fqName, component)
  }

  return component
}

export interface FakeComponent {
  fqName: string
  definition: { tag: string }
  usage: { tag: string; name?: string }
  children: FakeComponent[]
  parent?: FakeComponent
  scopedParent?: FakeComponent
}

// A component standing in the template of `scope` - by default its parent's,
// as a component built straight in it.
export function createComponentTree(
  tag: string,
  name?: string,
  parent?: FakeComponent,
  scope: FakeComponent | undefined = parent,
): FakeComponent {
  const component: FakeComponent = {
    fqName: parent ? `${parent.fqName}.${tag}` : (name ?? tag),
    definition: { tag },
    usage: { tag, name },
    children: [],
    parent,
    scopedParent: scope,
  }

  parent?.children.push(component)

  return component
}

export function asComponent(component: FakeComponent): Component {
  return component as unknown as Component
}

export class FakeState {
  public readonly values: Record<string, unknown> = {}

  public readonly changed = {
    on: (key: string, handler: (key: string) => void): void => {
      this.handlers.set(key, [...(this.handlers.get(key) ?? []), handler])
    },
    off: (key: string, handler: (key: string) => void): void => {
      this.handlers.set(
        key,
        (this.handlers.get(key) ?? []).filter((h) => h !== handler),
      )
    },
  }

  public readonly emitted = {
    on: (key: string, handler: (key: string, payload: object) => void): void => {
      this.listeners.set(key, [...(this.listeners.get(key) ?? []), handler])
    },
    off: (key: string, handler: (key: string, payload: object) => void): void => {
      this.listeners.set(
        key,
        (this.listeners.get(key) ?? []).filter((h) => h !== handler),
      )
    },
  }

  private readonly handlers = new Map<string, ((key: string) => void)[]>()

  private readonly listeners = new Map<string, ((key: string, payload: object) => void)[]>()

  public raise(name: string): void {
    for (const listener of [...(this.listeners.get(name) ?? [])]) {
      listener(name, {})
    }
  }

  public countListeners(name: string): number {
    return (this.listeners.get(name) ?? []).length
  }

  public getValue(name: string): unknown {
    return this.values[name]
  }

  public setValue(name: string, value: unknown): void {
    this.values[name] = value

    for (const handler of [...(this.handlers.get(name) ?? [])]) {
      handler(name)
    }
  }

  public emitEvent(): void {}

  public countSubscribers(name: string): number {
    return (this.handlers.get(name) ?? []).length
  }

  public asState(): IState {
    return this as unknown as IState
  }
}

export class FakeDefinitionLoader {
  private readonly byTag: Record<string, IStyleDefinition>

  public constructor(byTag: Record<string, IStyleDefinition> = {}) {
    this.byTag = byTag
  }

  public loadDefinition(tag: string): Promise<IStyleDefinition | undefined> {
    return Promise.resolve(this.byTag[tag])
  }

  public findLoadedDefinition(): undefined {
    return undefined
  }

  public set(tag: string, definition: IStyleDefinition | undefined): void {
    if (definition) {
      this.byTag[tag] = definition
    } else {
      delete this.byTag[tag]
    }
  }

  public asLoader(): StyleDefinitionLoader {
    return this as unknown as StyleDefinitionLoader
  }
}

class ThemeSource extends DefinitionSource<IThemeDefinition> {
  public tokens: IThemeDefinition["tokens"] = {}

  public keyframes: IThemeDefinition["keyframes"]

  public counterStyles: IThemeDefinition["counterStyles"]

  public loadDefinitions(): Promise<readonly IThemeDefinition[]> {
    return Promise.resolve([
      { name: "", dimension: {}, tokens: this.tokens, keyframes: this.keyframes, counterStyles: this.counterStyles },
    ])
  }
}

export class FakeTheme {
  public readonly manager: ThemeManager

  public published: ITheme | undefined

  private readonly source = new ThemeSource()

  private readonly loader: ThemeDefinitionLoader

  public constructor() {
    this.loader = new ThemeDefinitionLoader(new DimensionManager([]), [this.source])
    this.manager = new ThemeManager("App", this.loader, () => ({ apply: (theme) => void (this.published = theme) }))
  }

  public set tokens(tokens: IThemeDefinition["tokens"]) {
    this.source.tokens = tokens
    this.loader.clear()
  }

  public set keyframes(keyframes: IThemeDefinition["keyframes"]) {
    this.source.keyframes = keyframes
    this.loader.clear()
  }

  public set counterStyles(counterStyles: IThemeDefinition["counterStyles"]) {
    this.source.counterStyles = counterStyles
    this.loader.clear()
  }
}

export function createEntrySource(type: "dictionary" | "config", entries: Record<string, string>): IBindingValueSource {
  return { type, get: (path: string) => Promise.resolve(entries[path]) }
}

export interface ManagerParts {
  driver: IStyleDriver
  loader?: FakeDefinitionLoader
  theme?: FakeTheme
  state?: FakeState
  sources?: IBindingValueSource[]
  qualifiers?: QualifierProvider
}

export function createStyleManager(parts: ManagerParts): StyleManager {
  const state = (parts.state ?? new FakeState()).asState()

  return new StyleManager(
    () => parts.driver,
    (parts.loader ?? new FakeDefinitionLoader()).asLoader(),
    (parts.theme ?? new FakeTheme()).manager,
    state,
    new BindingEvaluator(new ConverterProvider(new Map(), () => ({}) as never), [
      new StateBindingValueSource(state),
      new LiteralBindingValueSource(),
      ...(parts.sources ?? []),
    ]),
    parts.qualifiers ?? new QualifierProvider(new Map()),
  )
}

export class FakeEffect implements IStyleEffect {
  public readonly classesSet: string[] = []
  public readonly classesRemoved: string[] = []
  public readonly gates = new Set<string>()
  public readonly pulses: string[] = []
  public readonly variables: [string, string][] = []
  public readonly variablesRemoved: string[] = []
  public readonly current = new Map<string, string>()
  public readonly received: IStyleVariable[] = []

  public setGate(gate: string, isOpen: boolean): void {
    if (isOpen) {
      this.gates.add(gate)
    } else {
      this.gates.delete(gate)
    }
  }
  public pulseGate(gate: string): void {
    this.pulses.push(gate)
  }
  public setVariable(variable: IStyleVariable, value: string): void {
    this.received.push(variable)
    this.variables.push([variable.id, value])
    this.current.set(variable.id, value)
  }
  public removeVariable(variable: IStyleVariable): void {
    this.variablesRemoved.push(variable.id)
    this.current.delete(variable.id)
  }
  public addClass(id: string): void {
    this.classesSet.push(id)
  }
  public removeClass(id: string): void {
    this.classesRemoved.push(id)
  }
}
