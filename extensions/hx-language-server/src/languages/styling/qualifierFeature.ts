import { CompletionItem, CompletionItemKind, Hover, MarkupKind } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import {
  CONTROL_WILDCARD,
  findOnTopLevel,
  formatQualifierName,
  NATIVE_QUALIFIERS,
  parseQualifierName,
  SCOPE_QUALIFIER,
  splitOnTopLevel,
} from "@heleonix/hx-language"
import type { IMemberType, IQualifierDefinition, MemberRole } from "@heleonix/hx-language"
import { createCompletionItem } from "../../lsp/createCompletionItem"
import { createReplaceRange } from "../../lsp/createReplaceRange"
import { completeRoleText } from "../component/componentCompletion"
import { resolvePatternTargets } from "../component/resolvePatternTargets"
import type { ILanguageContext } from "../ILanguageContext"

const NAME = /@hx-([A-Za-z-]*)$/
const CALL = /@hx-([A-Za-z][A-Za-z-]*)\(([^)]*)$/
const TOKEN_CHAR = /[@A-Za-z-]/
const ROLE_TYPE: Record<MemberRole, string> = {
  statePath: "StatePath",
  stateTarget: "StateTarget",
  eventPath: "EventPath",
  eventName: "EventName",
  statePattern: "StatePattern",
  eventPattern: "EventPattern",
  handledValue: "HandledValue",
  actionName: "ActionName",
  bindingSource: "BindingSource",
}

type Context =
  | { kind: "name"; partial: string }
  | { kind: "arg-name"; qualifier: string; partial: string }
  | { kind: "arg-value"; qualifier: string; arg: string; inBrace: boolean; inner: string }

// A binding source in an argument's braces is left to the completion every
// `{...}` of a style gets, unless the argument offers its own values.
export function completeQualifier(
  doc: TextDocument,
  offset: number,
  languageContext: ILanguageContext,
  componentName: string,
): CompletionItem[] | undefined {
  const context = findContextAt(doc.getText(), offset)
  const { qualifiers } = languageContext

  if (!context) {
    return undefined
  }

  if (context.kind === "name") {
    const range = createReplaceRange(doc, offset, context.partial.length)

    return qualifiers
      .filter((q) => !NATIVE_QUALIFIERS.has(q.name))
      .map((q) => createCompletionItem(formatQualifierName(q.name), CompletionItemKind.Keyword, range))
  }

  // `@hx-style(for: ...)` scope paths route to the component's control tree even
  // when no `Style` qualifier class is registered (the construct is compiled and
  // validated by the analyzer regardless).
  if (context.kind === "arg-value" && context.qualifier === SCOPE_QUALIFIER && context.arg === "for") {
    return completeScopePath(doc, offset, context.inner, languageContext, componentName)
  }

  const qualifier = qualifiers.find((q) => q.name === context.qualifier)

  if (!qualifier) {
    return undefined
  }

  if (context.kind === "arg-name") {
    const range = createReplaceRange(doc, offset, context.partial.length)

    return qualifier.args.map((arg) =>
      createCompletionItem(arg.name, CompletionItemKind.Property, range, formatArgSignature(arg)),
    )
  }

  const arg = qualifier.args.find((a) => a.name === context.arg)

  // Static text naming an event or a path, as the styled component's template reads it.
  if (arg?.role && arg.role !== "bindingSource" && !context.inBrace) {
    return completeRoleText(doc, offset, context.inner, arg.role, componentName, languageContext)
  }

  if (arg?.enumValues && context.inBrace && (context.inner === "" || context.inner.startsWith("'"))) {
    const range = createReplaceRange(doc, offset, context.inner.length)

    return arg.enumValues.map((value) => createCompletionItem(`'${value}'`, CompletionItemKind.EnumMember, range))
  }

  return undefined
}

// A scope path steps one template level a segment: what the level the path has
// reached so far builds - its controls by name, its components by tag - and `*`.
function completeScopePath(
  doc: TextDocument,
  offset: number,
  inner: string,
  languageContext: ILanguageContext,
  componentName: string,
): CompletionItem[] {
  const dot = inner.lastIndexOf(".")
  const partial = inner.slice(dot + 1)
  const range = createReplaceRange(doc, offset, partial.length)
  const reached = resolvePatternTargets(
    languageContext,
    [componentName],
    dot < 0 ? [] : inner.slice(0, dot).split(".").filter(Boolean),
  )
  const kinds = new Map<string, CompletionItemKind>()

  for (const key of reached) {
    for (const name of languageContext.controls.get(key)?.keys() ?? []) {
      kinds.set(name, CompletionItemKind.Field)
    }
  }

  for (const key of reached) {
    for (const tag of languageContext.tags.get(key) ?? []) {
      if (!kinds.has(tag)) {
        kinds.set(tag, CompletionItemKind.Class)
      }
    }
  }

  kinds.set(CONTROL_WILDCARD, CompletionItemKind.Operator)

  return [...kinds]
    .filter(([label]) => label.startsWith(partial))
    .map(([label, kind]) => createCompletionItem(label, kind, range))
}

export function hoverQualifier(
  doc: TextDocument,
  offset: number,
  qualifiers: readonly IQualifierDefinition[],
): Hover | null {
  const name = readQualifierNameAt(doc.getText(), offset)
  const qualifier = name === undefined ? undefined : qualifiers.find((q) => q.name === name)

  if (!qualifier) {
    return null
  }

  const params = qualifier.args.map(formatArgSignature).join(", ")
  const lines = ["```ts", `@hx-${formatQualifierName(qualifier.name)}(${params})`, "```"]

  for (const arg of qualifier.args) {
    if (arg.docs) {
      lines.push(`- \`${arg.name}\` — ${arg.docs}`)
    }
  }

  return { contents: { kind: MarkupKind.Markdown, value: lines.join("\n") } }
}

function readQualifierNameAt(text: string, offset: number): string | undefined {
  let start = offset

  while (start > 0 && TOKEN_CHAR.test(text.charAt(start - 1))) {
    start -= 1
  }

  let end = offset

  while (end < text.length && TOKEN_CHAR.test(text.charAt(end))) {
    end += 1
  }

  const match = /^@hx-([A-Za-z][A-Za-z-]*)$/.exec(text.slice(start, end))

  return match ? parseQualifierName(match[1]) : undefined
}

function formatArgSignature(arg: IMemberType): string {
  const type = arg.role
    ? ROLE_TYPE[arg.role]
    : arg.kind === "enum"
      ? (arg.enumValues ?? []).map((value) => `'${value}'`).join(" | ")
      : arg.kind

  return `${arg.name}${arg.optional ? "?" : ""}: ${type}`
}

function findContextAt(text: string, offset: number): Context | undefined {
  const boundary = Math.max(
    text.lastIndexOf("\n", offset - 1),
    text.lastIndexOf("\r", offset - 1),
    text.lastIndexOf(";", offset - 1),
  )
  const window = text.slice(boundary + 1, offset)

  const name = NAME.exec(window)

  if (name) {
    return { kind: "name", partial: name[1] }
  }

  const call = CALL.exec(window)

  if (!call) {
    return undefined
  }

  const qualifier = parseQualifierName(call[1])
  const args = splitOnTopLevel(call[2], ",")
  const lastArg = args[args.length - 1]
  const colon = findOnTopLevel(lastArg, ":")

  if (colon < 0) {
    return { kind: "arg-name", qualifier, partial: lastArg.trim() }
  }

  const rawValue = lastArg.slice(colon + 1)
  const brace = rawValue.lastIndexOf("{")

  return {
    kind: "arg-value",
    qualifier,
    arg: lastArg.slice(0, colon).trim(),
    inBrace: brace >= 0,
    inner: brace >= 0 ? rawValue.slice(brace + 1) : rawValue.trimStart(),
  }
}
