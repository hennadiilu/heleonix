import type { XmlAttributeKind } from "./XmlAttributeKind"

export interface IXmlAttributeValue {
  kind: XmlAttributeKind

  value: string

  nameStart: number

  nameEnd: number

  valueStart?: number

  valueEnd?: number
}
