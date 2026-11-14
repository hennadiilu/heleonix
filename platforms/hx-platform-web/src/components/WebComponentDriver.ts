import type { IComponentContext, IComponentDriver, PlatformComponent } from "@heleonix/hx-core"
import { RootElement } from "../dom/RootElement"
import { WebPlatformComponent } from "./WebPlatformComponent"

export class WebComponentDriver implements IComponentDriver {
  private readonly rootElement: RootElement

  public constructor(rootElement: RootElement) {
    this.rootElement = rootElement
  }

  public createRootHost(selector: string, context: IComponentContext): PlatformComponent | undefined {
    const element = document.querySelector<HTMLElement>(selector)

    if (!element) {
      return undefined
    }

    this.rootElement.attach(element)

    return WebPlatformComponent.adopt(context, element)
  }
}
