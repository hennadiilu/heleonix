import type { IComponentContext, IComponentDriver, PlatformComponent } from "@heleonix/hx-core"
import type { IWebDocument } from "../IWebDocument"
import type { RootElement } from "../elements/RootElement"
import type { WebEventDispatcher } from "../events/WebEventDispatcher"
import { WebPlatformComponent } from "./WebPlatformComponent"

export class WebComponentDriver<TNode> implements IComponentDriver {
  private readonly document: IWebDocument<TNode>

  private readonly rootElement: RootElement<TNode>

  private readonly events: WebEventDispatcher<TNode>

  public constructor(
    document: IWebDocument<TNode>,
    rootElement: RootElement<TNode>,
    events: WebEventDispatcher<TNode>,
  ) {
    this.document = document
    this.rootElement = rootElement
    this.events = events
  }

  public createRootHost(selector: string, context: IComponentContext): PlatformComponent | undefined {
    const element = this.document.findElement(selector)

    if (element === undefined) {
      return undefined
    }

    this.rootElement.attach(element)

    this.events.attach(element)

    return WebPlatformComponent.adopt(context, this.document, this.events, element)
  }
}
