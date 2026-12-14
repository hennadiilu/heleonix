import { Application, ApplicationRuntime, Component, DefinitionSource, PlatformComponent } from "@heleonix/hx-core"
import type {
  ActionConstructor,
  ComponentConstructor,
  IComponentContext,
  IComponentDriver,
  IScheduler,
  IStyleDriver,
  IThemeDriver,
  IViewportDriver,
  SchedulerJob,
} from "@heleonix/hx-core"
import { joinFQPropertyName } from "@heleonix/hx-language"
import type {
  IBindingExpression,
  IComponentDefinition,
  IComponentOverride,
  IComponentProperty,
  IComponentUsage,
  IDimension,
} from "@heleonix/hx-language"

export class FakeElement extends PlatformComponent {
  public static readonly hxName = "FakeElement"

  public override mount(): void {}

  public override setProperty(): void {}

  public override setContent(): void {}
}

// A statement: binds its properties, then logs what `value` reads once built.
export class Step extends Component {
  public static readonly hxName = "Step"

  public static log: string[] = []

  public static gate: Promise<void> | undefined

  private label = ""

  public override async build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): Promise<void> {
    await super.build(fqName, definition, usage, parent, scopedParent, platformParent)

    for (const property of usage.properties ?? []) {
      await this.context.binder.bind(this.getTarget(property.name), property, this.scopedParent?.fqName ?? "")
    }

    this.label = String(this.context.state.getValue(this.getTarget("label")))

    if (Step.gate) {
      Step.log.push(`${this.label} waits`)

      await Step.gate
    }

    Step.log.push(`${this.label}=${String(JSON.stringify(this.context.state.getValue(this.getTarget("value"))))}`)
  }

  public override destroy(): void {
    for (const property of this.usage.properties ?? []) {
      this.context.binder.unbind(this.getTarget(property.name), this.scopedParent?.fqName ?? "")
    }

    Step.log.push(`${this.label} destroyed`)

    super.destroy()
  }

  private getTarget(name: string): string {
    return this.context.components.getTargetFQPropertyName(this, name)
  }
}

class TestScheduler implements IScheduler {
  private readonly jobs = new Set<SchedulerJob>()

  public scheduleCompute(job: SchedulerJob): void {
    if (this.jobs.size === 0) {
      queueMicrotask(this.flush)
    }

    this.jobs.add(job)
  }

  public scheduleCommit(job: SchedulerJob): void {
    void job()
  }

  public hold(): { dispose: () => void } {
    return { dispose: () => {} }
  }

  private readonly flush = (): void => {
    const jobs = [...this.jobs]

    this.jobs.clear()

    for (const job of jobs) {
      void Promise.resolve().then(job)
    }
  }
}

// The viewport driver a test lays its lists out with; none by default.
export const viewports: { driver: IViewportDriver | undefined } = { driver: undefined }

class StubRuntime extends ApplicationRuntime {
  private readonly testScheduler = new TestScheduler()

  public override get viewportDriver(): IViewportDriver | undefined {
    return viewports.driver
  }

  public get componentDriver(): IComponentDriver {
    return { createRootHost: (_selector: string, context: IComponentContext) => new FakeElement(context) }
  }

  public get themeDriver(): IThemeDriver {
    return { apply: () => {} }
  }

  public get styleDriver(): IStyleDriver {
    return {
      insertRule: () => {},
      remove: () => {},
      createEffect: () => ({}) as ReturnType<IStyleDriver["createEffect"]>,
    }
  }

  public get scheduler(): IScheduler {
    return this.testScheduler
  }

  public stop(): void {}
}

// The built control a component name names, as a platform finds the one raising
// an event: by its name, among those built.
export function findControl(component: Component | undefined, fqName: string): Component | undefined {
  if (!component || component.fqName === fqName) {
    return component
  }

  for (const child of component.children) {
    const found = findControl(child, fqName)

    if (found) {
      return found
    }
  }

  return undefined
}

export const templates = new Map<string, IComponentDefinition>()

class TemplateSource extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    const template = templates.get(name)

    return Promise.resolve(template ? [template] : [])
  }
}

export class TestApplication extends Application {
  public constructor(components: readonly ComponentConstructor[] = [], actions: readonly ActionConstructor[] = []) {
    super("TestApplication", {
      runtime: StubRuntime,
      componentDefinition: { sources: [TemplateSource] },
      dimensions: [{ name: "culture", values: ["en-US", "uk-UA"] }],
      components: [FakeElement, Step, ...components],
      actions: [...actions],
    })
  }

  public getRoot(): Component | undefined {
    return this.rootComponent
  }

  public watch(path: string): unknown[] {
    const values: unknown[] = []

    this.state.changed.on(joinFQPropertyName("TestApplication", path), (_fq, value) => values.push(value))

    return values
  }

  public write(path: string, value: unknown): void {
    this.state.setValue(joinFQPropertyName("TestApplication", path), value)
  }

  public read(path: string): unknown {
    return this.state.getValue(joinFQPropertyName("TestApplication", path))
  }

  public isInterested(path: string): boolean {
    return this.state.isInterested(joinFQPropertyName("TestApplication", path))
  }

  public emit(path: string, payload: object): void {
    this.emitAt(joinFQPropertyName("TestApplication", path), payload)
  }

  // Raised by the control the path's component part names, as a platform raises
  // an element's events; at the path alone when no such control is built.
  public emitAt(fqEventName: string, payload: object): void {
    const separator = fqEventName.lastIndexOf(":")
    const control = findControl(this.rootComponent, fqEventName.slice(0, separator))

    if (control) {
      control["context"].components.raiseEvent(control, fqEventName.slice(separator + 1), () => payload)
    } else {
      this.state.emitEvent(fqEventName, payload)
    }
  }

  public writeAt(fqPropertyName: string, value: unknown): void {
    this.state.setValue(fqPropertyName, value)
  }

  public isInterestedAt(fqPropertyName: string): boolean {
    return this.state.isInterested(fqPropertyName)
  }

  public record(path: string): unknown[] {
    const payloads: unknown[] = []

    this.state.emitted.on(joinFQPropertyName("TestApplication", path), (_fq, payload) =>
      payloads.push(structuredClone(payload)),
    )

    return payloads
  }

  public changeDimension(diff: IDimension): Promise<void> {
    return this.dimensions.update(diff)
  }
}

export function state(path: string): IBindingExpression {
  return { type: "state", value: path }
}

export function literal(value: unknown): IBindingExpression {
  return { type: "literal", value: JSON.stringify(value) }
}

export function property(name: string, binding: IBindingExpression): IComponentProperty {
  return { name, ...binding }
}

export function step(label: string, value: IBindingExpression = literal(label)): IComponentUsage {
  return { tag: "Step", properties: [property("label", literal(label)), property("value", value)] }
}

export function createIf(value: IBindingExpression, children: IComponentUsage[]): IComponentUsage {
  return { tag: "If", properties: [property("value", value)], children }
}

export function use(
  tag: string,
  name: string,
  properties: IComponentProperty[] = [],
  overrides?: IComponentOverride[],
) {
  const usage: IComponentUsage = { tag, name, properties }

  if (overrides) {
    usage.overrides = overrides
  }

  return usage
}

export function setTemplate(tag: string, children: IComponentUsage[]): void {
  templates.set(tag, { tag, dimension: {}, children })
}

export function createGate(): { promise: Promise<void>; open: () => void } {
  let open = (): void => {}
  const promise = new Promise<void>((resolve) => (open = resolve))

  return { promise, open }
}

export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))
