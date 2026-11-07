import {
  BUILTIN_TAGS,
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  NAME_ATTRIBUTE,
  REFERENCE_SEPARATORS,
  ReferenceType,
  ROOT_TAG,
  getOverrideTarget,
  isBindingExpression,
  parseBindingExpression,
  parseSoleExpression,
} from "@heleonix/hx-language"
import { IXmlAttribute, IXmlScan, IXmlTag, XmlAttributeKind } from "@heleonix/hx-compiler-core"
import { Diagnostic, DiagnosticSeverity } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { DefinitionIndex } from "../../index/DefinitionIndex"
import { makeDiagnostic } from "../../lsp/makeDiagnostic"
import { extractDefinitionName } from "../jsonc/extractDefinitionName"
import { extractHeadSegment } from "../../references/extractHeadSegment"
import { collectInlineOverrideScopes, findScopeOwnerAt } from "../../references/collectInlineOverrideScopes"
import { validateReference } from "../../references/validateReference"
import { splitComponentPrefix } from "../../references/splitComponentPrefix"
import { COMPONENT_MESSAGES } from "./componentMessages"
import { collectCurrentComponents } from "./collectCurrentComponents"

export function diagnoseComponent(
  doc: TextDocument,
  scan: IXmlScan,
  index: DefinitionIndex,
  refSeverity: DiagnosticSeverity | undefined,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = []
  const length = doc.getText().length
  const components = collectCurrentComponents(doc)
  const openTags: string[] = []

  // A state binding inside an inline `<target:Component>` override reads from that
  // override's own scope, not the enclosing component (see inlineOverrideScopes).
  const scopes = collectInlineOverrideScopes(scan, extractDefinitionName(doc.uri))
  const resolveBindingComponents = (offset: number): readonly string[] => {
    const owner = findScopeOwnerAt(offset, scopes)

    return owner ? [owner] : components
  }

  for (const tag of scan.tags) {
    if (tag.closing) {
      openTags.pop()
      continue
    }

    // An inline `<target:Component>` override: validate the target against the
    // enclosing usage's definition rather than treating it as a component tag.
    const inlineTarget = getOverrideTarget(tag.name)

    if (inlineTarget !== undefined) {
      validateInlineOverride(doc, tag, inlineTarget, openTags[openTags.length - 1], index, refSeverity, diagnostics)

      if (!tag.selfClosing) {
        openTags.push(tag.name)
      }

      continue
    }

    for (const attr of tag.attrs) {
      const overrideTarget = attr.name ? getOverrideTarget(attr.name) : undefined

      if (overrideTarget !== undefined) {
        validateOverrideAttribute(doc, tag.name, overrideTarget, attr, length, index, refSeverity, diagnostics)
        continue
      }

      if (attr.name && attr.name !== NAME_ATTRIBUTE) {
        validatePropertyName(doc, tag.name, attr.name, attr.nameStart, attr.nameEnd, index, refSeverity, diagnostics)
      }

      // Only a braced value is an expression; quoted text is a static string
      // and a value-less flag stands for `true`, so neither resolves anything.
      if (attr.name === NAME_ATTRIBUTE || attr.kind !== "expression" || attr.valueStart === undefined) {
        continue
      }

      if (attr.unterminated) {
        diagnostics.push(
          createError(doc, attr.valueStart, attr.valueEnd ?? length, COMPONENT_MESSAGES.unterminatedAttributeValue),
        )
        continue
      }

      if (attr.value) {
        validateBinding(
          doc,
          attr.value,
          attr.valueStart,
          attr.valueEnd ?? attr.valueStart,
          resolveBindingComponents(attr.valueStart),
          index,
          refSeverity,
          diagnostics,
        )
      }
    }

    if (!tag.selfClosing) {
      openTags.push(tag.name)
    }
  }

  // Static text binds as a string literal; only a text run that is one
  // `{...}` expression carries references to resolve.
  for (const node of scan.texts) {
    const expression = parseSoleExpression(node.value)

    if (expression) {
      validateBinding(
        doc,
        expression.text.trim(),
        node.start + expression.start,
        node.start + expression.end,
        resolveBindingComponents(node.start + expression.start),
        index,
        refSeverity,
        diagnostics,
      )
    }
  }

  return diagnostics
}

function validateBinding(
  doc: TextDocument,
  raw: string,
  start: number,
  end: number,
  components: readonly string[],
  index: DefinitionIndex,
  refSeverity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  if (!raw) {
    return
  }

  if (!isBindingExpression(raw)) {
    out.push(createError(doc, start, end, COMPONENT_MESSAGES.invalidBindingExpression(raw)))
    return
  }

  const expression = parseBindingExpression(raw)

  if (expression.type === "dictionary") {
    resolveRef(doc, expression.value, start, end, "dictionary", index, refSeverity, out)
  } else if (expression.type === "config") {
    resolveRef(doc, expression.value, start, end, "config", index, refSeverity, out)
  } else {
    validateStateValue(doc, expression.value, start, end, components, index, refSeverity, out)
  }
}

function validateStateValue(
  doc: TextDocument,
  value: string,
  start: number,
  end: number,
  components: readonly string[],
  index: DefinitionIndex,
  severity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  if (severity === undefined) {
    return
  }

  const { prefix, path } = splitComponentPrefix(value)
  const head = extractHeadSegment(path)

  if (!head) {
    return
  }

  const targets = resolveTargets(components, prefix, index)

  if (!targets) {
    out.push(makeDiagnostic(doc, start, end, COMPONENT_MESSAGES.unknownComponent(prefix), severity))
    return
  }

  const pool = collectPropertyPool(targets, (component) => index.getIncomingProperties(component))

  if (pool.length === 0 || pool.some((property) => extractHeadSegment(property) === head)) {
    return
  }

  const message = prefix
    ? COMPONENT_MESSAGES.unknownComponentProperty(prefix, path)
    : COMPONENT_MESSAGES.unknownStateProperty(path)
  out.push(makeDiagnostic(doc, start, end, message, severity))
}

function validatePropertyName(
  doc: TextDocument,
  tagName: string,
  attrName: string,
  start: number,
  end: number,
  index: DefinitionIndex,
  severity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  if (severity === undefined || tagName === ROOT_TAG || BUILTIN_TAGS.has(tagName)) {
    return
  }

  // Native/unknown tags are validated by the shared analyzer (an open
  // component's known attributes are value-checked, the rest allowed).
  if (!index.isComponent(tagName)) {
    return
  }

  const { prefix, path } = splitComponentPrefix(attrName)
  const head = extractHeadSegment(path)

  if (!head) {
    return
  }

  const targets = resolveTargets([tagName], prefix, index)

  if (!targets) {
    out.push(makeDiagnostic(doc, start, end, COMPONENT_MESSAGES.unknownComponent(prefix), severity))
    return
  }

  for (const target of targets) {
    if (!index.isComponent(target)) {
      return
    }
  }

  const pool = collectPropertyPool(targets, (component) => index.getConsumedProperties(component))

  if (pool.some((property) => extractHeadSegment(property) === head)) {
    return
  }

  const message = prefix
    ? COMPONENT_MESSAGES.unknownComponentProperty(prefix, path)
    : COMPONENT_MESSAGES.unknownProperty(tagName, path)
  out.push(makeDiagnostic(doc, start, end, message, severity))
}

function validateOverrideAttribute(
  doc: TextDocument,
  tagName: string,
  target: string,
  attr: IXmlAttribute,
  length: number,
  index: DefinitionIndex,
  severity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  validateOverrideTarget(doc, tagName, target, attr.nameStart, attr.nameEnd, index, severity, out)

  // A value-less override leaves its target rendering nothing, which is legal.
  if (attr.kind === "flag" || attr.value === undefined || attr.valueStart === undefined) {
    return
  }

  if (attr.unterminated) {
    out.push(createError(doc, attr.valueStart, attr.valueEnd ?? length, COMPONENT_MESSAGES.unterminatedAttributeValue))
    return
  }

  validateOverrideValue(
    doc,
    attr.kind,
    attr.value,
    attr.valueStart,
    attr.valueEnd ?? attr.valueStart,
    index,
    severity,
    out,
  )
}

function validateInlineOverride(
  doc: TextDocument,
  tag: IXmlTag,
  target: string,
  hostTag: string | undefined,
  index: DefinitionIndex,
  severity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  for (const attr of tag.attrs) {
    if (attr.name) {
      out.push(createError(doc, attr.nameStart, attr.nameEnd, COMPONENT_MESSAGES.overrideTagAttributes))
      break
    }
  }

  if (hostTag === undefined || hostTag === ROOT_TAG) {
    out.push(createError(doc, tag.nameStart, tag.nameEnd, COMPONENT_MESSAGES.overrideTagWithoutHost))
    return
  }

  validateOverrideTarget(doc, hostTag, target, tag.nameStart, tag.nameEnd, index, severity, out)
}

function validateOverrideTarget(
  doc: TextDocument,
  tagName: string,
  target: string,
  start: number,
  end: number,
  index: DefinitionIndex,
  severity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  if (severity === undefined || tagName === ROOT_TAG || BUILTIN_TAGS.has(tagName) || !index.isComponent(tagName)) {
    return
  }

  const segments = target.split(COMPONENT_NAME_SEGMENT_SEPARATOR).filter(Boolean)

  if (segments.length === 0) {
    return
  }

  const result = index.resolveOverrideChain([tagName], segments)

  if (result.status === "ambiguous") {
    out.push(
      makeDiagnostic(doc, start, end, COMPONENT_MESSAGES.ambiguousOverrideTarget(result.segment, tagName), severity),
    )
  } else if (result.status === "unknown") {
    out.push(makeDiagnostic(doc, start, end, COMPONENT_MESSAGES.unknownOverrideTarget(target, tagName), severity))
  }
}

function validateOverrideValue(
  doc: TextDocument,
  kind: XmlAttributeKind,
  raw: string,
  start: number,
  end: number,
  index: DefinitionIndex,
  severity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  const value = raw.trim()

  if (!value) {
    return
  }

  // Quoted text names the replacement component directly.
  if (kind === "literal") {
    validateOverrideComponent(doc, value, start, end, index, severity, out)

    return
  }

  if (!isBindingExpression(value)) {
    out.push(createError(doc, start, end, COMPONENT_MESSAGES.invalidBindingExpression(value)))
    return
  }

  const expression = parseBindingExpression(value)

  if (expression.type === "dictionary") {
    resolveRef(doc, expression.value, start, end, "dictionary", index, severity, out)
    return
  }

  if (expression.type === "config") {
    resolveRef(doc, expression.value, start, end, "config", index, severity, out)
    return
  }

  validateOverrideComponent(doc, expression.value, start, end, index, severity, out)
}

function validateOverrideComponent(
  doc: TextDocument,
  name: string,
  start: number,
  end: number,
  index: DefinitionIndex,
  severity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  if (severity !== undefined && /^[A-Z]/.test(name) && !index.isComponent(name)) {
    out.push(makeDiagnostic(doc, start, end, COMPONENT_MESSAGES.unknownOverrideComponent(name), severity))
  }
}

function resolveTargets(starts: readonly string[], prefix: string, index: DefinitionIndex): Set<string> | undefined {
  if (!prefix) {
    return new Set(starts)
  }

  const segments = prefix.split(COMPONENT_NAME_SEGMENT_SEPARATOR).filter(Boolean)
  const targets = index.resolveControlChain(starts, segments)

  return targets.size === 0 ? undefined : targets
}

function collectPropertyPool(
  components: Iterable<string>,
  propertiesOf: (component: string) => readonly string[],
): string[] {
  const pool: string[] = []

  for (const component of components) {
    pool.push(...propertiesOf(component))
  }

  return pool
}

function resolveRef(
  doc: TextDocument,
  ref: string,
  start: number,
  end: number,
  kind: ReferenceType,
  index: DefinitionIndex,
  refSeverity: DiagnosticSeverity | undefined,
  out: Diagnostic[],
): void {
  if (refSeverity === undefined) {
    return
  }

  const split = ref.lastIndexOf(REFERENCE_SEPARATORS[kind])

  if (split <= 0) {
    return
  }

  const message = validateReference(kind, ref.slice(0, split), ref.slice(split + 1), index)

  if (message) {
    out.push(makeDiagnostic(doc, start, end, message, refSeverity))
  }
}

function createError(doc: TextDocument, start: number, end: number, message: string): Diagnostic {
  return makeDiagnostic(doc, start, end, message, DiagnosticSeverity.Error)
}
