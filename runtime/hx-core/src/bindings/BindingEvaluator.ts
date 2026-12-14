import {
  EXPRESSION_PATTERN,
  getPropertySegments,
  joinFQPropertyName,
  OPEN,
  parseBindingExpression,
  parseConverterCall,
} from "@heleonix/hx-language"
import type { BindingType, FQComponentName, FQPropertyName, IBindingExpression } from "@heleonix/hx-language"
import type { MaybePromise } from "../common/MaybePromise"
import { isThenable } from "../common/isThenable"
import { thenMaybe } from "../common/thenMaybe"
import type { ConverterProvider } from "../converters/ConverterProvider"
import type { IBindingValueSource } from "./IBindingValueSource"
import type { BindingRecord } from "./BindingRecord"

const EXPRESSION_REGEX = new RegExp(EXPRESSION_PATTERN, "g")

const EMPTY_ARGS: Record<string, unknown> = Object.freeze({})

const LEAF_TYPES: ReadonlySet<BindingType> = new Set<BindingType>(["state", "literal"])

const NO_CONVERTERS: readonly string[] = []

// How many expressions templates interpolate are kept parsed at most.
const EXPRESSIONS_LIMIT = 1024

function formatInterpolated(value: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  return value === undefined || value === null ? "" : String(value)
}

type ConverterCall = ReturnType<typeof parseConverterCall>

// What reads each path of state at the node it holds while resolving its binding.
type StateReader = Pick<BindingRecord, "readState">

export class BindingEvaluator {
  private readonly sources: Map<BindingType, IBindingValueSource>

  private readonly argEntries = new WeakMap<ConverterCall, [string, IBindingExpression][]>()

  private readonly fixedPaths = new WeakMap<IBindingExpression, readonly string[]>()

  private readonly expressions = new Map<string, IBindingExpression>()

  public constructor(
    private readonly converters: ConverterProvider,
    sources: readonly IBindingValueSource[],
  ) {
    this.sources = new Map(sources.map((source) => [source.type, source]))
  }

  // A binding resolving its value reads each path of state at the node it holds.
  public resolve(
    binding: IBindingExpression,
    scope: FQComponentName | object,
    record?: StateReader,
  ): MaybePromise<unknown> {
    return this.applyFormat(
      this.resolveSource(binding, scope, record),
      binding.converters ?? NO_CONVERTERS,
      0,
      scope,
      record,
    )
  }

  public resolveBack(
    targetValue: unknown,
    binding: IBindingExpression,
    scope: FQComponentName | object,
    record?: StateReader,
  ): MaybePromise<unknown> {
    const converters = binding.converters ?? NO_CONVERTERS

    return this.applyParse(targetValue, converters, converters.length - 1, scope, record)
  }

  public collectParameters(binding: IBindingExpression, scopeFQ: FQComponentName): MaybePromise<FQPropertyName[]> {
    return thenMaybe(this.collectPaths(binding, scopeFQ), (paths) =>
      paths.map((path) => joinFQPropertyName(scopeFQ, path)),
    )
  }

  // The paths of state the value is resolved from, each read in the scope; the
  // same for every scope when the binding reads state and literals alone.
  public collectPaths(binding: IBindingExpression, scopeFQ: FQComponentName): MaybePromise<readonly string[]> {
    const fixed = this.fixedPaths.get(binding)

    if (fixed) {
      return fixed
    }

    const paths = new Set<string>()
    const collect = (): readonly string[] => {
      const collected = [...paths]

      if (this.isScopeFree(binding)) {
        this.fixedPaths.set(binding, collected)
      }

      return collected
    }
    const collecting = this.collectInto(binding, scopeFQ, paths)

    return isThenable(collecting) ? collecting.then(collect) : collect()
  }

  public isDimensionSensitive(binding: IBindingExpression): boolean {
    if (binding.type === "dictionary" || binding.type === "config") {
      return true
    }

    for (const segment of binding.converters ?? NO_CONVERTERS) {
      const call = parseConverterCall(segment)

      if (this.converters.get(call.name).isDimensionSensitive) {
        return true
      }

      for (const expression of Object.values(call.args)) {
        if (expression.type === "dictionary" || expression.type === "config") {
          return true
        }
      }
    }

    return false
  }

  private applyFormat(
    value: MaybePromise<unknown>,
    converters: readonly string[],
    index: number,
    scope: FQComponentName | object,
    record: StateReader | undefined,
  ): MaybePromise<unknown> {
    while (index < converters.length) {
      if (isThenable(value)) {
        const next = index

        return value.then((source) => this.applyFormat(source, converters, next, scope, record))
      }

      const call = parseConverterCall(converters[index])
      const args = this.resolveArgs(call, scope, record)
      const source = value
      const next = index + 1

      if (isThenable(args)) {
        return args.then((resolved) =>
          this.applyFormat(this.converters.get(call.name).format(source, resolved), converters, next, scope, record),
        )
      }

      value = this.converters.get(call.name).format(source, args)
      index = next
    }

    return value
  }

  private applyParse(
    value: MaybePromise<unknown>,
    converters: readonly string[],
    index: number,
    scope: FQComponentName | object,
    record: StateReader | undefined,
  ): MaybePromise<unknown> {
    while (index >= 0) {
      if (isThenable(value)) {
        const next = index

        return value.then((target) => this.applyParse(target, converters, next, scope, record))
      }

      const call = parseConverterCall(converters[index])
      const args = this.resolveArgs(call, scope, record)
      const target = value
      const next = index - 1

      if (isThenable(args)) {
        return args.then((resolved) =>
          this.applyParse(this.converters.get(call.name).parse(target, resolved), converters, next, scope, record),
        )
      }

      value = this.converters.get(call.name).parse(target, args)
      index = next
    }

    return value
  }

  private resolveSource(
    expression: IBindingExpression,
    scope: FQComponentName | object,
    record: StateReader | undefined,
  ): MaybePromise<unknown> {
    if (expression.type === "state") {
      if (typeof scope !== "string") {
        return this.readValue(scope, expression.value)
      }

      if (record) {
        return record.readState(expression.value)
      }
    }

    const source = this.sources.get(expression.type)

    if (!source) {
      return undefined
    }

    const raw = source.get(this.getPathFor(expression, scope))

    return LEAF_TYPES.has(expression.type) ? raw : this.interpolateMaybe(raw, scope, record)
  }

  private readValue(values: object, path: string): unknown {
    let current: unknown = values

    for (const segment of getPropertySegments(path)) {
      if (current === null || typeof current !== "object") {
        return undefined
      }

      current = (current as Record<string, unknown>)[segment]
    }

    return current
  }

  private interpolateMaybe(
    raw: MaybePromise<unknown>,
    scope: FQComponentName | object,
    record: StateReader | undefined,
  ): MaybePromise<unknown> {
    if (isThenable(raw)) {
      return raw.then((value) => this.interpolateMaybe(value, scope, record))
    }

    return typeof raw === "string" && raw.includes(OPEN) ? this.interpolate(raw, scope, record) : raw
  }

  // Done at once when every expression resolves at once.
  private interpolate(
    template: string,
    scope: FQComponentName | object,
    record: StateReader | undefined,
  ): MaybePromise<string> {
    return this.interpolateFrom(template, [...template.matchAll(EXPRESSION_REGEX)], 0, "", 0, scope, record)
  }

  private interpolateFrom(
    template: string,
    matches: readonly RegExpExecArray[],
    start: number,
    text: string,
    lastIndex: number,
    scope: FQComponentName | object,
    record: StateReader | undefined,
  ): MaybePromise<string> {
    let result = text
    let end = lastIndex

    for (let i = start; i < matches.length; i++) {
      const match = matches[i]

      result += template.slice(end, match.index)
      end = match.index + match[0].length

      const value = this.resolve(this.readExpression(match[1]), scope, record)

      if (isThenable(value)) {
        const before = result
        const after = end

        return value.then((resolved) =>
          this.interpolateFrom(template, matches, i + 1, before + formatInterpolated(resolved), after, scope, record),
        )
      }

      result += formatInterpolated(value)
    }

    return result + template.slice(end)
  }

  // An expression a template interpolates, parsed once.
  private readExpression(text: string): IBindingExpression {
    let expression = this.expressions.get(text)

    if (expression === undefined) {
      expression = parseBindingExpression(text)

      if (this.expressions.size < EXPRESSIONS_LIMIT) {
        this.expressions.set(text, expression)
      }
    }

    return expression
  }

  private collectInto(
    expression: IBindingExpression,
    scopeFQ: FQComponentName,
    paths: Set<string>,
  ): MaybePromise<void> {
    let sourcePart: MaybePromise<void> = undefined

    if (expression.type === "state") {
      if (expression.value) {
        paths.add(expression.value)
      }
    } else if (!LEAF_TYPES.has(expression.type)) {
      const source = this.sources.get(expression.type)

      if (source) {
        sourcePart = this.collectFromTemplate(source.get(this.getPathFor(expression, scopeFQ)), scopeFQ, paths)
      }
    }

    return isThenable(sourcePart)
      ? sourcePart.then(() => this.collectArgs(expression, scopeFQ, paths, 0, 0))
      : this.collectArgs(expression, scopeFQ, paths, 0, 0)
  }

  private collectFromTemplate(
    raw: MaybePromise<unknown>,
    scopeFQ: FQComponentName,
    paths: Set<string>,
  ): MaybePromise<void> {
    if (isThenable(raw)) {
      return raw.then((value) => this.collectFromTemplate(value, scopeFQ, paths))
    }

    if (typeof raw !== "string" || !raw.includes(OPEN)) {
      return undefined
    }

    let chain: MaybePromise<void> = undefined

    for (const match of raw.matchAll(EXPRESSION_REGEX)) {
      const inner = match[1]

      chain = thenMaybe(chain, () => this.collectInto(this.readExpression(inner), scopeFQ, paths))
    }

    return chain
  }

  private collectArgs(
    expression: IBindingExpression,
    scopeFQ: FQComponentName,
    paths: Set<string>,
    converter: number,
    arg: number,
  ): MaybePromise<void> {
    const converters = expression.converters ?? NO_CONVERTERS

    for (; converter < converters.length; converter++, arg = 0) {
      const entries = this.readArgEntries(parseConverterCall(converters[converter]))

      for (; arg < entries.length; arg++) {
        const collecting = this.collectInto(entries[arg][1], scopeFQ, paths)

        if (isThenable(collecting)) {
          const next = arg + 1
          const at = converter

          return collecting.then(() => this.collectArgs(expression, scopeFQ, paths, at, next))
        }
      }
    }

    return undefined
  }

  // Whether every source of the binding and of its converters' arguments is state
  // or a literal, so the paths it reads are the same in every scope.
  private isScopeFree(expression: IBindingExpression): boolean {
    if (!LEAF_TYPES.has(expression.type)) {
      return false
    }

    for (const segment of expression.converters ?? NO_CONVERTERS) {
      const entries = this.readArgEntries(parseConverterCall(segment))

      for (let i = 0; i < entries.length; i++) {
        if (!this.isScopeFree(entries[i][1])) {
          return false
        }
      }
    }

    return true
  }

  private readArgEntries(call: ConverterCall): readonly [string, IBindingExpression][] {
    let entries = this.argEntries.get(call)

    if (entries === undefined) {
      entries = Object.entries(call.args)
      this.argEntries.set(call, entries)
    }

    return entries
  }

  private getPathFor(expression: IBindingExpression, scope: FQComponentName | object): string {
    return expression.type === "state" && typeof scope === "string"
      ? joinFQPropertyName(scope, expression.value)
      : expression.value
  }

  private resolveArgs(
    call: ConverterCall,
    scope: FQComponentName | object,
    record: StateReader | undefined,
  ): MaybePromise<Record<string, unknown>> {
    const entries = this.readArgEntries(call)

    if (entries.length === 0) {
      return EMPTY_ARGS
    }

    const args: Record<string, unknown> = {}
    let pending: Promise<void>[] | undefined

    for (const [name, expression] of entries) {
      const value = this.resolveSource(expression, scope, record)

      if (isThenable(value)) {
        ;(pending ??= []).push(value.then((resolved) => void (args[name] = resolved)))
      } else {
        args[name] = value
      }
    }

    return pending ? Promise.all(pending).then(() => args) : args
  }
}
