import type { FQComponentName, FQPropertyName, IBindingExpression } from "@heleonix/hx-language"
import type { StateManager } from "../state/StateManager"
import type { InterestNode } from "../state/InterestNode"
import type { MaybePromise } from "../common/MaybePromise"
import { isThenable } from "../common/isThenable"
import { thenMaybe } from "../common/thenMaybe"
import { BindingEvaluator } from "./BindingEvaluator"
import type { BindingClaim } from "./BindingClaim"
import { BindingRecord } from "./BindingRecord"
import type { IBinder } from "./IBinder"
import type { DirectBinding } from "./DirectBinding"

type Claims = BindingClaim | BindingClaim[]

// A field of a value - of an event payload - rather than a property of its own.
function isCapture(target: InterestNode): boolean {
  return target.parent !== null && target.parent.parent !== null
}

function findClaim(claims: Claims | null, scopeFQ: FQComponentName): BindingClaim | undefined {
  if (claims === null || !Array.isArray(claims)) {
    return claims?.scope === scopeFQ ? claims : undefined
  }

  return claims.find((claim) => claim.scope === scopeFQ)
}

function removeClaim(claims: Claims, claim: BindingClaim): Claims | null {
  if (!Array.isArray(claims)) {
    return claims === claim ? null : claims
  }

  const rest = claims.filter((existing) => existing !== claim)

  return rest.length === 0 ? null : rest.length === 1 ? rest[0] : rest
}

// The scopes binding one target enclose one another, so the shortest is the outermost.
function findOuterClaim(claims: Claims): BindingClaim {
  if (!Array.isArray(claims)) {
    return claims
  }

  let outer = claims[0]

  for (const claim of claims) {
    if (claim.scope.length < outer.scope.length) {
      outer = claim
    }
  }

  return outer
}

function findActiveClaim(claims: Claims): BindingClaim | undefined {
  if (!Array.isArray(claims)) {
    return claims.target !== null ? claims : undefined
  }

  return claims.find((claim) => claim.target !== null)
}

// Every scope binding a target is kept on the target's node: of a property's,
// the outermost scope's binding is the active one, while each capture of an
// event field stays active.
export class Binder implements IBinder {
  public static readonly VARYING: unique symbol = Symbol("varying")

  public constructor(
    private readonly state: StateManager,
    private readonly evaluator: BindingEvaluator,
  ) {}

  // The value of a binding reading no state - a dictionary or config entry, its
  // converters' arguments reading none either - which changes with the dimension
  // alone; `Binder.VARYING` for any other.
  public resolveConstant(binding: IBindingExpression, scopeFQ: FQComponentName): MaybePromise<unknown> {
    if (binding.type === "state") {
      return Binder.VARYING
    }

    return thenMaybe(this.evaluator.collectPaths(binding, scopeFQ), (paths) =>
      paths.length > 0 ? Binder.VARYING : this.evaluator.resolve(binding, scopeFQ),
    )
  }

  public bind(targetFQ: FQPropertyName, binding: IBindingExpression, scopeFQ: FQComponentName): MaybePromise<void> {
    return this.bindNode(this.state.findInterestNode(targetFQ, true)!, binding, scopeFQ)
  }

  public unbind(targetFQ: FQPropertyName, scopeFQ: FQComponentName): void {
    const target = this.state.findInterestNode(targetFQ)

    if (target) {
      this.unbindNode(target, scopeFQ)
    }
  }

  public rebind(targetFQ: FQPropertyName, binding: IBindingExpression, scopeFQ: FQComponentName): MaybePromise<void> {
    return this.evaluator.isDimensionSensitive(binding) ? this.bind(targetFQ, binding, scopeFQ) : undefined
  }

  // The same at the target's node, as its binder opened it - with the root the
  // scope's component holds, when it holds one.
  public bindNode(
    target: InterestNode,
    binding: IBindingExpression,
    scopeFQ: FQComponentName,
    scopeRoot?: InterestNode,
  ): MaybePromise<void> {
    let claim = findClaim(target.claims, scopeFQ)

    if (claim) {
      if (this.swapPlain(target, claim, binding, scopeRoot)) {
        return
      }

      claim.binding = binding
      claim.scopeRoot = scopeRoot ?? null
    } else {
      claim = {
        scope: scopeFQ,
        scopeRoot: scopeRoot ?? null,
        binding,
        target: null,
        source: null,
        record: null,
        starting: null,
      }

      const existing = target.claims

      if (existing === null) {
        target.claims = claim
      } else if (Array.isArray(existing)) {
        existing.push(claim)
      } else {
        target.claims = [existing, claim]
      }
    }

    if (isCapture(target)) {
      return this.activate(target, claim, claim.target !== null ? claim : undefined)
    }

    const claims = target.claims!

    return findOuterClaim(claims) === claim ? this.activate(target, claim, findActiveClaim(claims)) : undefined
  }

  public unbindNode(target: InterestNode, scopeFQ: FQComponentName): void {
    const claims = target.claims
    const claim = findClaim(claims, scopeFQ)

    if (!claim) {
      return
    }

    const rest = removeClaim(claims!, claim)

    target.claims = rest

    if (claim.target === null) {
      return
    }

    if (rest === null || isCapture(target)) {
      this.deactivate(claim)

      return
    }

    void this.activate(target, findOuterClaim(rest), claim)
  }

  public rebindNode(
    target: InterestNode,
    binding: IBindingExpression,
    scopeFQ: FQComponentName,
    scopeRoot?: InterestNode,
  ): MaybePromise<void> {
    return this.evaluator.isDimensionSensitive(binding) ? this.bindNode(target, binding, scopeFQ, scopeRoot) : undefined
  }

  public isDimensionSensitive(binding: IBindingExpression): boolean {
    return this.evaluator.isDimensionSensitive(binding)
  }

  // Each node it reads is watched as soon as it is opened, so none is pruned
  // before the binding holds it.
  public bindDirect(direct: DirectBinding): MaybePromise<void> {
    return thenMaybe(this.evaluator.collectPaths(direct.binding, direct.scope), (paths) => {
      if (!direct.isLive) {
        return
      }

      direct.paths = paths

      for (let i = 0; i < paths.length; i++) {
        const param = this.openIn(direct.scopeRoot, direct.scope, paths[i])

        this.state.watchNode(param, direct)
        direct.params.push(param)
      }

      return this.formatDirect(direct)
    })
  }

  public unbindDirect(direct: DirectBinding): void {
    direct.isLive = false

    for (const param of direct.params) {
      this.state.unwatchNode(param, direct)
    }

    direct.params = []
  }

  public applyDirectChange(direct: DirectBinding): void {
    try {
      void this.formatDirect(direct)
    } catch (error) {
      void Promise.resolve().then(() => {
        throw error
      })
    }
  }

  public readDirectState(direct: DirectBinding, path: string): unknown {
    const index = direct.paths.indexOf(path)

    if (index >= 0) {
      return this.state.readNode(direct.params[index])
    }

    const root = direct.scopeRoot

    return root !== undefined && root.retainers > 0
      ? this.state.readIn(root, path)
      : this.state.readAt(direct.scope, path)
  }

  // A change of the target parses back; one of a parameter formats again.
  public applyRecordChange(record: BindingRecord, node: InterestNode | string): void {
    if (node === record.target) {
      this.runParse(record)
    }

    if (node !== record.target || record.params.includes(node)) {
      this.runFormat(record)
    }
  }

  // A parameter is read at the node the record holds; any other path - one a
  // dictionary entry gained since - in the scope.
  public readRecordState(record: BindingRecord, path: string): unknown {
    const index = record.paths.indexOf(path)

    if (index >= 0) {
      return this.state.readNode(record.params[index])
    }

    const root = record.claim.scopeRoot

    return root !== null && root.retainers > 0
      ? this.state.readIn(root, path)
      : this.state.readAt(record.claim.scope, path)
  }

  // An active binding to a state path or a literal, given another of its kind,
  // takes the new source or writes the new value in place, as activating it
  // anew would.
  private swapPlain(
    target: InterestNode,
    claim: BindingClaim,
    binding: IBindingExpression,
    scopeRoot: InterestNode | undefined,
  ): boolean {
    const previous = claim.binding

    if (
      claim.target !== target ||
      previous.type !== binding.type ||
      previous.converters?.length ||
      binding.converters?.length
    ) {
      return false
    }

    if (binding.type === "literal") {
      claim.binding = binding
      claim.scopeRoot = scopeRoot ?? null

      this.state.writeNode(target, JSON.parse(binding.value))

      return true
    }

    if (binding.type !== "state" || claim.source === null) {
      return false
    }

    claim.binding = binding
    claim.scopeRoot = scopeRoot ?? null

    this.state.unbindNodes(target, claim.source)

    const source = this.openSource(claim, binding.value)

    claim.source = source

    this.state.bindNodes(target, source)

    return true
  }

  // The target is retained across the swap from the claim active before, so its
  // value never drops in between - not even across the async resolve of the new
  // parameters.
  private activate(target: InterestNode, claim: BindingClaim, previous: BindingClaim | undefined): MaybePromise<void> {
    this.state.retainNode(target)

    if (previous) {
      this.deactivate(previous)
    }

    claim.target = target

    const binding = claim.binding

    if (!binding.converters?.length) {
      if (binding.type === "state") {
        const source = this.openSource(claim, binding.value)

        claim.source = source

        this.state.bindNodes(target, source)

        return
      }

      if (binding.type === "literal") {
        this.state.writeNode(target, JSON.parse(binding.value))

        return
      }
    }

    return this.bindReactive(target, claim)
  }

  private deactivate(claim: BindingClaim): void {
    const { target, source, record } = claim

    claim.starting = null
    claim.record = null
    claim.source = null
    claim.target = null

    if (record) {
      for (const param of record.params) {
        this.state.unwatchNode(param, record)
      }

      if (record.source) {
        this.state.unwatchNode(record.target, record)
      }
    }

    if (target && source) {
      this.state.unbindNodes(target, source)
    }

    if (target) {
      this.state.releaseNode(target)
    }
  }

  private bindReactive(target: InterestNode, claim: BindingClaim): MaybePromise<void> {
    const token = {}

    claim.starting = token

    return thenMaybe(this.evaluator.collectPaths(claim.binding, claim.scope), (paths) => {
      if (claim.starting !== token) {
        return
      }

      claim.starting = null

      return this.startRecord(this.createRecord(claim, target, paths))
    })
  }

  // Each parameter's node is watched as soon as it is opened, so none is pruned
  // before the record holds it; the source is one of them.
  private createRecord(claim: BindingClaim, target: InterestNode, paths: readonly string[]): BindingRecord {
    const binding = claim.binding
    const record = new BindingRecord(
      this,
      claim,
      binding,
      target,
      binding.type !== "state" && binding.type !== "literal",
      paths,
    )

    for (let i = 0; i < paths.length; i++) {
      const param = this.openSource(claim, paths[i])

      this.state.watchNode(param, record)
      record.params[i] = param
    }

    if (binding.type === "state" && binding.value) {
      const index = paths.indexOf(binding.value)

      record.source = index >= 0 ? record.params[index] : this.openSource(claim, binding.value)
    }

    return record
  }

  private openSource(claim: BindingClaim, path: string): InterestNode {
    return this.openIn(claim.scopeRoot ?? undefined, claim.scope, path)
  }

  // Below the root the scope's component holds while it holds it.
  private openIn(root: InterestNode | undefined, scope: FQComponentName, path: string): InterestNode {
    return root !== undefined && root.retainers > 0
      ? this.state.openNodeIn(root, path)
      : this.state.openNode(scope, path)
  }

  // Each resolve is numbered, as a record's is.
  private formatDirect(direct: DirectBinding): MaybePromise<void> {
    const run = ++direct.formats
    const value = this.evaluator.resolve(direct.binding, direct.scope, direct)

    if (isThenable(value)) {
      return value.then((resolved) => {
        if (run === direct.formats && direct.isLive) {
          this.writeDirect(direct, resolved)
        }
      })
    }

    this.writeDirect(direct, value)
  }

  // As a record's, a value of a dictionary or config not found is not written,
  // and a value written already is not written again.
  private writeDirect(direct: DirectBinding, value: unknown): void {
    const type = direct.binding.type

    if ((value === undefined && type !== "state" && type !== "literal") || Object.is(direct.written, value)) {
      return
    }

    direct.written = value
    direct.element["writeDirect"](direct.slot, value)
  }

  private startRecord(record: BindingRecord): MaybePromise<void> {
    if (record.source) {
      this.state.watchNode(record.target, record)
    }

    record.claim.record = record

    return this.format(record)
  }

  private runFormat(record: BindingRecord): void {
    try {
      void this.format(record)
    } catch (error) {
      void Promise.resolve().then(() => {
        throw error
      })
    }
  }

  private runParse(record: BindingRecord): void {
    try {
      void this.parse(record)
    } catch (error) {
      void Promise.resolve().then(() => {
        throw error
      })
    }
  }

  // Each resolve is numbered, so a slow one - a dictionary of a dimension already
  // switched away from - cannot overwrite a newer value, and nothing writes once
  // the binding is gone.
  private format(record: BindingRecord): MaybePromise<void> {
    if (record.writing) {
      return
    }

    const run = ++record.formats
    const value = this.evaluator.resolve(record.binding, record.claim.scope, record)

    if (isThenable(value)) {
      return value.then((resolved) => {
        if (run === record.formats && this.isLive(record)) {
          this.writeFormatted(record, resolved)
        }
      })
    }

    this.writeFormatted(record, value)
  }

  private writeFormatted(record: BindingRecord, value: unknown): void {
    if (record.skipUndefined && value === undefined) {
      return
    }

    this.write(record, record.target, value)
  }

  private parse(record: BindingRecord): MaybePromise<void> {
    const source = record.source

    if (record.writing || source === undefined) {
      return
    }

    const run = ++record.parses
    const value = this.evaluator.resolveBack(
      this.state.readNode(record.target),
      record.binding,
      record.claim.scope,
      record,
    )

    if (isThenable(value)) {
      return value.then((resolved) => {
        if (run === record.parses && this.isLive(record)) {
          this.write(record, source, resolved)
        }
      })
    }

    this.write(record, source, value)
  }

  private isLive(record: BindingRecord): boolean {
    return record.claim.record === record
  }

  private write(record: BindingRecord, node: InterestNode, value: unknown): void {
    record.writing = true
    this.state.writeNode(node, value)
    record.writing = false
  }
}
