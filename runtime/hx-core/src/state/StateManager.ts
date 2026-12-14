import {
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  COMPONENT_PROPERTY_SEPARATOR,
  FQComponentName,
  FQPropertyName,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
  getComponentName,
  getPropertyName,
  getPropertySegments,
  joinFQPropertyName,
} from "@heleonix/hx-language"
import type { IClearable } from "../common/IClearable"
import type { IKeyedEventEmitter } from "../common/IKeyedEventEmitter"
import { copyContainer } from "../common/copyContainer"
import { isPlainContainer } from "../common/isPlainContainer"
import type { StateChangedHandler } from "./StateChangedHandler"
import type { StateEmittedHandler } from "./StateEmittedHandler"
import type { IState } from "./IState"
import type { InterestNode } from "./InterestNode"
import type { InterestMembers } from "./InterestMembers"
import type { NodeWatcher } from "./NodeWatcher"

type Emit = [fqEventName: FQPropertyName, payload: object]

const NONE: readonly never[] = []

// Beyond this many children, a node finds them by their keys.
const MAP_THRESHOLD = 8

// Beyond this many members, a node keeps them in a set.
const SET_THRESHOLD = 8

// How many field names nodes share at most.
const SHARED_KEYS_LIMIT = 1024

// How many paths are kept split into their segments at most.
const PREPARED_PATHS_LIMIT = 4096

function createInterestNode(parent: InterestNode | null, key: string): InterestNode {
  return {
    parent,
    key,
    fq: null,
    children: null,
    bindings: null,
    handlers: null,
    listeners: null,
    retainers: 0,
    claims: null,
    stale: 0,
    writtenIn: 0,
  }
}

function notify(
  node: InterestNode,
  handler: StateChangedHandler | NodeWatcher,
  newValue: unknown,
  oldValue: unknown,
): void {
  if (typeof handler === "function") {
    handler(StateManager.formatPath(node), newValue, oldValue)
  } else {
    handler.applyNodeChange(node, newValue, oldValue)
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object"
}

function isEmpty(value: object): boolean {
  for (const _ in value) {
    return false
  }

  return true
}

function isNotified(node: InterestNode): boolean {
  return node.handlers !== null || node.bindings !== null
}

function hasOwnInterest(node: InterestNode): boolean {
  return isNotified(node) || node.listeners !== null || node.retainers > 0
}

function hasInterest(node: InterestNode): boolean {
  return hasOwnInterest(node) || node.children !== null
}

// A value holding the node's value as part of it - bound, watched, listened to or
// retained; a root a component holds is held for its paths, not as a value.
function isHeldValue(node: InterestNode): boolean {
  return isNotified(node) || node.listeners !== null || (node.retainers > 0 && node.parent !== null)
}

function hasAncestor(node: InterestNode, test: (ancestor: InterestNode) => boolean): boolean {
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
    if (test(ancestor)) {
      return true
    }
  }

  return false
}

// Bound to the source alone, with nothing reading or watching it or a value
// holding it: what the source passes on can wait until something does.
function isFedOnlyBy(node: InterestNode, source: InterestNode): boolean {
  const bindings = node.bindings

  return (
    (bindings === source ||
      (Array.isArray(bindings)
        ? bindings.length === 1 && bindings[0] === source
        : bindings instanceof Set && bindings.size === 1 && bindings.has(source))) &&
    node.children === null &&
    node.handlers === null &&
    node.listeners === null &&
    !hasAncestor(node, isNotified)
  )
}

function findSource(node: InterestNode): InterestNode | undefined {
  const bindings = node.bindings

  if (Array.isArray(bindings)) {
    return bindings[0] as InterestNode | undefined
  }

  if (bindings instanceof Set) {
    for (const source of bindings) {
      return source
    }

    return undefined
  }

  return (bindings as InterestNode | null) ?? undefined
}

// Whether the text starts with the key, up to `length`. Names under one scope
// share their start, so they are told apart from their end.
function startsWithKey(text: string, key: string, length: number): boolean {
  if (key.length !== length) {
    return false
  }

  for (let i = length - 1; i >= 0; i--) {
    if (text.charCodeAt(i) !== key.charCodeAt(i)) {
      return false
    }
  }

  return true
}

// Whether a segment of the path from `start` is a position.
function hasPosition(path: string, start: number): boolean {
  for (let i = start; i < path.length; i++) {
    const code = path.charCodeAt(i)

    if (code >= 48 && code <= 57 && (i === start || path[i - 1] === PROPERTY_NAME_SEGMENT_SEPARATOR)) {
      return true
    }
  }

  return false
}

function isKeyAt(key: string, text: string, start: number, end: number): boolean {
  return key.length === end - start && text.startsWith(key, start)
}

// Where the key of an alias ends in the text, when the text's path starts with
// it at `start`: a key of several fields stands for a path of them.
function findAliasEnd(key: string, text: string, start: number): number {
  const end = start + key.length

  return text.startsWith(key, start) && (end === text.length || text[end] === PROPERTY_NAME_SEGMENT_SEPARATOR)
    ? end
    : -1
}

// How many of the segments from `from` a key of an alias stands for, when they start with it.
function countAliasSegments(key: string, segments: readonly string[], from = 0): number {
  let position = 0

  for (let i = from; i < segments.length; i++) {
    const segment = segments[i]
    const end = position + segment.length

    if (!key.startsWith(segment, position)) {
      return 0
    }

    if (end === key.length) {
      return i + 1 - from
    }

    if (key[end] !== PROPERTY_NAME_SEGMENT_SEPARATOR) {
      return 0
    }

    position = end + 1
  }

  return 0
}

function findChildIn(node: InterestNode, text: string, start: number, end: number): InterestNode | undefined {
  const children = node.children

  if (children === null) {
    return undefined
  }

  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      const child = children[i] as InterestNode

      if (isKeyAt(child.key, text, start, end)) {
        return child
      }
    }

    return undefined
  }

  if (children instanceof Map) {
    return children.get(start === 0 && end === text.length ? text : text.slice(start, end))
  }

  const child = children as InterestNode

  return isKeyAt(child.key, text, start, end) ? child : undefined
}

function findChild(node: InterestNode, key: string): InterestNode | undefined {
  const children = node.children

  if (children === null) {
    return undefined
  }

  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      const child = children[i] as InterestNode

      if (child.key === key) {
        return child
      }
    }

    return undefined
  }

  if (children instanceof Map) {
    return children.get(key)
  }

  return (children as InterestNode).key === key ? (children as InterestNode) : undefined
}

// The array a few members are kept in is replaced, never changed, and sized to
// hold just them.
function appendItem<T>(items: readonly T[], item: T): T[] {
  const next = new Array<T>(items.length + 1)

  for (let i = 0; i < items.length; i++) {
    next[i] = items[i]
  }

  next[items.length] = item

  return next
}

function removeItem<T>(items: readonly T[], index: number): T[] {
  const next = new Array<T>(items.length - 1)

  for (let i = 0, j = 0; i < items.length; i++) {
    if (i !== index) {
      next[j++] = items[i]
    }
  }

  return next
}

function addChild(node: InterestNode, child: InterestNode): void {
  const children = node.children

  if (children === null) {
    node.children = child
  } else if (Array.isArray(children)) {
    node.children =
      children.length < MAP_THRESHOLD
        ? appendItem(children as readonly InterestNode[], child)
        : new Map([...(children as readonly InterestNode[]), child].map((existing) => [existing.key, existing]))
  } else if (children instanceof Map) {
    children.set(child.key, child)
  } else {
    node.children = [children as InterestNode, child]
  }
}

function removeChild(node: InterestNode, child: InterestNode): void {
  const children = node.children

  if (children === child) {
    node.children = null
  } else if (Array.isArray(children)) {
    const index = children.indexOf(child)

    if (index >= 0) {
      node.children =
        children.length === 2
          ? (children[1 - index] as InterestNode)
          : removeItem(children as readonly InterestNode[], index)
    }
  } else if (children instanceof Map) {
    if (children.get(child.key) === child) {
      children.delete(child.key)
    }

    if (children.size === 0) {
      node.children = null
    }
  }
}

function addMember<T extends object>(members: InterestMembers<T> | null, member: T): InterestMembers<T> {
  if (members === null) {
    return member
  }

  if (Array.isArray(members)) {
    const items = members as readonly T[]

    if (items.includes(member)) {
      return items
    }

    return items.length < SET_THRESHOLD ? appendItem(items, member) : new Set([...items, member])
  }

  if (members instanceof Set) {
    return members.add(member)
  }

  return members === member ? members : [members as T, member]
}

function removeMember<T extends object>(members: InterestMembers<T> | null, member: T): InterestMembers<T> | null {
  if (members === member) {
    return null
  }

  if (Array.isArray(members)) {
    const items = members as readonly T[]
    const index = items.indexOf(member)

    if (index < 0) {
      return items
    }

    return items.length === 2 ? items[1 - index] : removeItem(items, index)
  }

  if (members instanceof Set) {
    members.delete(member)

    return members.size === 0 ? null : members
  }

  return members
}

function isMember<T extends object>(members: InterestMembers<T> | null, member: T): boolean {
  if (members === member) {
    return true
  }

  if (Array.isArray(members)) {
    return (members as readonly T[]).includes(member)
  }

  return members instanceof Set && members.has(member)
}

// The members added while those of `told` were told.
function collectAdded<T extends object>(members: InterestMembers<T> | null, told: readonly T[]): T[] {
  const added: T[] = []
  const current: Iterable<T> =
    members === null
      ? NONE
      : Array.isArray(members) || members instanceof Set
        ? (members as Iterable<T>)
        : [members as T]

  for (const member of current) {
    if (!told.includes(member)) {
      added.push(member)
    }
  }

  return added
}

// The fields leading from the component's data down to the node, and its root.
function collectPath(node: InterestNode, segments: string[]): InterestNode {
  let current = node

  for (; current.parent; current = current.parent) {
    segments.push(current.key)
  }

  segments.reverse()

  return current
}

function readAtPath(root: unknown, segments: readonly string[], length = segments.length): unknown {
  let current = root

  for (let i = 0; i < length; i++) {
    if (!isObject(current)) {
      return undefined
    }

    current = current[segments[i]]
  }

  return current
}

// A binding hands one object to both its ends, so a write inside it copies each
// object along the path rather than changing one another path still holds.
function openPath(root: Record<string, unknown>, segments: readonly string[]): Record<string, unknown> {
  let current = root

  for (let i = 0; i < segments.length - 1; i++) {
    let next = current[segments[i]]

    if (!isObject(next) || isPlainContainer(next)) {
      next = isObject(next) ? copyContainer(next) : {}
      current[segments[i]] = next
    }

    current = next as Record<string, unknown>
  }

  return current
}

function writeAtPath(root: Record<string, unknown>, segments: readonly string[], value: unknown): void {
  if (segments.length > 0) {
    openPath(root, segments)[segments[segments.length - 1]] = value
  } else if (isObject(value)) {
    deleteAtPath(root, segments)
    Object.assign(root, value)
  }
}

function deleteAtPath(root: Record<string, unknown>, segments: readonly string[]): void {
  const last = segments.length - 1

  if (last < 0) {
    for (const key of Object.keys(root)) {
      delete root[key]
    }

    return
  }

  const holder = readAtPath(root, segments, last)

  if (isObject(holder) && Object.hasOwn(holder, segments[last])) {
    delete openPath(root, segments)[segments[last]]
  }
}

export class StateManager implements IState, IClearable {
  public readonly changed: IKeyedEventEmitter<FQPropertyName, StateChangedHandler> = {
    on: (fqPropertyName, handler) => this.watchNode(this.findInterestNode(fqPropertyName, true)!, handler),
    off: (fqPropertyName, handler) => {
      const node = this.findInterestNode(fqPropertyName)

      if (node) {
        this.unwatchNode(node, handler)
      }
    },
  }

  public readonly emitted: IKeyedEventEmitter<FQPropertyName, StateEmittedHandler> = {
    on: (fqEventName, handler) => this.listenNode(this.findInterestNode(fqEventName, true)!, handler),
    off: (fqEventName, handler) => {
      const node = this.findInterestNode(fqEventName)

      if (node) {
        this.unlistenNode(node, handler)
      }
    },
  }

  private readonly data = new Map<string, Record<string, unknown>>()

  private readonly interestRoots = new Map<string, InterestNode>()

  // How many components' roots have a child of each key: an event no root has a
  // node for is read nowhere.
  private readonly rootChildKeys = new Map<string, number>()

  // Properties of a component that stand for another node: what is read, written,
  // watched or bound at one is at the node it stands for - each item of a list
  // reaching the `Item:` properties of the list at the list's own nodes, through
  // one table the items share; a handler's `source.state`, the state of the
  // template its event comes from. A key may span fields, and a component's root
  // stood for has its own.
  private readonly aliases = new Map<InterestNode, ReadonlyMap<string, InterestNode>>()

  // A field name cut out of a path - an event's name, a nested field's - is the
  // same in every instance of a template, so its nodes share one; a position is
  // seldom repeated, so each keeps its own.
  private readonly sharedKeys = new Map<string, string>()

  // Paths read in templates, each split once into its segments, their keys shared
  // with the nodes made for them.
  private readonly preparedPaths = new Map<string, readonly string[]>()

  // Each write is numbered: a node it writes is stamped with its number, and a
  // path it writes that has no node is kept here - a node made for one meanwhile
  // is then looked up by its path too.
  private writeNumber = 1

  private readonly writtenPaths = new Set<FQPropertyName>()

  private readonly targetSegments: string[] = []

  private readonly changedNodes: InterestNode[] = []

  private readonly changedOlds: unknown[] = []

  private readonly changedNews: unknown[] = []

  private depth = 0

  private pendingReleases: Set<InterestNode> | null = null

  private pendingEmits: Emit[] | null = null

  private staleCount = 0

  // The roots found last: a component binds and watches its own paths and its
  // scope's, one after another, so most lookups find one of these.
  private recentRoot: InterestNode | null = null

  private otherRoot: InterestNode | null = null

  // Formatted once, when first needed.
  public static formatPath(node: InterestNode): FQPropertyName {
    if (node.fq === null) {
      const segments: string[] = []
      const root = collectPath(node, segments)

      node.fq = joinFQPropertyName(root.key, segments.join(PROPERTY_NAME_SEGMENT_SEPARATOR))
    }

    return node.fq
  }

  public clear(): void {
    this.data.clear()
    this.interestRoots.clear()
    this.rootChildKeys.clear()
    this.aliases.clear()
    this.sharedKeys.clear()
    this.preparedPaths.clear()
    this.writeNumber++
    this.writtenPaths.clear()

    this.depth = 0
    this.staleCount = 0
    this.recentRoot = null
    this.otherRoot = null
    this.pendingReleases = null
    this.pendingEmits = null
  }

  public bind(target: FQPropertyName, source: FQPropertyName): void {
    if (target !== source) {
      this.bindNodes(this.findInterestNode(target, true)!, this.findInterestNode(source, true)!)
    }
  }

  public unbind(target: FQPropertyName, source: FQPropertyName): void {
    const targetNode = this.findInterestNode(target)
    const sourceNode = this.findInterestNode(source)

    if (targetNode && sourceNode) {
      this.unbindNodes(targetNode, sourceNode)
    }
  }

  // Keeps a value nothing reads or watches: the target of a binding writing it
  // itself - a literal, dictionary or config.
  public retain(fqPropertyName: FQPropertyName): void {
    this.retainNode(this.findInterestNode(fqPropertyName, true)!)
  }

  public release(fqPropertyName: FQPropertyName): void {
    const node = this.findInterestNode(fqPropertyName)

    if (node) {
      this.releaseNode(node)
    }
  }

  // The node for a path, created with every node above it when asked to; one
  // taken this way is to be given interest right away, or it is pruned again.
  public findInterestNode(fqPropertyName: FQPropertyName, create = false): InterestNode | undefined {
    const separator = fqPropertyName.indexOf(COMPONENT_PROPERTY_SEPARATOR)
    const root = this.findRoot(fqPropertyName, separator, create)
    const node = root && this.findBelow(root, fqPropertyName, separator + 1, create)

    if (node && create) {
      node.fq ??= fqPropertyName

      this.refreshNode(node)
    }

    return node
  }

  // The node of `path` read in a component - of one of its named controls when
  // it holds `:` - as at the path the two join into.
  public findInterestNodeAt(component: FQComponentName, path: string, create = false): InterestNode | undefined {
    const separator = path.indexOf(COMPONENT_PROPERTY_SEPARATOR)
    const key = separator < 0 ? component : component + COMPONENT_NAME_SEGMENT_SEPARATOR + path.slice(0, separator)
    const root = this.findRoot(key, key.length, create)
    const node = root && this.findBelowPath(root, path, create)

    if (node && create) {
      this.refreshNode(node)
    }

    return node
  }

  // Whoever holds a node it gave interest to reaches its path through it, with
  // no name to join or look up; one opened is to be given interest right away.
  public openNode(component: FQComponentName, path: string): InterestNode {
    return this.findInterestNodeAt(component, path, true)!
  }

  // A component's root, held by whoever opens it until closed, so the paths of
  // the component are reached below it with no name looked up.
  public openRoot(component: FQComponentName): InterestNode {
    const root = this.findRoot(component, component.length, true)!

    this.retainNode(root)

    return root
  }

  public closeRoot(root: InterestNode): void {
    this.releaseNode(root)
  }

  // The properties of a component's root standing for other nodes, until set
  // again or the root is let go of.
  public setAliases(root: InterestNode, aliases: ReadonlyMap<string, InterestNode> | undefined): void {
    if (aliases !== undefined && aliases.size > 0) {
      this.aliases.set(root, aliases)
    } else {
      this.aliases.delete(root)
    }
  }

  // A path of a named control - holding `:` - is reached by its name.
  public openNodeIn(root: InterestNode, path: string): InterestNode {
    if (path.includes(COMPONENT_PROPERTY_SEPARATOR)) {
      return this.findInterestNodeAt(root.key, path, true)!
    }

    const node = this.findBelowPath(root, path, true)!

    this.refreshNode(node)

    return node
  }

  public findNodeIn(root: InterestNode, path: string): InterestNode | undefined {
    return path.includes(COMPONENT_PROPERTY_SEPARATOR)
      ? this.findInterestNodeAt(root.key, path)
      : this.findBelowPath(root, path, false)
  }

  public readIn(root: InterestNode, path: string): unknown {
    const node = this.findNodeIn(root, path)

    return node ? this.readNode(node) : this.readPath(joinFQPropertyName(root.key, path))
  }

  public watchNode(node: InterestNode, handler: StateChangedHandler | NodeWatcher): void {
    node.handlers = addMember(node.handlers, handler)
  }

  public unwatchNode(node: InterestNode, handler: StateChangedHandler | NodeWatcher): void {
    if (node.handlers !== null) {
      node.handlers = removeMember(node.handlers, handler)

      this.scheduleRelease(node)
    }
  }

  public listenNode(node: InterestNode, listener: StateEmittedHandler): void {
    node.listeners = addMember(node.listeners, listener)
  }

  public unlistenNode(node: InterestNode, listener: StateEmittedHandler): void {
    if (node.listeners !== null) {
      node.listeners = removeMember(node.listeners, listener)

      this.scheduleRelease(node)
    }
  }

  public bindNodes(target: InterestNode, source: InterestNode): void {
    if (target === source) {
      return
    }

    this.refreshNode(target)
    this.refreshNode(source)

    target.bindings = addMember(target.bindings, source)
    source.bindings = addMember(source.bindings, target)

    const seed = this.readStored(source)

    if (seed === undefined) {
      return
    }

    if (isFedOnlyBy(target, source)) {
      if (!this.isWritten(target)) {
        this.markStale(target)
      }

      return
    }

    if (Object.is(this.readStored(target), seed)) {
      return
    }

    // The seed is the source's own value, so it never flows back into it - nor
    // into a field it holds that cannot be written, as a native event's getter.
    this.applyEntry(undefined, seed, source, false, target)
  }

  // A node fed by the source alone takes its value first, keeping it once the
  // source is gone.
  public unbindNodes(target: InterestNode, source: InterestNode): void {
    this.refreshNode(target)
    this.refreshNode(source)

    target.bindings = removeMember(target.bindings, source)
    source.bindings = removeMember(source.bindings, target)

    this.scheduleRelease(target)
    this.scheduleRelease(source)
  }

  public retainNode(node: InterestNode): void {
    node.retainers++
  }

  public releaseNode(node: InterestNode): void {
    if (node.retainers > 0) {
      node.retainers--

      this.scheduleRelease(node)
    }
  }

  public readNode(node: InterestNode): unknown {
    this.refreshNode(node)

    return this.readStored(node)
  }

  public writeNode(node: InterestNode, value: unknown): void {
    if (!Object.is(this.readNode(node), value)) {
      this.applyEntry(undefined, value, undefined, false, node)
    }
  }

  public readAt(component: FQComponentName, path: string): unknown {
    const node = this.findInterestNodeAt(component, path)

    return node ? this.readNode(node) : this.readPath(joinFQPropertyName(component, path))
  }

  public getValue(fqPropertyName: FQPropertyName): unknown {
    const node = this.findInterestNode(fqPropertyName)

    return node ? this.readNode(node) : this.readPath(fqPropertyName)
  }

  public setValue(fqPropertyName: FQPropertyName, value: unknown): void {
    const node = this.findInterestNode(fqPropertyName)

    if (node) {
      this.writeNode(node, value)
    } else if (!Object.is(this.readPath(fqPropertyName), value)) {
      this.applyEntry(this.aliases.size > 0 ? this.formatAliased(fqPropertyName) : fqPropertyName, value)
    }
  }

  // The payload stays while anything is interested in the event, like any
  // value, so a binding made after the event still reads its latest fields.
  public emitEvent(fqEventName: FQPropertyName, payload: object): void {
    if (this.staleCount > 0) {
      this.refreshPath(getComponentName(fqEventName), getPropertySegments(getPropertyName(fqEventName)))
    }

    ;(this.pendingEmits ??= []).push([fqEventName, payload])

    this.applyEntry(fqEventName, payload, undefined, true)
  }

  public isInterested(fqPropertyName: FQPropertyName): boolean {
    const node = this.findInterestNode(fqPropertyName)

    return node !== undefined && hasInterest(node)
  }

  public isInterestedInAny(propertyName: string): boolean {
    return this.rootChildKeys.has(propertyName)
  }

  private countRootChild(key: string, delta: number): void {
    const count = (this.rootChildKeys.get(key) ?? 0) + delta

    if (count > 0) {
      this.rootChildKeys.set(key, count)
    } else {
      this.rootChildKeys.delete(key)
    }
  }

  // The component's part of a path ends where the path's own part starts: one of
  // the recent roots when its key is that part.
  private findRoot(text: string, end: number, create: boolean): InterestNode | undefined {
    const recent = this.recentRoot

    if (recent && startsWithKey(text, recent.key, end)) {
      return recent
    }

    const other = this.otherRoot

    if (other && startsWithKey(text, other.key, end)) {
      this.otherRoot = recent
      this.recentRoot = other

      return other
    }

    const key = text.slice(0, end)
    let root = this.interestRoots.get(key)

    if (!root) {
      if (!create) {
        return undefined
      }

      root = createInterestNode(null, key)
      this.interestRoots.set(key, root)
    }

    if (root !== this.recentRoot) {
      this.otherRoot = this.recentRoot
      this.recentRoot = root
    }

    return root
  }

  // Field by field, as `getPropertySegments` splits them, empty ones skipped:
  // each compared where it stands, and cut out only for a node it creates.
  private findBelow(node: InterestNode, text: string, start: number, create: boolean): InterestNode | undefined {
    if (node.parent === null && this.aliases.size > 0) {
      for (let aliases = this.aliases.get(node); aliases !== undefined && start < text.length; ) {
        let target: InterestNode | undefined

        for (const key of aliases.keys()) {
          const end = findAliasEnd(key, text, start)

          if (end >= 0) {
            target = aliases.get(key)
            start = end + 1

            break
          }
        }

        if (target === undefined) {
          break
        }

        node = target
        aliases = node.parent === null ? this.aliases.get(node) : undefined
      }
    }

    while (start < text.length) {
      let end = text.indexOf(PROPERTY_NAME_SEGMENT_SEPARATOR, start)

      if (end < 0) {
        end = text.length
      }

      if (end > start) {
        let child = findChildIn(node, text, start, end)

        if (!child) {
          if (!create) {
            return undefined
          }

          if (node.stale > 0 && node.children === null) {
            this.refreshStale(node)
          }

          child = createInterestNode(node, this.cutKey(text, start, end))
          addChild(node, child)

          if (node.parent === null) {
            this.countRootChild(child.key, 1)
          }
        }

        node = child
      }

      start = end + 1
    }

    return node
  }

  // A path read in templates is walked by its prepared segments; one holding a
  // position - an item's, never the same twice - by its text.
  private findBelowPath(node: InterestNode, path: string, create: boolean): InterestNode | undefined {
    const start = path.indexOf(COMPONENT_PROPERTY_SEPARATOR) + 1
    const segments = this.readSegments(path, start)

    return segments === undefined
      ? this.findBelow(node, path, start, create)
      : this.findBelowSegments(node, segments, create)
  }

  // The segments of a path's own part from `start`, as `getPropertySegments`
  // splits them; none for a path holding a position, or once as many are kept as
  // are kept at most.
  private readSegments(path: string, start: number): readonly string[] | undefined {
    const prepared = this.preparedPaths.get(path)

    if (prepared !== undefined || this.preparedPaths.size >= PREPARED_PATHS_LIMIT || hasPosition(path, start)) {
      return prepared
    }

    const segments = getPropertySegments(path.slice(start))

    for (let i = 0; i < segments.length; i++) {
      segments[i] = this.shareKey(segments[i])
    }

    this.preparedPaths.set(path, segments)

    return segments
  }

  // As `findBelow` does for a path's text.
  private findBelowSegments(
    node: InterestNode,
    segments: readonly string[],
    create: boolean,
  ): InterestNode | undefined {
    let i = 0

    if (node.parent === null && this.aliases.size > 0) {
      for (let aliases = this.aliases.get(node); aliases !== undefined && i < segments.length; ) {
        let target: InterestNode | undefined

        for (const key of aliases.keys()) {
          const count = countAliasSegments(key, segments, i)

          if (count > 0) {
            target = aliases.get(key)
            i += count

            break
          }
        }

        if (target === undefined) {
          break
        }

        node = target
        aliases = node.parent === null ? this.aliases.get(node) : undefined
      }
    }

    for (; i < segments.length; i++) {
      const segment = segments[i]
      let child = findChild(node, segment)

      if (!child) {
        if (!create) {
          return undefined
        }

        if (node.stale > 0 && node.children === null) {
          this.refreshStale(node)
        }

        child = createInterestNode(node, segment)
        addChild(node, child)

        if (node.parent === null) {
          this.countRootChild(segment, 1)
        }
      }

      node = child
    }

    return node
  }

  private cutKey(text: string, start: number, end: number): string {
    return this.shareKey(start === 0 && end === text.length ? text : text.slice(start, end))
  }

  private shareKey(key: string): string {
    const code = key.charCodeAt(0)

    if (code >= 48 && code <= 57) {
      return key
    }

    const shared = this.sharedKeys.get(key)

    if (shared !== undefined) {
      return shared
    }

    if (this.sharedKeys.size < SHARED_KEYS_LIMIT) {
      this.sharedKeys.set(key, key)
    }

    return key
  }

  // A value no node is kept for.
  private readPath(fqPropertyName: FQPropertyName): unknown {
    const component = getComponentName(fqPropertyName)
    const segments = getPropertySegments(getPropertyName(fqPropertyName))
    const alias = this.findAlias(component, segments)

    if (alias !== undefined) {
      const [target, count] = alias

      return count === segments.length
        ? this.readNode(target)
        : this.getValue(this.formatBelow(target, segments, count))
    }

    if (this.staleCount > 0) {
      this.refreshPath(component, segments)
    }

    return readAtPath(this.data.get(component), segments)
  }

  // The node a component's path starts by standing for, and how many of its
  // segments stand for it.
  private findAlias(component: string, segments: readonly string[]): [InterestNode, number] | undefined {
    if (this.aliases.size === 0 || segments.length === 0) {
      return undefined
    }

    const root = this.interestRoots.get(component)
    const aliases = root === undefined ? undefined : this.aliases.get(root)

    if (aliases === undefined) {
      return undefined
    }

    for (const key of aliases.keys()) {
      const count = countAliasSegments(key, segments)

      if (count > 0) {
        return [aliases.get(key)!, count]
      }
    }

    return undefined
  }

  // The path of what a node holds at the segments from `start`.
  private formatBelow(node: InterestNode, segments: readonly string[], start: number): FQPropertyName {
    const rest = segments.slice(start).join(PROPERTY_NAME_SEGMENT_SEPARATOR)

    return node.parent === null
      ? joinFQPropertyName(node.key, rest)
      : `${StateManager.formatPath(node)}${PROPERTY_NAME_SEGMENT_SEPARATOR}${rest}`
  }

  // The path a path standing for another node's comes to.
  private formatAliased(fqPropertyName: FQPropertyName): FQPropertyName {
    const segments = getPropertySegments(getPropertyName(fqPropertyName))
    const alias = this.findAlias(getComponentName(fqPropertyName), segments)

    if (alias === undefined) {
      return fqPropertyName
    }

    const [target, count] = alias

    return count === segments.length ? StateManager.formatPath(target) : this.formatBelow(target, segments, count)
  }

  private readStored(node: InterestNode): unknown {
    if (!node.parent) {
      return this.data.get(node.key)
    }

    const holder = this.readStored(node.parent)

    return isObject(holder) ? holder[node.key] : undefined
  }

  private markStale(node: InterestNode): void {
    if (node.stale > 0) {
      return
    }

    this.staleCount++

    for (let current: InterestNode | null = node; current; current = current.parent) {
      current.stale++
    }
  }

  // Takes what its source holds now, with no one to tell: nothing reads or
  // watches it, nor a value holding it.
  private refreshStale(node: InterestNode): void {
    this.staleCount--

    for (let current: InterestNode | null = node; current; current = current.parent) {
      current.stale--
    }

    const source = findSource(node)
    const value = source ? this.readStored(source) : undefined

    if (!source || Object.is(this.readStored(node), value)) {
      return
    }

    const segments: string[] = []
    const component = collectPath(node, segments).key
    let root = this.data.get(component)

    if (!root) {
      root = {}
      this.data.set(component, root)
    }

    writeAtPath(root, segments, value)
  }

  // The node and every one below it.
  private refreshNode(node: InterestNode): void {
    if (node.stale === 0) {
      return
    }

    const children = node.children

    if (children === null) {
      this.refreshStale(node)
    } else if (Array.isArray(children)) {
      for (let i = 0; i < children.length; i++) {
        this.refreshNode(children[i] as InterestNode)
      }
    } else if (children instanceof Map) {
      for (const child of children.values()) {
        this.refreshNode(child)
      }
    } else {
      this.refreshNode(children as InterestNode)
    }
  }

  // What a read or a write at a path meets: the nodes along it and below it.
  private refreshPath(component: string, segments: readonly string[]): void {
    let node = this.interestRoots.get(component)

    for (let i = 0; node && node.stale > 0; i++) {
      if (i === segments.length || node.children === null) {
        this.refreshNode(node)

        return
      }

      node = findChild(node, segments[i])
    }
  }

  // The path is left out when written at its node.
  private applyEntry(
    fqPropertyName: FQPropertyName | undefined,
    value: unknown,
    origin?: InterestNode,
    isEvent = false,
    target?: InterestNode,
  ): void {
    const shielded = origin !== undefined && !this.isWritten(origin)

    if (shielded) {
      origin.writtenIn = this.writeNumber
    }

    let emits: Emit[] | null = null

    this.depth++

    try {
      this.applyWrite(fqPropertyName, value, isEvent, target)
    } finally {
      if (shielded) {
        origin.writtenIn = 0
      }

      if (--this.depth === 0) {
        emits = this.settle()
      }
    }

    for (const [fqEventName, payload] of emits ?? NONE) {
      this.emitPayload(fqEventName, payload)
    }
  }

  private emitPayload(fqEventName: FQPropertyName, payload: object): void {
    const node = this.findInterestNode(fqEventName)
    const listeners = node?.listeners ?? null

    if (Array.isArray(listeners)) {
      const told = listeners as readonly StateEmittedHandler[]

      for (let i = 0; i < told.length; i++) {
        if (node!.listeners === told || isMember(node!.listeners, told[i])) {
          told[i](fqEventName, payload)
        }
      }

      if (node!.listeners !== told) {
        for (const listener of collectAdded(node!.listeners, told)) {
          listener(fqEventName, payload)
        }
      }
    } else if (listeners instanceof Set) {
      for (const listener of listeners) {
        listener(fqEventName, payload)
      }
    } else if (listeners !== null) {
      ;(listeners as StateEmittedHandler)(fqEventName, payload)
    }
  }

  private settle(): Emit[] | null {
    const emits = this.pendingEmits
    const releases = this.pendingReleases

    this.writeNumber++
    this.writtenPaths.clear()
    this.pendingEmits = null
    this.pendingReleases = null

    for (const [fqEventName] of emits ?? NONE) {
      if (!this.isInterested(fqEventName)) {
        this.deleteValue(fqEventName)
      }
    }

    for (const node of releases ?? NONE) {
      this.releaseIfUnused(node)
    }

    return emits
  }

  // An event's payload is a new occurrence, so every field of it is new - even
  // one read through an object the last payload shares, as an element is.
  private applyWrite(
    fqPropertyName: FQPropertyName | undefined,
    value: unknown,
    isEvent = false,
    target?: InterestNode,
  ): void {
    let component: string
    let segments: string[]
    let cursor: InterestNode | undefined
    let above: InterestNode | null = null

    if (target) {
      segments = this.targetSegments
      segments.length = 0
      component = collectPath(target, segments).key
      cursor = target
      above = target.parent
    } else {
      component = getComponentName(fqPropertyName!)
      segments = getPropertySegments(getPropertyName(fqPropertyName!))
      cursor = this.interestRoots.get(component)

      for (let i = 0; cursor && i < segments.length; i++) {
        above = cursor
        cursor = findChild(cursor, segments[i])
      }
    }

    if (cursor ? this.isWritten(cursor) : this.writtenPaths.has(fqPropertyName!)) {
      return
    }

    let root = this.data.get(component)
    const oldValue = readAtPath(root, segments)

    if (
      cursor &&
      Object.is(oldValue, value) &&
      ((!isEvent && (!isObject(value) || isPlainContainer(value))) || hasAncestor(cursor, this.isWritten))
    ) {
      return
    }

    if (cursor) {
      cursor.writtenIn = this.writeNumber
    } else {
      this.writtenPaths.add(fqPropertyName!)
    }

    let ancestors: InterestNode[] | undefined
    let ancestorValues: unknown[] | undefined

    for (; above; above = above.parent) {
      if (isNotified(above)) {
        ;(ancestors ??= []).push(above)
        ;(ancestorValues ??= []).push(this.readStored(above))
      }
    }

    if (!root) {
      root = {}
      this.data.set(component, root)
    }

    // A write to the whole component changes its data object in place, so what
    // was there is kept aside to compare with.
    const oldCursor = segments.length === 0 && isObject(oldValue) ? { ...oldValue } : oldValue

    writeAtPath(root, segments, value)

    const changed = cursor
      ? this.collectChanged(cursor, oldCursor, segments.length === 0 ? root : value, isEvent)
      : NONE

    for (let i = 0; i < changed.length; i += 2) {
      const node = changed[i] as InterestNode
      const newValue = this.readStored(node)

      if (isEvent || !Object.is(changed[i + 1], newValue)) {
        this.emitAt(node, newValue, changed[i + 1])
      }
    }

    for (let i = (ancestors?.length ?? 0) - 1; i >= 0; i--) {
      this.emitAt(ancestors![i], this.readStored(ancestors![i]), ancestorValues![i])
    }
  }

  // The notified nodes at and below a written path whose values changed, each
  // followed by its old value. Each node's values are read from its parent's,
  // and a value that is the very one it was leaves everything below it as it
  // was - except an event's, every field of which is new.
  private collectChanged(
    cursor: InterestNode,
    oldValue: unknown,
    newValue: unknown,
    isEvent: boolean,
  ): readonly unknown[] {
    if (cursor.children === null) {
      return (isEvent || !Object.is(oldValue, newValue)) && isNotified(cursor) ? [cursor, oldValue] : NONE
    }

    let changed: unknown[] | null = null
    const nodes = this.changedNodes
    const olds = this.changedOlds
    const news = this.changedNews

    nodes.push(cursor)
    olds.push(oldValue)
    news.push(newValue)

    while (nodes.length) {
      const node = nodes.pop()!
      const old = olds.pop()
      const current = news.pop()

      if (!isEvent && Object.is(old, current)) {
        continue
      }

      if (isNotified(node)) {
        ;(changed ??= []).push(node, old)
      }

      const children = node.children

      if (children === null) {
        continue
      }

      if (Array.isArray(children)) {
        for (let i = 0; i < children.length; i++) {
          const child = children[i] as InterestNode

          nodes.push(child)
          olds.push(isObject(old) ? old[child.key] : undefined)
          news.push(isObject(current) ? current[child.key] : undefined)
        }
      } else if (children instanceof Map) {
        for (const child of children.values()) {
          nodes.push(child)
          olds.push(isObject(old) ? old[child.key] : undefined)
          news.push(isObject(current) ? current[child.key] : undefined)
        }
      } else {
        const child = children as InterestNode

        nodes.push(child)
        olds.push(isObject(old) ? old[child.key] : undefined)
        news.push(isObject(current) ? current[child.key] : undefined)
      }
    }

    return changed ?? NONE
  }

  // Members are told as a set tells them: one removed meanwhile is not told, and
  // one added meanwhile is, after the rest.
  private emitAt(node: InterestNode, newValue: unknown, oldValue: unknown): void {
    const handlers = node.handlers

    if (Array.isArray(handlers)) {
      const told = handlers as readonly (StateChangedHandler | NodeWatcher)[]

      for (let i = 0; i < told.length; i++) {
        if (node.handlers === told || isMember(node.handlers, told[i])) {
          notify(node, told[i], newValue, oldValue)
        }
      }

      if (node.handlers !== told) {
        for (const handler of collectAdded(node.handlers, told)) {
          notify(node, handler, newValue, oldValue)
        }
      }
    } else if (handlers instanceof Set) {
      for (const handler of handlers) {
        notify(node, handler, newValue, oldValue)
      }
    } else if (handlers !== null) {
      notify(node, handlers as StateChangedHandler | NodeWatcher, newValue, oldValue)
    }

    const bindings = node.bindings

    if (Array.isArray(bindings)) {
      const told = bindings as readonly InterestNode[]

      for (let i = 0; i < told.length; i++) {
        if (node.bindings === told || isMember(node.bindings, told[i])) {
          this.passOn(node, told[i], newValue)
        }
      }

      if (node.bindings !== told) {
        for (const neighbor of collectAdded(node.bindings, told)) {
          this.passOn(node, neighbor, newValue)
        }
      }
    } else if (bindings instanceof Set) {
      for (const neighbor of bindings) {
        this.passOn(node, neighbor, newValue)
      }
    } else if (bindings !== null) {
      this.passOn(node, bindings as InterestNode, newValue)
    }
  }

  // A neighbor fed by the node alone, which nothing reads or watches, is only
  // marked stale: it takes the value once something does. One written earlier in
  // this write already holds it.
  private passOn(node: InterestNode, neighbor: InterestNode, value: unknown): void {
    if (!isFedOnlyBy(neighbor, node)) {
      this.applyWrite(undefined, value, false, neighbor)
    } else if (!this.isWritten(neighbor)) {
      this.markStale(neighbor)
    }
  }

  private deleteValue(fqPropertyName: FQPropertyName): void {
    const component = getComponentName(fqPropertyName)
    const root = this.data.get(component)

    if (!root) {
      return
    }

    deleteAtPath(root, getPropertySegments(getPropertyName(fqPropertyName)))

    if (isEmpty(root) && !this.interestRoots.has(component)) {
      this.data.delete(component)
    }
  }

  // A node still of interest is released again as it loses the last of it.
  private scheduleRelease(node: InterestNode): void {
    if (hasInterest(node)) {
      return
    }

    if (this.depth > 0) {
      ;(this.pendingReleases ??= new Set()).add(node)
    } else {
      this.releaseIfUnused(node)
    }
  }

  // A pruned node lets go of its parent, so one released after it was pruned -
  // twice in one write - or held across a clear is no longer in the tree: what
  // it prunes is no one's, and no value is let go of for it.
  private releaseIfUnused(node: InterestNode): void {
    if (hasInterest(node)) {
      return
    }

    let depth = 0

    for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
      depth++
    }

    let pruned = 0
    let property = ""

    while (node.parent && !hasInterest(node)) {
      const parent: InterestNode = node.parent

      removeChild(parent, node)
      node.parent = null

      if (parent.parent === null) {
        this.countRootChild(node.key, -1)
      }
      property = node.key
      node = parent
      pruned++
    }

    const isRoot = node.parent === null && this.interestRoots.get(node.key) === node

    if (!isRoot) {
      return
    }

    // Only a component's own property is let go of: a field of a value stays in
    // it, as a copy of the value without it would only hold more - and so does
    // a value the component's root holds as a whole.
    const root = isHeldValue(node) ? undefined : this.data.get(node.key)

    if (root && pruned === depth && depth > 0 && Object.hasOwn(root, property)) {
      delete root[property]
    }

    if (!hasInterest(node)) {
      this.interestRoots.delete(node.key)
      this.aliases.delete(node)

      if (this.recentRoot === node) {
        this.recentRoot = null
      }

      if (this.otherRoot === node) {
        this.otherRoot = null
      }

      if (root && isEmpty(root)) {
        this.data.delete(node.key)
      }
    }
  }

  private readonly isWritten = (node: InterestNode): boolean =>
    node.writtenIn === this.writeNumber ||
    (this.writtenPaths.size > 0 && this.writtenPaths.has(StateManager.formatPath(node)))
}
