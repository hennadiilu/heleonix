import {
  NAME_ATTRIBUTE,
  ROOT_TAG,
  getOverrideTarget,
  isBindingExpression,
  parseSoleExpression,
} from "@heleonix/hx-language"
import { IXmlScan, IXmlTag } from "@heleonix/hx-compiler-core"
import { Diagnostic, DiagnosticSeverity } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { makeDiagnostic } from "../../lsp/makeDiagnostic"
import { COMPONENT_MESSAGES } from "./componentMessages"

/**
 * The syntax errors of a template as the document stands - what references and types mean is the analyzer's to
 * report: an unterminated value, a braced value that is no binding expression, an inline override written wrong.
 */
export function diagnoseComponent(doc: TextDocument, scan: IXmlScan): Diagnostic[] {
  const diagnostics: Diagnostic[] = []
  const length = doc.getText().length
  const openTags: string[] = []

  for (const tag of scan.tags) {
    if (tag.closing) {
      openTags.pop()
      continue
    }

    if (getOverrideTarget(tag.name) !== undefined) {
      diagnoseInlineOverride(doc, tag, openTags[openTags.length - 1], diagnostics)
    } else {
      for (const attr of tag.attrs) {
        if (attr.name === NAME_ATTRIBUTE || attr.kind === "flag" || attr.valueStart === undefined) {
          continue
        }

        const end = attr.valueEnd ?? length

        if (attr.unterminated) {
          diagnostics.push(createError(doc, attr.valueStart, end, COMPONENT_MESSAGES.unterminatedAttributeValue))
        } else if (attr.kind === "expression" && attr.value?.trim() && !isBindingExpression(attr.value.trim())) {
          diagnostics.push(
            createError(doc, attr.valueStart, end, COMPONENT_MESSAGES.invalidBindingExpression(attr.value.trim())),
          )
        }
      }
    }

    if (!tag.selfClosing) {
      openTags.push(tag.name)
    }
  }

  // Static text binds as a string literal; only a text run that is one
  // `{...}` expression carries a binding to parse.
  for (const node of scan.texts) {
    const expression = parseSoleExpression(node.value)
    const raw = expression?.text.trim()

    if (expression && raw && !isBindingExpression(raw)) {
      diagnostics.push(
        createError(
          doc,
          node.start + expression.start,
          node.start + expression.end,
          COMPONENT_MESSAGES.invalidBindingExpression(raw),
        ),
      )
    }
  }

  return diagnostics
}

function diagnoseInlineOverride(
  doc: TextDocument,
  tag: IXmlTag,
  hostTag: string | undefined,
  diagnostics: Diagnostic[],
): void {
  const attr = tag.attrs.find((candidate) => candidate.name)

  if (attr) {
    diagnostics.push(createError(doc, attr.nameStart, attr.nameEnd, COMPONENT_MESSAGES.overrideTagAttributes))
  }

  if (hostTag === undefined || hostTag === ROOT_TAG) {
    diagnostics.push(createError(doc, tag.nameStart, tag.nameEnd, COMPONENT_MESSAGES.overrideTagWithoutHost))
  }
}

function createError(doc: TextDocument, start: number, end: number, message: string): Diagnostic {
  return makeDiagnostic(doc, start, end, message, DiagnosticSeverity.Error)
}
