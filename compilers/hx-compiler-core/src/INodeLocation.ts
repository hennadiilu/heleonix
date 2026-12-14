import type { ISourceSpan } from "./ISourceSpan"

/** Where a compiled node is written: its name - a tag's, an attribute's - its value, and a usage's `name` attribute. */
export interface INodeLocation {
  name: ISourceSpan

  value?: ISourceSpan

  nameAttribute?: ISourceSpan
}
