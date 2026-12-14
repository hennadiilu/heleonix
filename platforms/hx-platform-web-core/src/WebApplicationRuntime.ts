import { ApplicationRuntime } from "@heleonix/hx-core"
import type { IComponentDefinition } from "@heleonix/hx-language"
import type {
  ComponentConstructor,
  DefinitionSource,
  IComponentDriver,
  IScheduler,
  IStyleDriver,
  IThemeDriver,
  IViewportDriver,
} from "@heleonix/hx-core"
import type { IWebDocument } from "./IWebDocument"
import type { IWebEventLoop } from "./IWebEventLoop"
import { RootElement } from "./elements/RootElement"
import { collectRootNodes } from "./components/collectRootNodes"
import { WebComponentDefinitionSource } from "./components/WebComponentDefinitionSource"
import { WebComponentDriver } from "./components/WebComponentDriver"
import { WebEventDispatcher } from "./events/WebEventDispatcher"
import { WebPlatformComponent } from "./components/WebPlatformComponent"
import { WebScheduler } from "./WebScheduler"
import { WebThemeDriver } from "./theming/WebThemeDriver"
import { WebStyleSheet } from "./styling/WebStyleSheet"
import { WebStyleDriver } from "./styling/WebStyleDriver"
import { WebViewportDriver } from "./viewport/WebViewportDriver"

export abstract class WebApplicationRuntime<TNode> extends ApplicationRuntime {
  private readonly document: IWebDocument<TNode>

  private readonly rootElement: RootElement<TNode>

  private readonly events: WebEventDispatcher<TNode>

  private readonly webComponentDriver: WebComponentDriver<TNode>

  private readonly webScheduler: WebScheduler

  private readonly webThemeDriver: WebThemeDriver<TNode>

  private webStyleDriver: WebStyleDriver<TNode> | undefined

  private readonly webViewportDriver: WebViewportDriver<TNode>

  protected constructor(document: IWebDocument<TNode>, eventLoop: IWebEventLoop) {
    super()

    this.document = document
    this.rootElement = new RootElement(document)
    this.webScheduler = new WebScheduler(eventLoop)
    this.events = new WebEventDispatcher(document, this.webScheduler)
    this.webComponentDriver = new WebComponentDriver(document, this.rootElement, this.events)
    this.webThemeDriver = new WebThemeDriver(this.rootElement, this.webScheduler)
    this.webViewportDriver = new WebViewportDriver(document, eventLoop, this.webScheduler)
  }

  public override get viewportDriver(): IViewportDriver {
    return this.webViewportDriver
  }

  public get componentDriver(): IComponentDriver {
    return this.webComponentDriver
  }

  public get themeDriver(): IThemeDriver {
    return this.webThemeDriver
  }

  public get scheduler(): IScheduler {
    return this.webScheduler
  }

  public get styleDriver(): IStyleDriver {
    // Style writes flush through the application's commit phase, so they land in
    // the same frame as the component property writes they belong with.
    this.webStyleDriver ??= new WebStyleDriver(
      new WebStyleSheet(this.rootElement.createSheet()),
      this.document,
      (component) => collectRootNodes<TNode>(component),
      this.webScheduler,
    )

    return this.webStyleDriver
  }

  public override get componentConstructors(): readonly ComponentConstructor[] {
    return [WebPlatformComponent]
  }

  public override get componentDefinitionSources(): readonly DefinitionSource<IComponentDefinition>[] {
    return [new WebComponentDefinitionSource()]
  }

  public stop(): void {
    // Before the root element goes: a queued job would otherwise flush into a
    // document this runtime no longer owns, or into the next run's frame after a
    // restart.
    this.webScheduler.clear()

    this.webThemeDriver.clear()

    this.events.clear()

    this.rootElement.clear()

    this.webStyleDriver = undefined
  }
}
