import {
  collectTimelineNames,
  mergeStyleDeclarations,
  resolveThemeTokenNode,
  setStyleDeclaration,
} from "@heleonix/hx-language"
import type {
  IStyleDeclarations,
  IStyleDefinition,
  IStyleRules,
  IThemeDefinition,
  IThemeTokenGroup,
} from "@heleonix/hx-language"
import { createCounterStyleIds } from "../theming/createCounterStyleIds"
import { mapCounterStyleNames } from "./mapCounterStyleNames"

const COUNTER_STYLE_PROPERTIES: ReadonlySet<string> = new Set(["list-style", "list-style-type"])

const NO_DECLARATIONS: IStyleDeclarations = []

// What a style takes from its application's theme: the declarations of the
// token groups its rules apply, which the rules' own override; the theme
// timelines its rules play, unless one of its own has the name, so they are
// inserted and parametrized exactly like its own; and the ids the theme
// publishes its counter styles under, in place of their names.
export function resolveThemedStyle(definition: IStyleDefinition, theme: IThemeDefinition): IStyleDefinition {
  const ids = createCounterStyleIds(theme.counterStyles)
  const shared = theme.keyframes ?? {}
  const keyframes = { ...definition.keyframes }
  const own = new Map<string, IStyleDeclarations>()
  const rules: IStyleRules = []
  const scope = (declarations: IStyleDeclarations): IStyleDeclarations =>
    ids.size === 0 ? declarations : mapCounterStyleNames(declarations, COUNTER_STYLE_PROPERTIES, ids)

  for (let i = 0; i < definition.rules.length; i += 2) {
    own.set(definition.rules[i] as string, definition.rules[i + 1] as IStyleDeclarations)
  }

  for (const signature of new Set([...own.keys(), ...Object.keys(definition.applies ?? {})])) {
    const applied = definition.applies?.[signature]
    const written = own.get(signature) ?? NO_DECLARATIONS
    const declarations = applied
      ? mergeStyleDeclarations(collectAppliedDeclarations(theme.tokens, applied), written)
      : written

    for (const name of collectTimelineNames(declarations)) {
      if (!Object.hasOwn(keyframes, name) && Object.hasOwn(shared, name)) {
        keyframes[name] = shared[name]
      }
    }

    rules.push(signature, scope(declarations))
  }

  for (const [name, frames] of Object.entries(keyframes)) {
    keyframes[name] = Object.fromEntries(
      Object.entries(frames).map(([stop, declarations]) => [stop, scope(declarations)]),
    )
  }

  const themed: IStyleDefinition = { ...definition, rules, keyframes }

  delete themed.applies

  return themed
}

function collectAppliedDeclarations(tokens: IThemeTokenGroup, paths: readonly string[]): IStyleDeclarations {
  const declarations: IStyleDeclarations = []

  for (const path of paths) {
    const node = resolveThemeTokenNode(tokens, path)

    for (const [name, value] of Object.entries(typeof node === "object" ? node : {})) {
      if (typeof value === "string") {
        setStyleDeclaration(declarations, name, value)
      }
    }
  }

  return declarations
}
