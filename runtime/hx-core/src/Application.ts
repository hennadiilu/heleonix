import type { Component } from "./components/Component"
import type { IScheduler } from "./platform/IScheduler"
import type { IDimensionManager } from "./dimensions/IDimensionManager"
import type { IComponentContext } from "./components/IComponentContext"
import type { IComponentManager } from "./components/IComponentManager"
import type { IState } from "./state/IState"
import type { IDictionaryProvider } from "./dictionaries/IDictionaryProvider"
import type { IConfigProvider } from "./configs/IConfigProvider"
import type { IActionProvider } from "./actions/IActionProvider"
import type { IServiceProvider } from "./services/IServiceProvider"
import type { ApplicationRuntime } from "./platform/ApplicationRuntime"
import type { PlatformComponent } from "./components/PlatformComponent"
import type { IApplicationBootstrap } from "./IApplicationBootstrap"
import type { IClearable } from "./common/IClearable"
import type { IDisposable } from "./common/IDisposable"
import type { ThemeManager } from "./theming/ThemeManager"
import type { IApplicationGraph } from "./composition/IApplicationGraph"
import { HeleonixError } from "./errors/HeleonixError"
import { Errors } from "./errors/Errors"
import { composeApplication } from "./composition/composeApplication"

export abstract class Application {
  protected readonly scheduler: IScheduler

  protected readonly dimensions: IDimensionManager

  protected readonly state: IState

  protected readonly configs: IConfigProvider

  protected readonly dictionaries: IDictionaryProvider

  protected readonly actions: IActionProvider

  protected readonly services: IServiceProvider

  private readonly componentContext: IComponentContext

  private readonly runtime: ApplicationRuntime

  private readonly components: IComponentManager

  private _rootComponent: Component | undefined

  private readonly clearables: readonly IClearable[]

  private readonly isHeadless: boolean

  private isStarted = false

  private readonly themes: ThemeManager | undefined

  private readonly loaders: IApplicationGraph["loaders"]

  // The root build, then each dimension switch, one after another: a switch
  // never walks the tree while the build or another switch still does.
  private switching: Promise<void> = Promise.resolve()

  // Bumped by every switch and by a stop, so whatever is still in flight can
  // tell it has been overtaken.
  private revision = 0

  private hold: IDisposable | undefined

  public constructor(
    protected readonly name: string,
    bootstrap: IApplicationBootstrap,
  ) {
    const graph = composeApplication(name, bootstrap)

    this.runtime = graph.runtime
    this.scheduler = graph.scheduler
    this.dimensions = graph.dimensions
    this.state = graph.state
    this.configs = graph.configs
    this.dictionaries = graph.dictionaries
    this.actions = graph.actions
    this.services = graph.services
    this.components = graph.components
    this.componentContext = graph.componentContext
    this.themes = graph.themes
    this.isHeadless = graph.isHeadless
    this.clearables = graph.clearables
    this.loaders = graph.loaders
  }

  protected get rootSelector(): string {
    return "body"
  }

  protected get rootComponent(): Component | undefined {
    return this._rootComponent
  }

  public async start(): Promise<void> {
    if (this.isStarted) {
      throw new HeleonixError(Errors.applicationLifecycle, "start", "the application is already started")
    }

    try {
      this.isStarted = true

      this.dimensions.changed.on(this.handleDimensionChange)

      this.runtime.start()

      const rootHost = this.isHeadless ? undefined : this.resolveRootHost()

      this.switching = this.buildRoot(rootHost)

      await this.switching
    } catch (e) {
      this.stop()

      if (e instanceof HeleonixError) {
        throw e
      }

      throw new HeleonixError(Errors.applicationLifecycle, "start", String(e))
    }
  }

  public stop(): void {
    if (!this.isStarted) {
      return
    }

    try {
      this.isStarted = false

      this.dimensions.changed.off(this.handleDimensionChange)

      this.revision += 1

      this.switching = Promise.resolve()

      this.releaseHold()

      if (this._rootComponent) {
        this.components.destroy(this._rootComponent)

        this._rootComponent = undefined
      }

      for (const clearable of this.clearables) {
        clearable.clear()
      }

      this.runtime.stop()
    } catch (e) {
      if (e instanceof HeleonixError) {
        throw e
      }

      throw new HeleonixError(Errors.applicationLifecycle, "stop", String(e))
    }
  }

  private resolveRootHost(): PlatformComponent {
    const rootHost = this.runtime.componentDriver.createRootHost(this.rootSelector, this.componentContext)

    if (!rootHost) {
      throw new HeleonixError(Errors.noRootElement, this.rootSelector)
    }

    return rootHost
  }

  private async buildRoot(rootHost: PlatformComponent | undefined): Promise<void> {
    await this.themes?.apply()

    if (rootHost) {
      const rootUsage = {
        tag: this.name,
        name: this.name,
      }

      this._rootComponent = await this.components.build(rootUsage, undefined, undefined, rootHost)
    }
  }

  // Definitions load first, with commits flowing as usual, so the page stays
  // live while they arrive. From the hold on, every change the switch makes is
  // held back and reaches the host in one flush: the theme, then the tree, each
  // component re-resolving its definition, bindings and children before it is
  // restyled.
  private async runDimensionSwitch(revision: number): Promise<void> {
    if (revision !== this.revision) {
      return
    }

    await Promise.allSettled(this.loaders.map((loader) => loader.warm()))

    if (revision !== this.revision) {
      return
    }

    this.hold ??= this.scheduler.hold()

    try {
      await this.themes?.apply()

      if (revision === this.revision && this._rootComponent) {
        this._rootComponent = await this.components.update(this._rootComponent, this._rootComponent.usage)
      }
    } catch (e) {
      // A stop while the tree reconciles abandons the rest of the pass.
      if (!(e instanceof HeleonixError) || e.code !== Errors.staleComponent.code) {
        throw e
      }
    } finally {
      // An overtaken switch leaves the hold to the one that overtook it, so a
      // half-switched tree never reaches the host.
      if (revision === this.revision) {
        this.releaseHold()
      }
    }
  }

  // Settles once no switch is queued or running, so a caller awaiting its switch
  // also waits out a newer one that overtook it.
  private async settle(): Promise<void> {
    for (let tail = this.switching; ; tail = this.switching) {
      await tail

      if (tail === this.switching) {
        return
      }
    }
  }

  private releaseHold(): void {
    this.hold?.dispose()

    this.hold = undefined
  }

  private readonly handleDimensionChange = (): Promise<void> => {
    const revision = ++this.revision

    this.switching = this.switching.catch(() => undefined).then(() => this.runDimensionSwitch(revision))

    return this.settle()
  }
}
