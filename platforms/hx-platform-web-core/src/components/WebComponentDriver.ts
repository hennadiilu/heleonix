import type { IComponentContext, IComponentDriver, PlatformComponent } from "@heleonix/hx-core"
import type { IWebDocument } from "../IWebDocument"
import type { RootElement } from "../elements/RootElement"
import { WebPlatformComponent } from "./WebPlatformComponent"

export class WebComponentDriver<TNode> implements IComponentDriver {
  private readonly document: IWebDocument<TNode>

  private readonly rootElement: RootElement<TNode>

  public constructor(document: IWebDocument<TNode>, rootElement: RootElement<TNode>) {
    this.document = document
    this.rootElement = rootElement
  }

  public createRootHost(selector: string, context: IComponentContext): PlatformComponent | undefined {
    const element = this.document.findElement(selector)

    if (element === undefined) {
      return undefined
    }

    this.rootElement.attach(element)

    return WebPlatformComponent.adopt(context, this.document, element)
  }
}
