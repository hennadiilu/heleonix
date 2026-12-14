import type { Component, IScheduler, IViewport, IViewportDriver, Orientation } from "@heleonix/hx-core"
import type { IWebDocument } from "../IWebDocument"
import type { IWebEventLoop } from "../IWebEventLoop"
import { WebViewport } from "./WebViewport"

export class WebViewportDriver<TNode> implements IViewportDriver {
  private readonly document: IWebDocument<TNode>

  private readonly eventLoop: IWebEventLoop

  private readonly scheduler: IScheduler

  public constructor(document: IWebDocument<TNode>, eventLoop: IWebEventLoop, scheduler: IScheduler) {
    this.document = document
    this.eventLoop = eventLoop
    this.scheduler = scheduler
  }

  public createViewport(component: Component, orientation: Orientation, onChange: () => void): IViewport {
    return new WebViewport(this.document, this.eventLoop, this.scheduler, component, orientation, onChange)
  }
}
