import { WebApplicationRuntime } from "@heleonix/hx-platform-web-core"
import { ServerDocument } from "./ServerDocument"
import { ServerEventLoop } from "./ServerEventLoop"
import type { ServerNode } from "./ServerNode"
import { serializeAttributes } from "./html/serializeAttributes"
import { serializeContent } from "./html/serializeContent"

export class WebServerApplicationRuntime extends WebApplicationRuntime<ServerNode> {
  private readonly serverDocument: ServerDocument

  private readonly eventLoop: ServerEventLoop

  public constructor() {
    const serverDocument = new ServerDocument()
    const eventLoop = new ServerEventLoop()

    super(serverDocument, eventLoop)

    this.serverDocument = serverDocument
    this.eventLoop = eventLoop
  }

  // The attributes the application set on the element its root selector names:
  // the theme's variables.
  public renderAttributes(): string {
    this.eventLoop.runFrames()

    return serializeAttributes(this.serverDocument.root)
  }

  // What the application rendered into that element: its components and their
  // style sheets.
  public renderContent(): string {
    this.eventLoop.runFrames()

    return serializeContent(this.serverDocument.root)
  }
}
