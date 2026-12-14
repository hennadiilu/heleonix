import type { IXmlScan } from "@heleonix/hx-compiler-core"
import { joinStateScopeKey } from "@heleonix/hx-analyzer"
import { TextDocument } from "vscode-languageserver-textdocument"
import { collectInlineOverrideScopes } from "../../references/collectInlineOverrideScopes"
import { extractDefinitionName } from "../jsonc/extractDefinitionName"

/** The analyzer's key of the state scope a position stands in: the template's, or an inline override template's. */
export function findStateScopeKey(doc: TextDocument, scan: IXmlScan, offset: number): string {
  const name = extractDefinitionName(doc.uri)

  return collectInlineOverrideScopes(scan, name)
    .filter((scope) => offset > scope.start && offset < scope.end)
    .sort((a, b) => a.start - b.start)
    .reduce((key, scope) => joinStateScopeKey(key, scope.host?.name ?? "", scope.target), name)
}
