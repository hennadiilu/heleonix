import { WebApplicationRuntime } from "@heleonix/hx-platform-web-core"
import { DomDocument } from "./DomDocument"

export class WebClientApplicationRuntime extends WebApplicationRuntime<HTMLElement> {
  public constructor() {
    super(new DomDocument(document), window)
  }
}
