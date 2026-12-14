import { BlockCompiler, ICompilerOptions } from "@heleonix/hx-compiler-core"
import type { IBlock, IBlockDocument, IBlockNode, IFrontmatterDocument } from "@heleonix/hx-compiler-core"
import {
  parseQualifierName,
  parseQualifierUsage,
  SCOPE_QUALIFIER,
  setStyleDeclaration,
  splitOnTopLevel,
  stringifyRuleKey,
  type DimensionUsage,
  type IDimension,
  type IQualifierUsage,
  type IStyleDeclarations,
  type IStyleDefinition,
  type IStyleRules,
  type Kind,
} from "@heleonix/hx-language"
import { Errors } from "./errors/Errors"
import { HeleonixStyleCompilerError } from "./errors/HeleonixStyleCompilerError"

const HX_PREFIX = "@hx-"
const MEDIA_PRELUDE = "@media"
const KEYFRAMES_PRELUDE = "@keyframes"

type Segment =
  | { readonly type: "qualifier"; readonly usage: IQualifierUsage }
  | { readonly type: "element"; readonly usage: IQualifierUsage }
  | { readonly type: "media"; readonly query: string }
  | { readonly type: "style"; readonly forPath: string }
  | { readonly type: "keyframes"; readonly name: string }

interface StyleOutput {
  rules: Map<string, IStyleDeclarations>
  keyframes: Record<string, Record<string, IStyleDeclarations>>
  applies: Record<string, string[]>
}

export class StyleCompiler extends BlockCompiler<IStyleDefinition> {
  protected get kind(): Kind {
    return "style"
  }

  protected compileDocument(
    document: IBlockDocument,
    header: IFrontmatterDocument,
    dimension: IDimension,
    options: ICompilerOptions,
  ): IStyleDefinition {
    const output: StyleOutput = { rules: new Map(), keyframes: {}, applies: {} }

    walk(document.nodes, [], output)

    const definition: IStyleDefinition = {
      name: options.name ?? "",
      dimension,
      usage: normalizeUsage(header.frontmatter["usage"]),
      rules: flattenRules(output.rules),
    }

    if (Object.keys(output.keyframes).length > 0) {
      definition.keyframes = output.keyframes
    }

    if (Object.keys(output.applies).length > 0) {
      definition.applies = output.applies
    }

    return definition
  }
}

function walk(nodes: IBlockNode[], chain: Segment[], output: StyleOutput): void {
  for (const node of nodes) {
    if (node.kind === "declaration") {
      const signature = composeSignature(chain)
      let declarations = output.rules.get(signature)

      if (!declarations) {
        declarations = []
        output.rules.set(signature, declarations)
      }

      setStyleDeclaration(declarations, node.name, node.value)
    } else if (node.kind === "statement") {
      applyStatement(node.text, chain, output)
    } else {
      walkBlock(node, chain, output)
    }
  }
}

function walkBlock(block: IBlock, chain: Segment[], output: StyleOutput): void {
  const segment = parsePrelude(block.prelude)

  if (segment.type === "keyframes") {
    output.keyframes[segment.name] = collectFrames(block.nodes)

    return
  }

  walk(block.nodes, [...chain, segment], output)
}

function applyStatement(text: string, chain: Segment[], output: StyleOutput): void {
  const token = parseQualifierUsage(text).args["token"]

  if (token === undefined) {
    return
  }

  ;(output.applies[composeSignature(chain)] ??= []).push(token)
}

function composeSignature(chain: Segment[]): string {
  const usages: IQualifierUsage[] = []
  const mediaQueries: string[] = []
  let styleIndex = -1
  let mediaIndex = -1
  let element: IQualifierUsage | undefined

  for (const segment of chain) {
    if (segment.type === "style") {
      if (styleIndex < 0) {
        styleIndex = usages.length
        usages.push({ name: SCOPE_QUALIFIER, args: { for: segment.forPath } })
      } else {
        usages[styleIndex].args["for"] += `.${segment.forPath}`
      }
    } else if (segment.type === "media") {
      if (mediaIndex < 0) {
        mediaIndex = usages.length
        usages.push({ name: "Media", args: { query: "" } })
      }

      mediaQueries.push(segment.query)
    } else if (segment.type === "element") {
      if (element) {
        throw new HeleonixStyleCompilerError(Errors.multiplePseudoElements, segment.usage.name, element.name)
      }

      element = segment.usage
    } else if (segment.type === "qualifier") {
      usages.push(segment.usage)
    }
  }

  if (mediaIndex >= 0) {
    usages[mediaIndex].args["query"] = canonicalizeMediaQuery(mediaQueries.join(" and "))
  }

  if (element) {
    usages.push(element)
  }

  return stringifyRuleKey(usages)
}

function parsePrelude(prelude: string): Segment {
  if (prelude.charAt(0) === ":") {
    const isElement = prelude.charAt(1) === ":"
    const body = prelude.replace(/^:+/, "")
    const open = body.indexOf("(")
    const name = parseQualifierName(open < 0 ? body : body.slice(0, open))
    const usage: IQualifierUsage =
      open < 0 ? { name, args: {} } : { name, args: {}, positional: body.slice(open + 1, body.lastIndexOf(")")).trim() }

    return { type: isElement ? "element" : "qualifier", usage }
  }

  if (prelude === MEDIA_PRELUDE || prelude.startsWith(`${MEDIA_PRELUDE} `) || prelude.startsWith(`${MEDIA_PRELUDE}(`)) {
    return { type: "media", query: prelude.slice(MEDIA_PRELUDE.length).trim() }
  }

  if (prelude === KEYFRAMES_PRELUDE || prelude.startsWith(`${KEYFRAMES_PRELUDE} `)) {
    return { type: "keyframes", name: prelude.slice(KEYFRAMES_PRELUDE.length).trim() }
  }

  if (prelude.startsWith(HX_PREFIX)) {
    const usage = parseQualifierUsage(prelude.slice(HX_PREFIX.length))

    return usage.name === "style"
      ? { type: "style", forPath: usage.args["for"] ?? "" }
      : { type: "qualifier", usage: { ...usage, name: parseQualifierName(usage.name) } }
  }

  if (prelude.charAt(0) === "@") {
    throw new HeleonixStyleCompilerError(Errors.unsupportedAtRule, prelude.slice(1).split(/[\s(]/, 1)[0])
  }

  throw new HeleonixStyleCompilerError(Errors.unexpectedBlock, prelude)
}

function collectFrames(nodes: IBlockNode[]): Record<string, IStyleDeclarations> {
  const frames: Record<string, IStyleDeclarations> = {}

  for (const node of nodes) {
    if (node.kind !== "block") {
      continue
    }

    const declarations: IStyleDeclarations = []

    for (const child of node.nodes) {
      if (child.kind === "declaration") {
        setStyleDeclaration(declarations, child.name, child.value)
      }
    }

    frames[node.prelude] = declarations
  }

  return frames
}

function flattenRules(rules: ReadonlyMap<string, IStyleDeclarations>): IStyleRules {
  const flat: IStyleRules = []

  for (const [signature, declarations] of rules) {
    flat.push(signature, declarations)
  }

  return flat
}

function canonicalizeMediaQuery(query: string): string {
  const normalized = query
    .replace(/\s+/g, " ")
    .replace(/\s*:\s*/g, ":")
    .replace(/\s*,\s*/g, ",")
    .trim()

  return splitOnTopLevel(normalized, ",")
    .map((part) =>
      splitOnTopLevel(part.trim(), " and ")
        .map((operand) => operand.trim())
        .sort()
        .join(" and "),
    )
    .join(",")
}

function normalizeUsage(raw: string | undefined): DimensionUsage | undefined {
  return raw === "extend" ? "extend" : raw === "override" ? "override" : undefined
}
