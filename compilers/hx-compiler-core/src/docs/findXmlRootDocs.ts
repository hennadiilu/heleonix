import type { IDocs } from "@heleonix/hx-language"
import { IXmlScan } from "../xml/IXmlScan"
import { findDocCommentBefore } from "./findDocCommentBefore"

export function findXmlRootDocs(scan: IXmlScan, source: string, rootTag: string): IDocs | undefined {
  const root = scan.tags.find((tag) => !tag.closing && tag.name === rootTag)

  return root ? findDocCommentBefore(scan.comments, root.nameStart - 1, source) : undefined
}
