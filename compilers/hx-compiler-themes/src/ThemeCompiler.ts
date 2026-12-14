import { BlockCompiler, ICompilerOptions } from "@heleonix/hx-compiler-core"
import type { IBlock, IBlockDocument, IBlockNode, IFrontmatterDocument } from "@heleonix/hx-compiler-core"
import { findStyleDeclaration, setStyleDeclaration } from "@heleonix/hx-language"
import type {
  DimensionUsage,
  IDimension,
  IStyleDeclarations,
  IThemeDefinition,
  IThemeTokenGroup,
  Kind,
} from "@heleonix/hx-language"
import { Errors } from "./errors/Errors"
import { HeleonixThemeCompilerError } from "./errors/HeleonixThemeCompilerError"

const FONT_FACE_PRELUDE = "@font-face"
const KEYFRAMES_PRELUDE = "@keyframes"
const COUNTER_STYLE_PRELUDE = "@counter-style"
const FONT_FACE_IDENTITY = ["font-family", "font-weight", "font-style", "font-stretch", "unicode-range"]

interface Artifacts {
  keyframes: Record<string, Record<string, IStyleDeclarations>>
  fontFaces: Record<string, IStyleDeclarations>
  counterStyles: Record<string, IStyleDeclarations>
}

export class ThemeCompiler extends BlockCompiler<IThemeDefinition> {
  protected get kind(): Kind {
    return "theme"
  }

  protected compileDocument(
    document: IBlockDocument,
    header: IFrontmatterDocument,
    dimension: IDimension,
    options: ICompilerOptions,
  ): IThemeDefinition {
    const tokens: IThemeTokenGroup = {}
    const artifacts: Artifacts = { keyframes: {}, fontFaces: {}, counterStyles: {} }

    buildTree(document.nodes, tokens, artifacts)

    const definition: IThemeDefinition = {
      name: options.name ?? "",
      dimension,
      usage: normalizeUsage(header.frontmatter["usage"]),
      tokens,
    }

    const base = header.frontmatter["base"]

    if (base) {
      definition.base = base
    }

    if (Object.keys(artifacts.keyframes).length > 0) {
      definition.keyframes = artifacts.keyframes
    }

    if (Object.keys(artifacts.fontFaces).length > 0) {
      definition.fontFaces = artifacts.fontFaces
    }

    if (Object.keys(artifacts.counterStyles).length > 0) {
      definition.counterStyles = artifacts.counterStyles
    }

    return definition
  }
}

function buildTree(nodes: IBlockNode[], group: IThemeTokenGroup, artifacts: Artifacts): void {
  for (const node of nodes) {
    if (node.kind === "declaration") {
      if (node.name in group) {
        throw new HeleonixThemeCompilerError(Errors.duplicateToken, node.name)
      }

      group[node.name] = node.value
    } else if (node.kind === "statement") {
      throw new HeleonixThemeCompilerError(Errors.unexpectedStatement, node.text)
    } else {
      buildBlock(node, group, artifacts)
    }
  }
}

function buildBlock(block: IBlock, group: IThemeTokenGroup, artifacts: Artifacts): void {
  const prelude = block.prelude

  if (prelude === FONT_FACE_PRELUDE) {
    const descriptors = collectDeclarations(block.nodes)

    register(artifacts.fontFaces, "font-face", computeFontFaceIdentity(descriptors), descriptors)

    return
  }

  if (prelude.startsWith(`${KEYFRAMES_PRELUDE} `)) {
    register(
      artifacts.keyframes,
      "keyframes",
      prelude.slice(KEYFRAMES_PRELUDE.length).trim(),
      collectFrames(block.nodes),
    )

    return
  }

  if (prelude.startsWith(`${COUNTER_STYLE_PRELUDE} `)) {
    register(
      artifacts.counterStyles,
      "counter-style",
      prelude.slice(COUNTER_STYLE_PRELUDE.length).trim(),
      collectDeclarations(block.nodes),
    )

    return
  }

  if (prelude.charAt(0) === "@") {
    throw new HeleonixThemeCompilerError(Errors.unsupportedAtRule, prelude.slice(1).split(/[\s(]/, 1)[0])
  }

  if (prelude.charAt(0) === ":") {
    throw new HeleonixThemeCompilerError(Errors.unexpectedBlock, prelude)
  }

  buildTree(block.nodes, ensureGroup(group, prelude), artifacts)
}

function ensureGroup(parent: IThemeTokenGroup, name: string): IThemeTokenGroup {
  const existing = parent[name]

  if (existing === undefined) {
    const created: IThemeTokenGroup = {}
    parent[name] = created

    return created
  }

  if (typeof existing === "string") {
    throw new HeleonixThemeCompilerError(Errors.duplicateToken, name)
  }

  return existing
}

function register<T>(target: Record<string, T>, artifact: string, name: string, value: T): void {
  if (name in target) {
    throw new HeleonixThemeCompilerError(Errors.duplicateArtifact, artifact, name)
  }

  target[name] = value
}

function computeFontFaceIdentity(descriptors: IStyleDeclarations): string {
  return FONT_FACE_IDENTITY.flatMap((name) => {
    const value = findStyleDeclaration(descriptors, name)

    return value === undefined ? [] : [`${name}: ${normalizeDescriptor(value)}`]
  }).join("; ")
}

function normalizeDescriptor(value: string): string {
  return value
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .replace(/\s*,\s*/g, ",")
    .replace(/\s+/g, " ")
    .toLowerCase()
}

function collectDeclarations(nodes: IBlockNode[]): IStyleDeclarations {
  const declarations: IStyleDeclarations = []

  for (const node of nodes) {
    if (node.kind === "declaration") {
      setStyleDeclaration(declarations, node.name, node.value)
    }
  }

  return declarations
}

function collectFrames(nodes: IBlockNode[]): Record<string, IStyleDeclarations> {
  const frames: Record<string, IStyleDeclarations> = {}

  for (const node of nodes) {
    if (node.kind === "block") {
      frames[node.prelude] = collectDeclarations(node.nodes)
    }
  }

  return frames
}

function normalizeUsage(raw: string | undefined): DimensionUsage | undefined {
  return raw === "extend" ? "extend" : raw === "override" ? "override" : undefined
}
