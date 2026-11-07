import type { IDimension } from "@heleonix/hx-language"
import type { IDimensionProvider } from "./IDimensionProvider"

export interface IDimensionController extends IDimensionProvider {
  // Throws at once for an undeclared dimension or value; otherwise the dimension
  // is current immediately, and the promise settles once the application has
  // switched to it.
  update(diff: IDimension): Promise<void>
}
