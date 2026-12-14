import {
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  COMPONENT_PROPERTY_SEPARATOR,
  CHILDREN_TAG,
  CONTENT_TAG,
  CONTROL_WILDCARD,
  DEEP_CONTROL_WILDCARD,
  HANDLED_EVENT_PATTERN,
  HANDLED_PROPERTY_PATTERN,
  OVERRIDE_PROPERTY,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
  PROPERTY_PATH_PATTERN,
  type IBindingExpression,
  type IComponentOverride,
  type IComponentPartMetaEntry,
  type IComponentProperty,
  type IComponentUsage,
  type IMemberType,
  type ITypeFact,
  splitHandledPath,
  TextProperties,
} from "@heleonix/hx-language"
import { Diagnostics } from "./Diagnostics"
import { createDiagnostic } from "./createDiagnostic"
import { formatTypeFact } from "./formatTypeFact"
import type { IComponentContract } from "./IComponentContract"
import type { IConverterContract } from "./IConverterContract"
import type { IDiagnostic } from "./IDiagnostic"
import type { IStateSlot } from "./IStateSlot"
import type { ITypedStatePath } from "./ITypedStatePath"
import type { IUsageFacts } from "./IUsageFacts"
import { joinStateScopeKey } from "./joinStateScopeKey"
import { readConverterCall } from "./readConverterCall"
import type { UsageClassifier } from "./UsageClassifier"

// Types settle within a few rounds: each passes what the last one typed one
// giver further.
const MAX_ROUNDS = 4

const UNKNOWN: ITypeFact = { kind: "unknown" }

const NUMBER: ITypeFact = { kind: "number" }

const INDEX = /^\d+$/

const PROPERTY_PATH = new RegExp(`^${PROPERTY_PATH_PATTERN}$`)

const HANDLED_EVENT = new RegExp(`^${HANDLED_EVENT_PATTERN}$`)

const HANDLED_PROPERTY = new RegExp(`^${HANDLED_PROPERTY_PATTERN}$`)

const SOURCE_PROPERTY = "source"

const SOURCE_STATE = "state"

type Diagnostic = (typeof Diagnostics)[keyof typeof Diagnostics]

interface ITemplate {
  readonly name: string
  readonly file: string
  readonly usages: readonly IComponentUsage[]
}

interface IStateTypingInput {
  readonly templates: readonly ITemplate[]
  readonly contracts: ReadonlyMap<string, IComponentContract>
  // The parts of components no workspace template defines: from manifests and classes.
  readonly parts: ReadonlyMap<string, readonly IComponentPartMetaEntry[]>
  readonly converters: ReadonlyMap<string, IConverterContract>
  readonly actions: ReadonlyMap<string, readonly IMemberType[]>
  readonly usages: UsageClassifier
  readConfigValue(reference: string): unknown
  // A finding placed where the node - a usage, a property, an override - is written: its name, or its value.
  locate(diagnostic: IDiagnostic, node: object, part: "name" | "value"): IDiagnostic
}

interface IGiven {
  readonly type: ITypeFact
  readonly origin: string
  readonly docs?: string
}

type Receiver =
  | { readonly component: string }
  | { readonly scope: IScope }
  | { readonly parts: readonly IComponentPartMetaEntry[]; readonly owner: string }
  | "nothing"
  | "unknown"

interface IPart {
  readonly tag: string
  readonly name: string | undefined
  readonly props: ReadonlyMap<string, IGiven>
  readonly overrides: ReadonlyMap<string, Receiver>
  // What it is given is known in full: a template's part, or a manifest's part listing it.
  readonly typed: boolean
}

interface IPending {
  readonly segments: readonly string[]
  readonly receiver: Receiver
}

interface IReach {
  readonly part: IPart
  readonly receiver: Receiver
}

// Where a target leads: what it reaches, and whether that is all of it - every
// segment matched ("resolved"), past what is known ("unchecked"), or not: a
// segment matching nothing, or a name and a tag at once.
interface IReachResult {
  readonly reaches: readonly IReach[]
  readonly status: "resolved" | "unchecked" | "unknown" | "ambiguous"
  readonly segment?: string
}

// What a handled path's controls reach: the parts, and - when nothing is
// reached past what is known - the first segment nothing matched.
interface IPatternReach {
  readonly reached: readonly IPart[]
  readonly missing?: string
  readonly unchecked: boolean
  // The scopes of the template each part reached stands in, when it is known.
  readonly owners: ReadonlyMap<IPart, readonly IScope[] | undefined>
}

interface IScope {
  readonly key: string
  readonly label: string
  // What a read of nothing is reported against: the template, or the override's target.
  readonly owner: string
  readonly component: string | undefined
  readonly file: string
  readonly usages: readonly IComponentUsage[]
  readonly inlineScopes: Map<IComponentOverride, IScope>
  received: Map<string, IGiven[]>
  reached: boolean
  slots: Map<string, IStateSlot>
  parts: IPart[]
  // How many paths of its own state its template writes.
  writes: number
  // The roots of its state bound to properties of what its components build - both ways, like any property.
  bound: Set<string>
}

/**
 * Types every template's state, and every inline override template's, from what declares it, what gives it - a
 * usage's properties, `target:` properties reaching it however deep, what a part is given once replaced, a programmatic
 * component's part contracts with their type parameters inferred - and what writes it, each source through its
 * converters; then checks what each template gives - to properties, converters and actions - against what takes it,
 * every target against what it reaches, and every path read against those types.
 */
export class StateTyping {
  private readonly scopes: IScope[] = []

  private readonly templateScopes = new Map<string, IScope[]>()

  private gifts = new Map<string, Map<string, IGiven[]>>()

  public constructor(private readonly input: IStateTypingInput) {
    for (const template of input.templates) {
      const scope = this.createScope(
        template.name,
        template.name,
        template.name,
        template.name,
        template.file,
        template.usages,
      )

      this.templateScopes.set(template.name, [...(this.templateScopes.get(template.name) ?? []), scope])
    }

    this.solve()
  }

  /**
   * Each scope's state by its key - the dimension files of one template together, and inline templates alike - and,
   * by its name, the state of a component no template defines: what it is given wherever it is used.
   */
  public collectScopes(): Map<string, IStateSlot[]> {
    const result = new Map<string, Map<string, IStateSlot>>()

    for (const scope of this.scopes) {
      const slots = result.get(scope.key) ?? new Map<string, IStateSlot>()

      for (const slot of scope.slots.values()) {
        const existing = slots.get(slot.name)

        slots.set(slot.name, existing ? mergeSlots(existing, slot) : slot)
      }

      result.set(scope.key, slots)
    }

    for (const [component, gifts] of this.gifts) {
      if (!this.templateScopes.has(component)) {
        const slots = new Map<string, IStateSlot>()

        for (const [name, givens] of gifts) {
          for (const given of givens) {
            addToSlot(slots, name, given)
          }
        }

        result.set(component, slots)
      }
    }

    return new Map([...result].map(([key, slots]) => [key, [...slots.values()]]))
  }

  /** What each template file builds, typed: the parts its package's manifest lists. */
  public collectTemplateParts(): Map<string, IComponentPartMetaEntry[]> {
    const result = new Map<string, IComponentPartMetaEntry[]>()

    for (const scopes of this.templateScopes.values()) {
      for (const scope of scopes) {
        result.set(scope.file, formatPartEntries(scope.parts))
      }
    }

    return result
  }

  /**
   * The named controls each scope builds, by its key, with the tags of the components standing there - and those of
   * components no workspace template defines, by name, as their manifests and classes list them.
   */
  public collectControls(): Map<string, Map<string, string[]>> {
    const result = new Map<string, Map<string, string[]>>()

    const add = (key: string, parts: readonly { readonly tag: string; readonly name?: string }[]): void => {
      const controls = result.get(key) ?? new Map<string, string[]>()

      for (const part of parts) {
        if (part.name !== undefined) {
          const tags = controls.get(part.name) ?? []

          if (!tags.includes(part.tag)) {
            tags.push(part.tag)
          }

          controls.set(part.name, tags)
        }
      }

      result.set(key, controls)
    }

    for (const scope of this.scopes) {
      add(scope.key, scope.parts)
    }

    for (const [component, entries] of this.input.parts) {
      if (!this.templateScopes.has(component)) {
        add(component, entries)
      }
    }

    return result
  }

  /**
   * The tags of the components each scope builds, named or not, by its key - and those of components no workspace
   * template defines, by name, as their manifests and classes list their parts.
   */
  public collectTags(): Map<string, string[]> {
    const result = new Map<string, string[]>()

    const add = (key: string, parts: readonly { readonly tag: string }[]): void => {
      const tags = result.get(key) ?? []

      for (const part of parts) {
        if (!tags.includes(part.tag)) {
          tags.push(part.tag)
        }
      }

      result.set(key, tags)
    }

    for (const scope of this.scopes) {
      add(scope.key, scope.parts)
    }

    for (const [component, entries] of this.input.parts) {
      if (!this.templateScopes.has(component)) {
        add(component, entries)
      }
    }

    return result
  }

  /**
   * The type of a path a scope reads - its own state's, member by member, or a control's property (`card:title`) -
   * with its docs and where its type comes from; `undefined` when a segment is not known.
   */
  public typePath(key: string, path: string): ITypedStatePath | undefined {
    for (const scope of this.scopes) {
      if (scope.key !== key) {
        continue
      }

      const typed = this.typeStatePath(path, scope)

      if (typed.missing || typed.unknown) {
        continue
      }

      const colon = path.indexOf(COMPONENT_PROPERTY_SEPARATOR)
      const slot = colon >= 0 ? undefined : scope.slots.get(extractRoot(path))
      const docs = typed.docs ?? (path === slot?.name ? slot.docs : undefined)
      const result: { type: ITypeFact; docs?: string; origins: readonly string[] } = {
        type: typed.type,
        origins: slot?.origins ?? [],
      }

      if (docs) {
        result.docs = docs
      }

      return result
    }

    return undefined
  }

  /**
   * The events each component raises - a part whose contract names an event by static text raises it on the
   * component building the part - each with its payload's fields: what the part is given beyond its contract.
   */
  public collectRaisedEvents(): Map<string, IMemberType[]> {
    const result = new Map<string, IMemberType[]>()

    const add = (component: string, parts: readonly IPart[]): void => {
      const events: IMemberType[] = []

      for (const part of parts) {
        const contract = this.input.contracts.get(part.tag)
        const role = contract ? [...contract.members.values()].find((member) => member.role === "eventName") : undefined
        const event = role ? part.props.get(role.name)?.type : undefined
        const name = event?.kind === "enum" && event.enumValues?.length === 1 ? event.enumValues[0] : undefined

        if (!contract || name === undefined || events.some((known) => known.name === name)) {
          continue
        }

        const members = [...part.props]
          .filter(([field]) => !contract.members.has(field))
          .map(([field, given]) => ({ ...pickFact(given.type), name: field, optional: false }))

        events.push({ name, optional: true, kind: "object", members })
      }

      if (events.length > 0) {
        result.set(component, events)
      }
    }

    for (const [template, scopes] of this.templateScopes) {
      add(
        template,
        scopes.flatMap((scope) => scope.parts),
      )
    }

    for (const [component, entries] of this.input.parts) {
      if (!this.templateScopes.has(component)) {
        add(
          component,
          entries.map((entry) => adaptPart(entry, component, undefined)),
        )
      }
    }

    return result
  }

  /**
   * What a path read on a template's behalf - by its style, by a dictionary entry it reads - names that the
   * template has not: a control on the way, or, as far as its state is known, its root; `undefined` when it resolves.
   */
  public findUnknownState(template: string, path: string): { readonly control: string } | "state" | undefined {
    const scopes = this.templateScopes.get(template) ?? []
    const colon = path.indexOf(COMPONENT_PROPERTY_SEPARATOR)

    if (colon >= 0) {
      const missing = scopes.map((scope) => this.reachControl(scope, path.slice(0, colon)).missing)

      return missing.length > 0 && missing.every((segment) => segment !== undefined)
        ? { control: missing[0] }
        : undefined
    }

    const root = extractRoot(path)
    const isKnown = scopes.some(
      (scope) => scope.slots.has(root) || scope.bound.has(root) || this.namesControl(scope, root),
    )

    return !isKnown && scopes.some((scope) => this.knowsState(scope)) ? "state" : undefined
  }

  /**
   * The first segment of a style's scope path that nothing at its level matches - a control's name or tag, `*` any -
   * when every level on the way is known; a known component type matching nothing is taken to reach what derives from
   * it, and past a slot the content is known only where the component is used. `null` for a component no workspace
   * template defines.
   */
  public findUnmatchedScopeSegment(
    template: string,
    segments: readonly string[],
    isType: (name: string) => boolean,
  ): string | undefined | null {
    const scopes = this.templateScopes.get(template)

    if (!scopes) {
      return null
    }

    let missing: string | undefined

    for (const scope of scopes) {
      const result = this.walkScopePath(scope.parts, segments, 0, isType)

      if (result === undefined) {
        return undefined
      }

      missing ??= result
    }

    return missing
  }

  public diagnose(): IDiagnostic[] {
    const diagnostics: IDiagnostic[] = []

    for (const scope of this.scopes) {
      this.diagnoseUsages(scope, scope.usages, diagnostics)
    }

    return diagnostics
  }

  private createScope(
    key: string,
    label: string,
    owner: string,
    component: string | undefined,
    file: string,
    usages: readonly IComponentUsage[],
  ): IScope {
    const scope: IScope = {
      key,
      label,
      owner,
      component,
      file,
      usages,
      inlineScopes: new Map(),
      received: new Map(),
      reached: false,
      slots: new Map(),
      parts: [],
      writes: 0,
      bound: new Set(),
    }

    this.scopes.push(scope)
    this.collectInlineScopes(scope, usages)

    return scope
  }

  private collectInlineScopes(scope: IScope, usages: readonly IComponentUsage[]): void {
    for (const usage of usages) {
      for (const override of usage.overrides ?? []) {
        if (override.children) {
          const target = `${override.target}${COMPONENT_PROPERTY_SEPARATOR}${OVERRIDE_PROPERTY}`
          const inline = this.createScope(
            joinStateScopeKey(scope.key, usage.tag, override.target),
            `${scope.label}'s <${usage.tag} ${target}>`,
            target,
            undefined,
            scope.file,
            override.children,
          )

          scope.inlineScopes.set(override, inline)
        }
      }

      if (usage.children) {
        this.collectInlineScopes(scope, usage.children)
      }
    }
  }

  private solve(): void {
    let settled = ""

    for (let round = 0; round < MAX_ROUNDS; round++) {
      for (const scope of this.scopes) {
        scope.parts = this.collectParts(scope, scope.usages, [])
        scope.received = new Map()
        scope.reached = false
      }

      this.gifts = new Map()

      for (const scope of this.scopes) {
        this.collectGifts(scope, scope.usages)
      }

      for (const scope of this.scopes) {
        scope.slots = this.typeSlots(scope)
      }

      const types = JSON.stringify(
        this.scopes.map((scope) => [...scope.slots.values()].map((slot) => [slot.name, slot.type])),
      )

      if (types === settled) {
        return
      }

      settled = types
    }
  }

  private collectParts(scope: IScope, usages: readonly IComponentUsage[], parts: IPart[]): IPart[] {
    for (const usage of usages) {
      if (usage.tag !== CONTENT_TAG) {
        parts.push(this.createPart(usage, scope))
      }

      if (usage.children) {
        this.collectParts(scope, usage.children, parts)
      }
    }

    return parts
  }

  private createPart(usage: IComponentUsage, scope: IScope): IPart {
    const props = new Map<string, IGiven>()
    const overrides = new Map<string, Receiver>()

    for (const property of this.input.usages.classify(usage).given) {
      props.set(property.name, this.giveBinding(property, scope, `<${usage.tag}>`))
    }

    for (const override of usage.overrides ?? []) {
      overrides.set(override.target, this.readReplacement(override, scope))
    }

    return { tag: usage.tag, name: usage.name, props, overrides, typed: true }
  }

  private readReplacement(override: IComponentOverride, scope: IScope): Receiver {
    if (override.children) {
      return { scope: scope.inlineScopes.get(override)! }
    }

    const binding = override.binding

    if (!binding) {
      return "nothing"
    }

    if (binding.type !== "state" && binding.type !== "literal") {
      return "unknown"
    }

    const name: unknown = binding.type === "literal" ? parseJson(binding.value) : binding.value

    if (typeof name !== "string") {
      return "unknown"
    }

    return name ? { component: name } : "nothing"
  }

  private giveBinding(binding: IBindingExpression, scope: IScope, giver: string): IGiven {
    return {
      type: this.typeBinding(binding, scope),
      origin: `given ${formatBinding(binding)} by ${giver} in ${scope.label}`,
    }
  }

  private collectGifts(scope: IScope, usages: readonly IComponentUsage[]): void {
    for (const usage of usages) {
      const facts = this.input.usages.classify(usage)

      for (const property of facts.given) {
        this.give({ component: usage.tag }, property.name, this.giveBinding(property, scope, `<${usage.tag}>`))
      }

      for (const address of facts.addresses) {
        const given = this.giveBinding(address.property, scope, `<${usage.tag} ${address.property.name}>`)

        for (const reach of this.resolveTarget(usage, scope, address.target).reaches) {
          this.give(reach.receiver, address.name, given)
        }
      }

      for (const override of usage.overrides ?? []) {
        const { reaches } = this.resolveTarget(usage, scope, override.target)
        const inline = scope.inlineScopes.get(override)

        if (inline) {
          inline.reached = reaches.length > 0 && reaches.every((reach) => reach.part.typed)
        }

        for (const reach of reaches) {
          for (const [name, given] of reach.part.props) {
            this.give(reach.receiver, name, given)
          }
        }
      }

      if (usage.children) {
        this.collectGifts(scope, usage.children)
      }
    }
  }

  private give(receiver: Receiver, name: string, given: IGiven): void {
    if (typeof receiver === "string" || "parts" in receiver) {
      return
    }

    if ("scope" in receiver) {
      receiver.scope.received.set(name, [...(receiver.scope.received.get(name) ?? []), given])

      return
    }

    const gifts = this.gifts.get(receiver.component) ?? new Map<string, IGiven[]>()

    gifts.set(name, [...(gifts.get(name) ?? []), given])
    this.gifts.set(receiver.component, gifts)
  }

  // As the runtime resolves an override target or a `target:` property: from
  // what the usage's component builds, through what overrides put in place.
  private resolveTarget(usage: IComponentUsage, scope: IScope, target: string): IReachResult {
    const host = this.createPart(usage, scope)

    return this.walkReach(
      this.readInnerParts({ component: usage.tag }, host),
      target.split(COMPONENT_NAME_SEGMENT_SEPARATOR),
      readPending(host),
    )
  }

  // A segment matches what the component reached builds, by name or by tag, a
  // name outranking a tag; of the components a segment matches, the best
  // outcome counts - a target reaching any of them reaches something.
  private walkReach(
    parts: readonly IPart[] | undefined,
    segments: readonly string[],
    pending: readonly IPending[],
  ): IReachResult {
    if (!parts) {
      return { reaches: [], status: "unchecked" }
    }

    const [segment, ...rest] = segments
    const named = parts.filter((part) => part.name === segment)
    const tagged = parts.filter((part) => part.tag === segment)
    const matched = named.length > 0 ? named : tagged

    if (matched.length === 0) {
      return { reaches: [], status: "unknown", segment }
    }

    const reaches: IReach[] = []
    let outcome: IReachResult | undefined =
      named.length > 0 && tagged.length > 0 ? { reaches: [], status: "ambiguous", segment } : undefined

    for (const part of matched) {
      const { leaf, inner } = descendInto(part, pending)
      const receiver = leaf ?? { component: part.tag }

      if (rest.length === 0) {
        reaches.push({ part, receiver })

        continue
      }

      const deeper = this.walkReach(this.readInnerParts(receiver, part), rest, inner)

      reaches.push(...deeper.reaches)

      if (!outcome || rankReach(deeper) > rankReach(outcome)) {
        outcome = deeper
      }
    }

    return outcome ? { ...outcome, reaches } : { reaches, status: "resolved" }
  }

  // Each segment steps one template level; what it reaches is fine, or past what
  // is known, and the first segment matching nothing is returned.
  private walkScopePath(
    parts: readonly IPart[] | undefined,
    segments: readonly string[],
    index: number,
    isType: (name: string) => boolean,
  ): string | undefined {
    if (!parts) {
      return undefined
    }

    const segment = segments[index]
    const matched =
      segment === CONTROL_WILDCARD ? parts : parts.filter((part) => part.name === segment || part.tag === segment)

    if (matched.length === 0) {
      return isType(segment) ? undefined : segment
    }

    if (index === segments.length - 1) {
      return undefined
    }

    let missing: string | undefined

    for (const part of matched) {
      if (part.tag === CHILDREN_TAG) {
        return undefined
      }

      const result = this.walkScopePath(this.readPatternParts(part), segments, index + 1, isType)

      if (result === undefined) {
        return undefined
      }

      missing ??= result
    }

    return missing
  }

  // An element builds nothing in a scope of its own - what stands inside it is
  // its template's - so a path reaching past it reaches nothing there.
  private readPatternParts(part: IPart): readonly IPart[] | undefined {
    return (
      this.readInnerParts({ component: part.tag }, part) ?? (this.input.contracts.get(part.tag)?.open ? [] : undefined)
    )
  }

  // What the component standing at a part builds - a generic one's part
  // contracts instantiated with what the part is given.
  private readInnerParts(receiver: Receiver, part: IPart): readonly IPart[] | undefined {
    if (receiver === "nothing") {
      return []
    }

    if (receiver === "unknown") {
      return undefined
    }

    if ("scope" in receiver) {
      return receiver.scope.parts
    }

    if ("parts" in receiver) {
      return receiver.parts.map((entry) => adaptPart(entry, receiver.owner, undefined))
    }

    const scopes = this.templateScopes.get(receiver.component)

    if (scopes) {
      return scopes.flatMap((scope) => scope.parts)
    }

    const entries = this.input.parts.get(receiver.component)

    if (!entries) {
      return undefined
    }

    const substitution = this.inferSubstitution(receiver.component, part.props)

    return entries.map((entry) => adaptPart(entry, receiver.component, substitution))
  }

  private inferSubstitution(component: string, props: ReadonlyMap<string, IGiven>): Map<string, ITypeFact> | undefined {
    const contract = this.input.contracts.get(component)

    if (!contract?.typeParameters?.length) {
      return undefined
    }

    const substitution = new Map<string, ITypeFact>()

    for (const [name, given] of props) {
      const member = contract.members.get(name)

      if (member) {
        unify(member, given.type, substitution)
      }
    }

    return substitution
  }

  private typeSlots(scope: IScope): Map<string, IStateSlot> {
    const slots = new Map<string, IStateSlot>()
    const contract = scope.component === undefined ? undefined : this.input.contracts.get(scope.component)

    if (contract?.declares) {
      for (const member of contract.members.values()) {
        const slot: IStateSlot = {
          name: member.name,
          type: pickFact(member),
          origins: [`declared by the props type of <${scope.component}>`],
          declared: true,
        }

        if (member.docs) {
          slot.docs = member.docs
        }

        slots.set(member.name, slot)
      }
    }

    const gifts = scope.component === undefined ? scope.received : this.gifts.get(scope.component)

    for (const [name, givens] of gifts ?? []) {
      for (const given of givens) {
        addToSlot(slots, name, given)
      }
    }

    scope.writes = 0
    scope.bound = new Set()
    this.collectWrites(scope, scope.usages, slots)

    return slots
  }

  // Only what an action writes back is typed; a capture, a statement or a raised
  // event writes a value of a type not known yet, which leaves the state's type
  // unknown. A write into a member leaves the state's type as it is - the path
  // written is checked against it instead.
  private collectWrites(scope: IScope, usages: readonly IComponentUsage[], slots: Map<string, IStateSlot>): void {
    const write = (path: string, type: ITypeFact, origin: string): void => {
      if (addWrite(slots, path, type, origin)) {
        scope.writes += 1
      }
    }

    for (const usage of usages) {
      const facts = this.input.usages.classify(usage)
      const call = facts.call
      const params = call?.action === undefined ? undefined : this.input.actions.get(call.action)

      for (const argument of call?.args ?? []) {
        const param = params?.find((candidate) => candidate.name === argument.name)
        const path = argument.type === "state" ? argument.value : ""

        if (param && !param.readonly && path) {
          write(path, pickFact(param), `written by <${usage.tag} action="${call?.action}"> as ${param.name}`)
        }
      }

      for (const property of facts.captures) {
        if (property.type === "state" && property.value) {
          write(property.value, UNKNOWN, `captured by <${usage.tag} ${property.name}>`)
        }
      }

      for (const { property } of facts.addresses) {
        const path = property.type === "state" ? property.value : ""

        if (path && !path.includes(COMPONENT_PROPERTY_SEPARATOR)) {
          scope.bound.add(extractRoot(path))
          scope.writes += 1
        }
      }

      for (const text of facts.roleTexts) {
        if (typeof text.value !== "string" || !text.value) {
          continue
        }

        if (text.role === "stateTarget" && PROPERTY_PATH.test(text.value)) {
          write(text.value, UNKNOWN, `written by <${usage.tag}>`)
        } else if (text.role === "eventName") {
          write(text.value, UNKNOWN, `raised by <${usage.tag}>`)
        }
      }

      if (usage.children) {
        this.collectWrites(scope, usage.children, slots)
      }
    }
  }

  private typeBinding(binding: IBindingExpression, scope: IScope): ITypeFact {
    if (binding.converters?.length) {
      const call = readConverterCall(binding.converters.at(-1)!)

      return "error" in call ? UNKNOWN : (this.input.converters.get(call.name)?.result ?? UNKNOWN)
    }

    switch (binding.type) {
      case "literal":
        return createValueFact(parseJson(binding.value), true)
      case "dictionary":
        return { kind: "string" }
      case "config":
        return createValueFact(this.input.readConfigValue(binding.value), false)
      case "state":
        return this.typeStatePath(binding.value, scope).type
      default:
        return UNKNOWN
    }
  }

  private typeStatePath(path: string, scope: IScope): ITypedPath {
    const colon = path.indexOf(COMPONENT_PROPERTY_SEPARATOR)

    if (colon >= 0) {
      const [property, ...rest] = path.slice(colon + 1).split(PROPERTY_NAME_SEGMENT_SEPARATOR)
      const control = this.typeControlProperty(scope, path.slice(0, colon), property)

      return control
        ? walkMembers(control, `${path.slice(0, colon)}${COMPONENT_PROPERTY_SEPARATOR}${property}`, rest)
        : { type: UNKNOWN, unknown: true }
    }

    const [root, ...rest] = path.split(PROPERTY_NAME_SEGMENT_SEPARATOR)
    const slot = scope.slots.get(root)

    return slot ? walkMembers(slot.type, root, rest) : { type: UNKNOWN, unknown: true }
  }

  // A named control is reached through the templates defining it, by name.
  private typeControlProperty(scope: IScope, control: string, property: string): ITypeFact | undefined {
    const { reached } = this.reachControl(scope, control)

    if (reached.length === 0) {
      return undefined
    }

    const isOwn = !control.includes(COMPONENT_NAME_SEGMENT_SEPARATOR)
    const types = reached.map((part) => {
      const member = this.input.contracts.get(part.tag)?.members.get(property)

      if (isOwn && member?.role === "handledValue" && !part.props.has(property)) {
        return this.typeHandledValue(scope, part)
      }

      if (isOwn && member && property === SOURCE_PROPERTY && !part.props.has(property)) {
        return this.typeHandledSource(scope, part, member)
      }

      return part.props.get(property)?.type ?? (member ? pickFact(member) : UNKNOWN)
    })

    return types.reduce(mergeTypes)
  }

  // What a handler standing in the scope writes of what it handles: the payload
  // of each event its path reaches, or the value of each path - the template's
  // own with `**` alone.
  private typeHandledValue(scope: IScope, part: IPart): ITypeFact {
    const text = this.readHandledPath(part)?.text

    if (text === undefined) {
      return UNKNOWN
    }

    const { controls, member } = splitHandledPath(text)

    if (controls.length === 0) {
      return this.typeStatePath(text, scope).type
    }

    const [property, ...rest] = member.split(PROPERTY_NAME_SEGMENT_SEPARATOR)
    const { reached, unchecked } = this.reachPattern(scope, controls)
    const types = reached.map((reachedPart) => {
      const fact = this.input.contracts.get(reachedPart.tag)?.members.get(property)

      return walkMembers(reachedPart.props.get(property)?.type ?? (fact ? pickFact(fact) : UNKNOWN), property, rest)
        .type
    })

    if (controls.length === 1 && controls[0] === DEEP_CONTROL_WILDCARD) {
      types.push(this.typeStatePath(member, scope).type)
    }

    return unchecked || types.length === 0 ? UNKNOWN : types.reduce(mergeTypes)
  }

  // Where what a handler of events handles comes from: `state` is the state of
  // the template each event comes from - the one the element raising it stands
  // in, or a component's own, whose `<Raise>` raises it - read live.
  private typeHandledSource(scope: IScope, part: IPart, member: ITypeFact): ITypeFact {
    const handled = this.readHandledPath(part)

    if (handled?.role !== "eventPattern" || !member.members) {
      return pickFact(member)
    }

    const origin = this.typeEventOrigin(scope, handled.text)

    return {
      ...pickFact(member),
      members: member.members.map((field) =>
        field.name === SOURCE_STATE ? { ...pickFact(origin), ...stripFact(field) } : field,
      ),
    }
  }

  private typeEventOrigin(scope: IScope, text: string): ITypeFact {
    const { controls } = splitHandledPath(text)

    if (controls.length === 0) {
      return this.typeScopeState([scope])
    }

    const { reached, unchecked, owners } = this.reachPattern(scope, controls)

    if (unchecked || reached.length === 0) {
      return UNKNOWN
    }

    const types = reached.map((reachedPart) => {
      const scopes = this.templateScopes.get(reachedPart.tag) ?? owners.get(reachedPart)

      return scopes ? this.typeScopeState(scopes) : UNKNOWN
    })

    if (controls.length === 1 && controls[0] === DEEP_CONTROL_WILDCARD) {
      types.push(this.typeScopeState([scope]))
    }

    return types.reduce(mergeTypes)
  }

  // A template's state as one object, open to reads of what it does not know.
  private typeScopeState(scopes: readonly IScope[]): ITypeFact {
    const members = new Map<string, IMemberType>()

    for (const scope of scopes) {
      for (const slot of scope.slots.values()) {
        const known = members.get(slot.name)
        const type = known ? mergeTypes(known, slot.type) : slot.type
        const merged: IMemberType = { ...pickFact(type), name: slot.name, optional: false }

        if (slot.docs !== undefined) {
          merged.docs = slot.docs
        }

        members.set(slot.name, merged)
      }
    }

    const state: ITypeFact = { kind: "object", members: [...members.values()] }

    if (!scopes.every((scope) => this.knowsState(scope))) {
      state.open = true
    }

    return state
  }

  // The path a handler is given as a literal, and what its role names.
  private readHandledPath(part: IPart): { text: string; role: "eventPattern" | "statePattern" } | undefined {
    const contract = this.input.contracts.get(part.tag)
    const role = contract
      ? [...contract.members.values()].find(
          (member) => member.role === "eventPattern" || member.role === "statePattern",
        )
      : undefined
    const given = role ? part.props.get(role.name)?.type : undefined
    const text = given?.kind === "enum" && given.enumValues?.length === 1 ? given.enumValues[0] : undefined
    const pattern = role?.role === "eventPattern" ? HANDLED_EVENT : HANDLED_PROPERTY

    if (!role || text === undefined || !pattern.test(text)) {
      return undefined
    }

    return { text, role: role.role as "eventPattern" | "statePattern" }
  }

  // A segment matches a part by its name or its tag, `*` any part, `**` the
  // parts at any number of levels below, none included; a part reached is
  // reached once, and a template reached again under `**` is not walked again.
  private reachPattern(scope: IScope, controls: readonly string[]): IPatternReach {
    const reached = new Set<IPart>()
    const owners = new Map<IPart, readonly IScope[] | undefined>()
    const walked = new Set<string>()
    let unchecked = false
    let missing: string | undefined

    const reach = (part: IPart, scopes: readonly IScope[] | undefined): void => {
      reached.add(part)
      owners.set(part, scopes)
    }

    const walk = (
      parts: readonly IPart[] | undefined,
      segment: number,
      owner: string,
      scopes: readonly IScope[] | undefined,
    ): void => {
      if (!parts) {
        unchecked = true

        return
      }

      const expected = controls[segment]
      const isLast = segment === controls.length - 1

      if (expected === DEEP_CONTROL_WILDCARD) {
        const key = `${owner}\u0001${segment}`

        if (walked.has(key)) {
          return
        }

        walked.add(key)

        if (!isLast) {
          walk(parts, segment + 1, owner, scopes)
        }

        for (const part of parts) {
          if (isLast) {
            reach(part, scopes)
          }

          walk(this.readPatternParts(part), segment, part.tag, this.templateScopes.get(part.tag))
        }

        return
      }

      const matched =
        expected === CONTROL_WILDCARD ? parts : parts.filter((part) => part.name === expected || part.tag === expected)

      if (matched.length === 0) {
        missing ??= expected

        return
      }

      const isLastBeforeDeep = segment === controls.length - 2 && controls[segment + 1] === DEEP_CONTROL_WILDCARD

      for (const part of matched) {
        if (isLast || isLastBeforeDeep) {
          reach(part, scopes)
        }

        if (!isLast) {
          walk(this.readPatternParts(part), segment + 1, part.tag, this.templateScopes.get(part.tag))
        }
      }
    }

    walk(scope.parts, 0, scope.key, [scope])

    return reached.size > 0 || unchecked
      ? { reached: [...reached], unchecked, owners }
      : { reached: [], missing, unchecked, owners }
  }

  // The parts a control path's names reach, or the name nothing built there
  // has; past a component whose parts are not known, nothing is missing.
  private reachControl(scope: IScope, control: string): { reached: IPart[]; missing?: string } {
    let parts: readonly IPart[] | undefined = scope.parts
    let reached: IPart[] = []

    for (const segment of control.split(COMPONENT_NAME_SEGMENT_SEPARATOR)) {
      if (!parts) {
        return { reached: [] }
      }

      reached = parts.filter((part) => part.name === segment)

      if (reached.length === 0) {
        return { reached, missing: segment }
      }

      const inner = reached.map((part) => this.readInnerParts({ component: part.tag }, part))

      parts = inner.some((entry) => entry === undefined) ? undefined : inner.flatMap((entry) => entry ?? [])
    }

    return { reached }
  }

  private namesControl(scope: IScope, name: string): boolean {
    return scope.parts.some((part) => part.name === name)
  }

  // An inline template knows its state once what it receives is known in full;
  // a template, once it declares its props or writes its own state.
  private knowsState(scope: IScope): boolean {
    if (scope.component === undefined) {
      return scope.reached
    }

    const contract = this.input.contracts.get(scope.component)

    return (contract?.declares === true && contract.members.size > 0) || scope.writes > 0
  }

  private diagnoseUsages(scope: IScope, usages: readonly IComponentUsage[], diagnostics: IDiagnostic[]): void {
    for (const usage of usages) {
      const facts = this.input.usages.classify(usage)
      const contract = this.input.contracts.get(usage.tag)

      for (const property of TextProperties.read(usage)) {
        this.diagnoseConverters(property, scope, diagnostics)
      }

      for (const property of facts.given) {
        this.diagnoseRead(property, property, scope, diagnostics)

        if (!contract?.declares) {
          continue
        }

        const member = contract.members.get(property.name)

        if (member) {
          this.diagnoseGiven(member, property, `<${usage.tag}>`, property, scope, diagnostics)
        } else if (!contract.open) {
          this.report(
            diagnostics,
            Diagnostics.unknownProp,
            scope,
            property,
            "name",
            property.name,
            property.name,
            usage.tag,
          )
        }
      }

      for (const address of facts.addresses) {
        this.diagnoseAddress(usage, address, scope, diagnostics)
      }

      if (facts.call) {
        this.diagnoseCall(usage, facts.call, scope, diagnostics)
      }

      for (const text of facts.roleTexts) {
        if (typeof text.value !== "string") {
          continue
        }

        if ((text.role === "statePath" || text.role === "stateTarget") && PROPERTY_PATH.test(text.value)) {
          this.diagnosePath(text.value, text.property, scope, diagnostics)
        } else if (
          (text.role === "statePattern" && HANDLED_PROPERTY.test(text.value)) ||
          (text.role === "eventPattern" && HANDLED_EVENT.test(text.value))
        ) {
          this.diagnosePattern(text.role === "statePattern", text.value, text.property, scope, diagnostics)
        }
      }

      for (const override of usage.overrides ?? []) {
        this.diagnoseOverride(usage, override, scope, diagnostics)
      }

      if (usage.children) {
        this.diagnoseUsages(scope, usage.children, diagnostics)
      }
    }
  }

  private diagnoseAddress(
    usage: IComponentUsage,
    address: IUsageFacts["addresses"][number],
    scope: IScope,
    diagnostics: IDiagnostic[],
  ): void {
    const { property } = address
    const result = this.resolveTarget(usage, scope, address.target)

    this.diagnoseRead(property, property, scope, diagnostics)

    if (result.status === "unknown") {
      this.report(
        diagnostics,
        Diagnostics.unknownControl,
        scope,
        property,
        "name",
        property.name,
        property.name,
        result.segment!,
      )

      return
    }

    const given = this.typeBinding(property, scope)

    for (const reach of result.reaches) {
      this.diagnoseReceived(
        reach.receiver,
        address.name,
        given,
        formatBinding(property),
        property.name,
        property,
        "value",
        scope,
        diagnostics,
      )
    }
  }

  private diagnoseOverride(
    usage: IComponentUsage,
    override: IComponentOverride,
    scope: IScope,
    diagnostics: IDiagnostic[],
  ): void {
    const subject = `${override.children ? "<" : ""}${override.target}${COMPONENT_PROPERTY_SEPARATOR}${OVERRIDE_PROPERTY}`
    const result = this.resolveTarget(usage, scope, override.target)

    if (result.status === "unknown" || result.status === "ambiguous") {
      const definition =
        result.status === "unknown" ? Diagnostics.unknownOverrideTarget : Diagnostics.ambiguousOverrideTarget

      this.report(
        diagnostics,
        definition,
        scope,
        override,
        "name",
        subject,
        override.target,
        usage.tag,
        result.segment!,
      )
    }

    for (const reach of result.reaches) {
      for (const [name, given] of reach.part.props) {
        this.diagnoseReceived(
          reach.receiver,
          name,
          given.type,
          `'${name}' given to '${override.target}'`,
          subject,
          override,
          "name",
          scope,
          diagnostics,
        )
      }
    }
  }

  // A mutable parameter is in-out: the action writes it back, so it binds a
  // writable path; a `readonly` one takes any value.
  private diagnoseCall(
    usage: IComponentUsage,
    call: NonNullable<IUsageFacts["call"]>,
    scope: IScope,
    diagnostics: IDiagnostic[],
  ): void {
    const params = call.action === undefined ? undefined : this.input.actions.get(call.action)
    const provided = new Set<string>()

    for (const argument of call.args) {
      const binding = argument
      const param = params?.find((candidate) => candidate.name === argument.name)

      provided.add(argument.name)

      if (params && !param) {
        this.report(
          diagnostics,
          Diagnostics.unknownActionArgument,
          scope,
          argument,
          "name",
          argument.name,
          argument.name,
          call.action!,
        )
        this.diagnoseRead(binding, argument, scope, diagnostics)

        continue
      }

      if (param && !param.readonly) {
        if (binding.type !== "state" || !binding.value) {
          this.report(
            diagnostics,
            Diagnostics.inOutNotWritable,
            scope,
            argument,
            "name",
            argument.name,
            argument.name,
            call.action!,
            formatBinding(binding),
          )
        } else {
          this.diagnoseWritten(binding, param, `<${usage.tag} action="${call.action}">`, argument, scope, diagnostics)

          if (binding.value.includes(COMPONENT_PROPERTY_SEPARATOR)) {
            this.diagnosePath(binding.value, argument, scope, diagnostics)
          }
        }

        continue
      }

      this.diagnoseRead(binding, argument, scope, diagnostics)

      if (param) {
        this.diagnoseGiven(param, binding, `action '${call.action}'`, argument, scope, diagnostics)
      }
    }

    for (const param of params ?? []) {
      if (!param.optional && !provided.has(param.name)) {
        this.report(
          diagnostics,
          Diagnostics.missingActionArgument,
          scope,
          usage,
          "name",
          param.name,
          param.name,
          call.action!,
        )
      }
    }
  }

  private diagnoseConverters(property: IComponentProperty, scope: IScope, diagnostics: IDiagnostic[]): void {
    const binding = property

    if (!binding.converters?.length) {
      return
    }

    const plain = { ...binding, converters: undefined }
    let source = this.typeBinding(plain, scope)
    let described = formatBinding(plain)

    for (const segment of binding.converters) {
      const call = readConverterCall(segment)

      if ("error" in call) {
        source = UNKNOWN

        continue
      }

      const converter = this.input.converters.get(call.name)

      for (const argument of Object.values(call.args)) {
        this.diagnoseRead(argument, property, scope, diagnostics)
      }

      if (converter) {
        if (converter.value && !isAssignable(source, converter.value)) {
          this.report(
            diagnostics,
            Diagnostics.converterValueMismatch,
            scope,
            property,
            "value",
            call.name,
            described,
            call.name,
            formatTypeFact(converter.value),
            formatTypeFact(source),
          )
        }

        this.diagnoseArguments(call.name, Object.entries(call.args), converter.params, property, scope, diagnostics)
      }

      source = converter?.result ?? UNKNOWN
      described = `${described} | ${call.name}`
    }
  }

  private diagnoseArguments(
    converter: string,
    args: readonly [string, IBindingExpression][],
    params: readonly IMemberType[],
    property: IComponentProperty,
    scope: IScope,
    diagnostics: IDiagnostic[],
  ): void {
    for (const [name, binding] of args) {
      const param = params.find((candidate) => candidate.name === name)

      if (param) {
        this.diagnoseGiven(param, binding, `converter '${converter}'`, property, scope, diagnostics)
      } else {
        this.report(diagnostics, Diagnostics.unknownConverterArgument, scope, property, "value", name, name, converter)
      }
    }

    for (const param of params) {
      if (!param.optional && !args.some(([name]) => name === param.name)) {
        this.report(
          diagnostics,
          Diagnostics.missingConverterArgument,
          scope,
          property,
          "value",
          converter,
          param.name,
          converter,
        )
      }
    }
  }

  private diagnoseRead(binding: IBindingExpression, node: object, scope: IScope, diagnostics: IDiagnostic[]): void {
    if (binding.type === "state" && binding.value) {
      this.diagnosePath(binding.value, node, scope, diagnostics)
    }
  }

  // A handled path of names is read as a binding reads it; one with tags or
  // wildcards is checked to reach some control.
  private diagnosePattern(
    isState: boolean,
    path: string,
    node: object,
    scope: IScope,
    diagnostics: IDiagnostic[],
  ): void {
    const { controls } = splitHandledPath(path)
    const isNamed =
      !controls.some((segment) => segment.startsWith(CONTROL_WILDCARD)) &&
      this.reachControl(scope, controls.join(COMPONENT_NAME_SEGMENT_SEPARATOR)).missing === undefined

    if (isState && (controls.length === 0 || isNamed)) {
      this.diagnosePath(path, node, scope, diagnostics)

      return
    }

    if (controls.length === 0 || isNamed) {
      return
    }

    const { missing } = this.reachPattern(scope, controls)

    if (missing !== undefined) {
      this.report(diagnostics, Diagnostics.unknownControl, scope, node, "value", path, path, missing)
    }
  }

  // A read of a control's property names controls its template builds; a read
  // of the template's own state names something declared, given or written -
  // as far as that is known - and then members its type has.
  private diagnosePath(path: string, node: object, scope: IScope, diagnostics: IDiagnostic[]): void {
    const colon = path.indexOf(COMPONENT_PROPERTY_SEPARATOR)

    if (colon >= 0) {
      const missing = this.reachControl(scope, path.slice(0, colon)).missing

      if (missing !== undefined) {
        this.report(diagnostics, Diagnostics.unknownControl, scope, node, "value", path, path, missing)

        return
      }
    } else {
      const root = extractRoot(path)

      if (!scope.slots.has(root) && !scope.bound.has(root) && !this.namesControl(scope, root)) {
        if (this.knowsState(scope)) {
          this.report(diagnostics, Diagnostics.unknownStateBinding, scope, node, "value", path, path, scope.owner)
        }

        return
      }
    }

    const missing = this.typeStatePath(path, scope).missing

    if (missing) {
      this.report(
        diagnostics,
        Diagnostics.unknownStateMember,
        scope,
        node,
        "value",
        path,
        missing.within,
        missing.segment,
        formatTypeFact(missing.owner),
      )
    }
  }

  // A literal outside an enum's values is named as one; anything else not
  // assignable, by its type - a literal's widened to its kind.
  private diagnoseGiven(
    member: IMemberType,
    binding: IBindingExpression,
    owner: string,
    node: object,
    scope: IScope,
    diagnostics: IDiagnostic[],
  ): void {
    const given = this.typeBinding(binding, scope)

    if (isAssignable(given, member)) {
      return
    }

    const literal = binding.type === "literal" && !binding.converters?.length ? parseJson(binding.value) : undefined

    if (typeof literal === "string" && member.kind === "enum") {
      this.report(
        diagnostics,
        Diagnostics.propTypeMismatch,
        scope,
        node,
        "value",
        literal,
        literal,
        member.name,
        owner,
        (member.enumValues ?? []).join(" | "),
      )

      return
    }

    this.report(
      diagnostics,
      Diagnostics.valueKindMismatch,
      scope,
      node,
      "value",
      extractSubject(binding),
      formatBinding(binding),
      member.name,
      owner,
      formatTypeFact(member),
      formatTypeFact(literal === undefined ? given : { kind: given.kind === "enum" ? "string" : given.kind }),
    )
  }

  // What an action writes back must suit the state it writes, when that state's
  // type is declared.
  private diagnoseWritten(
    binding: IBindingExpression,
    param: IMemberType,
    writer: string,
    node: object,
    scope: IScope,
    diagnostics: IDiagnostic[],
  ): void {
    const path = binding.type === "state" ? binding.value : ""
    const slot = path && !path.includes(COMPONENT_PROPERTY_SEPARATOR) ? scope.slots.get(extractRoot(path)) : undefined

    if (!slot?.declared || path !== slot.name || isAssignable(param, slot.type)) {
      return
    }

    this.report(
      diagnostics,
      Diagnostics.valueKindMismatch,
      scope,
      node,
      "value",
      path,
      `What ${writer} writes as '${param.name}'`,
      path,
      `<${scope.component}>`,
      formatTypeFact(slot.type),
      formatTypeFact(param),
    )
  }

  private diagnoseReceived(
    receiver: Receiver,
    name: string,
    given: ITypeFact,
    described: string,
    subject: string,
    node: object,
    part: "name" | "value",
    scope: IScope,
    diagnostics: IDiagnostic[],
  ): void {
    if (typeof receiver === "string" || !("component" in receiver)) {
      return
    }

    const contract = this.input.contracts.get(receiver.component)
    const member = contract?.declares ? contract.members.get(name) : undefined

    if (member && !isAssignable(given, member)) {
      this.report(
        diagnostics,
        Diagnostics.valueKindMismatch,
        scope,
        node,
        part,
        subject,
        described,
        name,
        `<${receiver.component}>`,
        formatTypeFact(member),
        formatTypeFact(given),
      )
    }
  }

  private report(
    diagnostics: IDiagnostic[],
    definition: Diagnostic,
    scope: IScope,
    node: object,
    part: "name" | "value",
    subject: string,
    ...args: string[]
  ): void {
    diagnostics.push(this.input.locate(createDiagnostic(definition, scope.file, subject, ...args), node, part))
  }
}

interface ITypedPath {
  readonly type: ITypeFact
  readonly docs?: string
  // Its root is nothing the scope's state or a control has.
  readonly unknown?: boolean
  readonly missing?: { readonly within: string; readonly segment: string; readonly owner: ITypeFact }
}

function rankReach(result: IReachResult): number {
  switch (result.status) {
    case "ambiguous":
      return 2
    case "unknown":
      return 0
    default:
      return 1
  }
}

function readPending(part: IPart): IPending[] {
  return [...part.overrides].map(([target, receiver]) => ({
    segments: target.split(COMPONENT_NAME_SEGMENT_SEPARATOR),
    receiver,
  }))
}

// The overrides reaching inside a part in the order the runtime applies them,
// the later winning: its usage's own, then those passed down by its tag, then by
// its name - and the one putting a component in its place, a name outranking a tag.
function descendInto(part: IPart, pending: readonly IPending[]): { leaf: Receiver | undefined; inner: IPending[] } {
  let nameLeaf: Receiver | undefined
  let tagLeaf: Receiver | undefined
  const byName: IPending[] = []
  const byTag: IPending[] = []

  for (const override of pending) {
    const [first, ...rest] = override.segments
    const isName = part.name !== undefined && first === part.name
    const isTag = !isName && first === part.tag

    if (rest.length === 0) {
      if (isName) {
        nameLeaf = override.receiver
      } else if (isTag) {
        tagLeaf = override.receiver
      }
    } else if (isName || isTag) {
      ;(isName ? byName : byTag).push({ segments: rest, receiver: override.receiver })
    }
  }

  return { leaf: nameLeaf ?? tagLeaf, inner: [...readPending(part), ...byTag, ...byName] }
}

function adaptPart(
  entry: IComponentPartMetaEntry,
  owner: string,
  substitution: ReadonlyMap<string, ITypeFact> | undefined,
): IPart {
  const props = new Map<string, IGiven>()
  const overrides = new Map<string, Receiver>()

  for (const member of entry.props ?? []) {
    const given: { type: ITypeFact; origin: string; docs?: string } = {
      type: instantiate(pickFact(member), substitution),
      origin: `given by <${owner}> to ${entry.name ?? entry.tag} as ${member.name}`,
    }

    if (member.docs) {
      given.docs = member.docs
    }

    props.set(member.name, given)
  }

  for (const [target, value] of Object.entries(entry.overrides ?? {})) {
    overrides.set(
      target,
      value === null
        ? "unknown"
        : typeof value === "string"
          ? value
            ? { component: value }
            : "nothing"
          : { parts: value, owner },
    )
  }

  return { tag: entry.tag, name: entry.name, props, overrides, typed: entry.props !== undefined }
}

function formatPartEntries(parts: readonly IPart[]): IComponentPartMetaEntry[] {
  const entries = new Map<string, IComponentPartMetaEntry>()

  for (const part of parts) {
    const entry = formatPartEntry(part)

    entries.set(JSON.stringify(entry), entry)
  }

  return [...entries.values()]
}

function formatPartEntry(part: IPart): IComponentPartMetaEntry {
  const entry: IComponentPartMetaEntry = { tag: part.tag }

  if (part.name !== undefined) {
    entry.name = part.name
  }

  entry.props = [...part.props].map(([name, given]) => {
    const member: IMemberType = { ...given.type, name, optional: false }

    if (given.docs) {
      member.docs = given.docs
    }

    return member
  })

  if (part.overrides.size > 0) {
    entry.overrides = {}

    for (const [target, receiver] of part.overrides) {
      entry.overrides[target] =
        receiver === "nothing"
          ? ""
          : receiver === "unknown"
            ? null
            : "component" in receiver
              ? receiver.component
              : "scope" in receiver
                ? formatPartEntries(receiver.scope.parts)
                : [...receiver.parts]
    }
  }

  return entry
}

// A write to the template's own state - a control's property is not - adds to
// the slot it writes; whether it did is told.
function addWrite(slots: Map<string, IStateSlot>, path: string, type: ITypeFact, origin: string): boolean {
  if (path.includes(COMPONENT_PROPERTY_SEPARATOR)) {
    return false
  }

  const root = extractRoot(path)
  const existing = slots.get(root)

  if (path === root) {
    addToSlot(slots, root, { type, origin })
  } else if (!existing) {
    slots.set(root, { name: root, type: UNKNOWN, origins: [origin], declared: false })
  } else if (!existing.declared && !existing.origins.includes(origin)) {
    existing.origins.push(origin)
  }

  return true
}

function addToSlot(slots: Map<string, IStateSlot>, name: string, given: IGiven): void {
  const existing = slots.get(name)

  if (existing?.declared) {
    return
  }

  if (!existing) {
    const slot: IStateSlot = { name, type: given.type, origins: [given.origin], declared: false }

    if (given.docs) {
      slot.docs = given.docs
    }

    slots.set(name, slot)

    return
  }

  existing.type = mergeTypes(existing.type, given.type)

  if (!existing.origins.includes(given.origin)) {
    existing.origins.push(given.origin)
  }

  existing.docs ??= given.docs
}

function mergeSlots(a: IStateSlot, b: IStateSlot): IStateSlot {
  return {
    ...a,
    type: a.declared && b.declared ? a.type : mergeTypes(a.type, b.type),
    origins: [...new Set([...a.origins, ...b.origins])],
    declared: a.declared || b.declared,
  }
}

// A type known from one source but not another is not known: what the other
// gives could be anything, so nothing is checked against a guess.
function mergeTypes(a: ITypeFact, b: ITypeFact): ITypeFact {
  if (isOpen(a) || isOpen(b)) {
    return UNKNOWN
  }

  if (JSON.stringify(a) === JSON.stringify(b)) {
    return a
  }

  if (a.kind === "enum" && b.kind === "enum") {
    return { kind: "enum", enumValues: [...new Set([...(a.enumValues ?? []), ...(b.enumValues ?? [])])] }
  }

  if ((a.kind === "enum" || a.kind === "string") && (b.kind === "enum" || b.kind === "string")) {
    return { kind: "string" }
  }

  if (a.kind !== b.kind) {
    return UNKNOWN
  }

  if (a.kind === "array") {
    return a.element && b.element ? { kind: "array", element: mergeTypes(a.element, b.element) } : { kind: "array" }
  }

  if (a.kind === "object") {
    if (!a.members || !b.members) {
      return { kind: "object" }
    }

    const names = [...new Set([...a.members, ...b.members].map((member) => member.name))]
    const members = names.map((name) => {
      const left = a.members!.find((member) => member.name === name)
      const right = b.members!.find((member) => member.name === name)
      const type = left && right ? mergeTypes(left, right) : (left ?? right)!

      return {
        ...pickFact(type),
        name,
        optional: !left || !right || left.optional || right.optional,
      }
    })
    const merged: ITypeFact = { kind: "object", members }

    if (a.open || b.open) {
      merged.open = true
    }

    return merged
  }

  return a
}

function isAssignable(given: ITypeFact, expected: ITypeFact): boolean {
  if (isOpen(given) || isOpen(expected)) {
    return true
  }

  switch (expected.kind) {
    case "string":
      return given.kind === "string" || given.kind === "enum"
    case "enum":
      return (
        given.kind === "string" ||
        (given.kind === "enum" && (given.enumValues ?? []).every((value) => expected.enumValues?.includes(value)))
      )
    case "array":
      return (
        given.kind === "array" && (!given.element || !expected.element || isAssignable(given.element, expected.element))
      )
    case "object":
      return (
        given.kind === "object" &&
        (!expected.members ||
          !given.members ||
          given.open === true ||
          expected.members.every((member) => {
            const found = given.members!.find((candidate) => candidate.name === member.name)

            return found ? isAssignable(found, member) : member.optional
          }))
      )
    default:
      return given.kind === expected.kind
  }
}

function unify(declared: ITypeFact, given: ITypeFact, substitution: Map<string, ITypeFact>): void {
  if (declared.parameter !== undefined) {
    const known = substitution.get(declared.parameter)

    substitution.set(declared.parameter, known ? mergeTypes(known, given) : given)

    return
  }

  if (declared.kind === "array" && given.kind === "array" && declared.element && given.element) {
    unify(declared.element, given.element, substitution)
  } else if (declared.kind === "object" && given.kind === "object" && declared.members && given.members) {
    for (const member of declared.members) {
      const found = given.members.find((candidate) => candidate.name === member.name)

      if (found) {
        unify(member, found, substitution)
      }
    }
  }
}

function instantiate(fact: ITypeFact, substitution: ReadonlyMap<string, ITypeFact> | undefined): ITypeFact {
  if (fact.parameter !== undefined) {
    return substitution?.get(fact.parameter) ?? UNKNOWN
  }

  if (fact.element) {
    return { ...fact, element: instantiate(fact.element, substitution) }
  }

  if (fact.members) {
    return {
      ...fact,
      members: fact.members.map((member) => ({
        ...stripFact(member),
        ...instantiate(pickFact(member), substitution),
      })),
    }
  }

  return fact
}

function walkMembers(type: ITypeFact, root: string, segments: readonly string[]): ITypedPath {
  let current = type
  let within = root
  let docs: string | undefined

  for (const segment of segments) {
    if (isOpen(current)) {
      return { type: UNKNOWN }
    }

    const next = readMember(current, segment)

    if (next === null) {
      return { type: UNKNOWN, missing: { within, segment, owner: current } }
    }

    if (next === undefined) {
      return { type: UNKNOWN }
    }

    current = next.type
    docs = next.docs
    within = `${within}${PROPERTY_NAME_SEGMENT_SEPARATOR}${segment}`
  }

  return docs === undefined ? { type: current } : { type: current, docs }
}

// A member's type and docs, `undefined` when what holds it is not known closely
// enough, `null` when it has no such member.
function readMember(fact: ITypeFact, segment: string): { type: ITypeFact; docs?: string } | undefined | null {
  switch (fact.kind) {
    case "object": {
      if (!fact.members) {
        return undefined
      }

      const member = fact.members.find((candidate) => candidate.name === segment)

      if (member) {
        return member.docs ? { type: pickFact(member), docs: member.docs } : { type: pickFact(member) }
      }

      return fact.open ? undefined : null
    }
    case "array":
      return INDEX.test(segment)
        ? fact.element
          ? { type: fact.element }
          : undefined
        : segment === "length"
          ? { type: NUMBER }
          : null
    case "string":
    case "enum":
      return segment === "length" ? { type: NUMBER } : null
    case "number":
    case "boolean":
      return null
    default:
      return undefined
  }
}

function createValueFact(value: unknown, literal: boolean): ITypeFact {
  if (typeof value === "string") {
    return literal ? { kind: "enum", enumValues: [value] } : { kind: "string" }
  }

  if (typeof value === "number") {
    return NUMBER
  }

  if (typeof value === "boolean") {
    return { kind: "boolean" }
  }

  if (Array.isArray(value)) {
    const elements = value.map((element) => createValueFact(element, false))

    return elements.length > 0 ? { kind: "array", element: elements.reduce(mergeTypes) } : { kind: "array" }
  }

  if (value !== null && typeof value === "object") {
    return {
      kind: "object",
      members: Object.entries(value).map(([name, member]) => ({
        ...createValueFact(member, false),
        name,
        optional: false,
      })),
    }
  }

  return UNKNOWN
}

function pickFact(fact: ITypeFact): ITypeFact {
  const picked: ITypeFact = { kind: fact.kind }

  if (fact.enumValues) {
    picked.enumValues = fact.enumValues
  }

  if (fact.members) {
    picked.members = fact.members
  }

  if (fact.open) {
    picked.open = true
  }

  if (fact.element) {
    picked.element = fact.element
  }

  if (fact.parameter !== undefined) {
    picked.parameter = fact.parameter
  }

  return picked
}

function stripFact(member: IMemberType): Omit<IMemberType, keyof ITypeFact> {
  const { name, optional, readonly, docs, role } = member
  const stripped: Omit<IMemberType, keyof ITypeFact> = { name, optional }

  if (readonly) {
    stripped.readonly = readonly
  }

  if (docs) {
    stripped.docs = docs
  }

  if (role) {
    stripped.role = role
  }

  return stripped
}

function isOpen(fact: ITypeFact): boolean {
  return fact.kind === "unknown"
}

function extractRoot(path: string): string {
  return path.split(PROPERTY_NAME_SEGMENT_SEPARATOR)[0]
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

// A value as it is written: a literal as its text, anything else as its binding.
function formatBinding(binding: IBindingExpression): string {
  const converters = (binding.converters ?? []).map((segment) => {
    const call = readConverterCall(segment)

    return ` | ${"error" in call ? segment.trim() : call.name}`
  })

  if (binding.type === "literal" && converters.length === 0) {
    const value = parseJson(binding.value)

    return typeof value === "string" ? `'${value}'` : binding.value
  }

  const prefix = binding.type === "dictionary" ? "@" : binding.type === "config" ? "#" : ""

  return `{${prefix}${binding.value}${converters.join("")}}`
}

function extractSubject(binding: IBindingExpression): string {
  if (binding.type === "literal") {
    const value = parseJson(binding.value)

    return typeof value === "string" ? value : binding.value
  }

  return binding.value
}
