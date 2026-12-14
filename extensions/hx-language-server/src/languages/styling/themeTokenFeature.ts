import { CompletionItem, CompletionItemKind, Hover, MarkupKind } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { createCompletionItem } from "../../lsp/createCompletionItem"
import { createReplaceRange } from "../../lsp/createReplaceRange"

const PATH_CHAR = /[A-Za-z0-9_.]/

export function completeThemeToken(
  doc: TextDocument,
  offset: number,
  themeTokens: ReadonlyMap<string, string>,
): CompletionItem[] | undefined {
  const typed = readThemePrefixAt(doc.getText(), offset)

  if (typed === undefined) {
    return undefined
  }

  const lastDot = typed.lastIndexOf(".")
  const committed = lastDot >= 0 ? typed.slice(0, lastDot + 1) : ""
  const partial = lastDot >= 0 ? typed.slice(lastDot + 1) : typed
  const segments = new Map<string, string | undefined>()

  for (const [path, value] of themeTokens) {
    if (!path.startsWith(committed)) {
      continue
    }

    const rest = path.slice(committed.length)

    if (rest === "") {
      continue
    }

    const dot = rest.indexOf(".")
    const segment = dot >= 0 ? rest.slice(0, dot) : rest

    if (!segments.has(segment)) {
      segments.set(segment, dot >= 0 ? undefined : value)
    }
  }

  const range = createReplaceRange(doc, offset, partial.length)

  return [...segments].map(([segment, value]) =>
    value === undefined
      ? createCompletionItem(segment, CompletionItemKind.Module, range)
      : { ...createCompletionItem(segment, CompletionItemKind.Field, range), detail: value },
  )
}

export function hoverThemeToken(
  doc: TextDocument,
  offset: number,
  themeTokens: ReadonlyMap<string, string>,
): Hover | null {
  const text = doc.getText()
  const path = readThemePathAt(text, offset)

  if (path === undefined || !themeTokens.has(path)) {
    return null
  }

  const value = themeTokens.get(path) as string
  const lines = ["```css", `{$${path}}: ${value};`, "```"]
  const chain = resolveAliasChain(path, themeTokens)

  if (chain.length > 1) {
    const terminal = themeTokens.get(chain[chain.length - 1])
    lines.push(`Resolves to \`${terminal}\` via ${chain.join(" → ")}`)
  }

  return { contents: { kind: MarkupKind.Markdown, value: lines.join("\n") } }
}

function readThemePrefixAt(text: string, offset: number): string | undefined {
  let start = offset

  while (start > 0 && PATH_CHAR.test(text.charAt(start - 1))) {
    start -= 1
  }

  return text.charAt(start - 1) === "$" && text.charAt(start - 2) === "{" ? text.slice(start, offset) : undefined
}

function readThemePathAt(text: string, offset: number): string | undefined {
  const prefix = readThemePrefixAt(text, offset)
  let end = offset

  while (prefix !== undefined && end < text.length && PATH_CHAR.test(text.charAt(end))) {
    end += 1
  }

  return prefix === undefined ? undefined : prefix + text.slice(offset, end)
}

function resolveAliasChain(path: string, themeTokens: ReadonlyMap<string, string>): string[] {
  const chain = [path]
  const seen = new Set([path])
  let current = path

  for (;;) {
    const alias = parsePureAlias(themeTokens.get(current))

    if (!alias || seen.has(alias)) {
      break
    }

    chain.push(alias)
    seen.add(alias)
    current = alias
  }

  return chain
}

function parsePureAlias(value: string | undefined): string | undefined {
  const match = value ? /^\{\$([A-Za-z0-9_.]+)\}$/.exec(value.trim()) : null

  return match ? match[1] : undefined
}
