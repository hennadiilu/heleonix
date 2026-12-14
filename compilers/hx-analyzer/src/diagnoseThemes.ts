import { extractParameters, parseBindingExpression, type IDimension } from "@heleonix/hx-language"
import { Diagnostics } from "./Diagnostics"
import { createDiagnostic } from "./createDiagnostic"
import { formatDimensionKey } from "./formatDimensionKey"
import type { IDiagnostic } from "./IDiagnostic"
import type { IThemeFile } from "./IThemeFile"
import type { IThemeLayers } from "./IThemeLayers"

interface IThemeToken {
  value: string
  file?: string
}

// Each theme is checked against its own base chain under every dimension its
// files name, since a dimension may change a token or the base itself: where a
// theme applies, its aliases must resolve without cycles, and its base must
// exist without leading back to it.
export function diagnoseThemes(themes: ReadonlyMap<string, IThemeLayers>, diagnostics: IDiagnostic[]): void {
  const reported = new Set<string>()

  const report = (found: IDiagnostic): void => {
    const key = `${found.code} ${found.file} ${found.subject ?? ""}`

    if (!reported.has(key)) {
      reported.add(key)
      diagnostics.push(found)
    }
  }

  for (const [name, layers] of themes) {
    diagnoseDuplicateThemeFiles(name, layers.workspace, report)

    const own = new Set(layers.workspace.map((file) => file.path))

    if (own.size === 0) {
      continue
    }

    for (const dimension of collectThemeDimensions(layers)) {
      const tokens = resolveThemeChain(name, dimension, themes, [], report)
      const aliasGraph = new Map<string, string[]>()

      for (const [tokenPath, token] of tokens) {
        const refs = collectThemeRefs(token.value)

        aliasGraph.set(
          tokenPath,
          refs.filter((ref) => tokens.has(ref)),
        )

        if (!own.has(token.file)) {
          continue
        }

        for (const ref of refs) {
          if (!tokens.has(ref)) {
            report(createDiagnostic(Diagnostics.unknownThemeToken, token.file!, `{$${ref}}`, `{$${ref}}`))
          }
        }
      }

      for (const tokenPath of findAliasCycles(aliasGraph)) {
        const file = tokens.get(tokenPath)?.file

        if (own.has(file)) {
          report(createDiagnostic(Diagnostics.themeAliasCycle, file!, tokenPath, tokenPath))
        }
      }
    }
  }
}

// The tokens of a theme laid over its whole base chain under one dimension,
// each with the file it comes from.
function resolveThemeChain(
  name: string,
  dimension: IDimension,
  themes: ReadonlyMap<string, IThemeLayers>,
  chain: readonly string[],
  report: (found: IDiagnostic) => void,
): Map<string, IThemeToken> {
  const tokens = new Map<string, IThemeToken>()
  const layers = themes.get(name)

  if (!layers) {
    return tokens
  }

  const files = collectApplyingThemeFiles(layers, dimension)
  const based = files.findLast((file) => file.base !== undefined)
  const base = based?.base

  if (based && base !== undefined) {
    if (base === name || chain.includes(base)) {
      if (based.path) {
        report(
          createDiagnostic(Diagnostics.themeBaseCycle, based.path, base, base, [...chain, name, base].join(" -> ")),
        )
      }
    } else if (!themes.has(base)) {
      if (based.path) {
        report(createDiagnostic(Diagnostics.unknownThemeBase, based.path, base, base, name))
      }
    } else {
      for (const [tokenPath, token] of resolveThemeChain(base, dimension, themes, [...chain, name], report)) {
        tokens.set(tokenPath, token)
      }
    }
  }

  for (const file of files) {
    for (const [tokenPath, value] of Object.entries(file.tokens)) {
      tokens.set(tokenPath, { value, file: file.path })
    }
  }

  return tokens
}

// The files of a theme that apply under a dimension, in the order the runtime
// loader merges them: dependencies below the workspace, each by specificity,
// with an overriding file starting the theme over.
function collectApplyingThemeFiles(layers: IThemeLayers, dimension: IDimension): IThemeFile[] {
  let files: IThemeFile[] = []

  for (const layer of [layers.dependencies, layers.workspace]) {
    const matching = layer
      .filter((file) => Object.keys(file.dimension).every((key) => file.dimension[key] === dimension[key]))
      .sort((left, right) => Object.keys(left.dimension).length - Object.keys(right.dimension).length)

    for (const file of matching) {
      if (file.usage === "override") {
        files = []
      }

      files.push(file)
    }
  }

  return files
}

// The no-dimension case and every dimension a theme's files name.
function collectThemeDimensions(layers: IThemeLayers): IDimension[] {
  const dimensions = new Map<string, IDimension>([["", {}]])

  for (const file of [...layers.dependencies, ...layers.workspace]) {
    dimensions.set(formatDimensionKey(file.dimension), file.dimension)
  }

  return [...dimensions.values()]
}

function diagnoseDuplicateThemeFiles(
  name: string,
  files: readonly IThemeFile[],
  report: (found: IDiagnostic) => void,
): void {
  const byDimension = new Map<string, IThemeFile[]>()

  for (const file of files) {
    const key = formatDimensionKey(file.dimension)

    byDimension.set(key, [...(byDimension.get(key) ?? []), file])
  }

  for (const [key, same] of byDimension) {
    if (same.length < 2) {
      continue
    }

    for (const file of same) {
      report(createDiagnostic(Diagnostics.duplicateThemeFile, file.path!, undefined, name, key || "no dimension"))
    }
  }
}

function collectThemeRefs(value: string): string[] {
  const refs: string[] = []

  for (const inner of extractParameters(value)) {
    const binding = parseBindingExpression(inner)

    if (binding.type === "theme") {
      refs.push(binding.value)
    }
  }

  return refs
}

function findAliasCycles(graph: Map<string, string[]>): Set<string> {
  const onCycle = new Set<string>()
  const state = new Map<string, "visiting" | "done">()
  const stack: string[] = []

  const visit = (node: string): void => {
    state.set(node, "visiting")
    stack.push(node)

    for (const next of graph.get(node) ?? []) {
      const seen = state.get(next)

      if (seen === undefined) {
        visit(next)
      } else if (seen === "visiting") {
        for (let i = stack.lastIndexOf(next); i >= 0 && i < stack.length; i++) {
          onCycle.add(stack[i])
        }
      }
    }

    stack.pop()
    state.set(node, "done")
  }

  for (const node of graph.keys()) {
    if (!state.has(node)) {
      visit(node)
    }
  }

  return onCycle
}
