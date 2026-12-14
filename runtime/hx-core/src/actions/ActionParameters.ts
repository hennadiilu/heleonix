import type { FQPropertyName } from "@heleonix/hx-language"
import type { IState } from "../state/IState"
import type { StateChangedHandler } from "../state/StateChangedHandler"
import { copyContainer } from "../common/copyContainer"
import { freezeDeep } from "../common/freezeDeep"
import { isPlainContainer } from "../common/isPlainContainer"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"

type Container = Record<string, unknown>

type ArrayMethod = (this: unknown[], ...args: unknown[]) => unknown

const ARRAY_MUTATORS: ReadonlySet<string> = new Set([
  "copyWithin",
  "fill",
  "pop",
  "push",
  "reverse",
  "shift",
  "sort",
  "splice",
  "unshift",
])

// Methods reading an array without changing it, run on its data at once rather
// than item by item through the view.
const ARRAY_READERS: ReadonlySet<string> = new Set([
  "concat",
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "forEach",
  "includes",
  "indexOf",
  "join",
  "lastIndexOf",
  "map",
  "reduce",
  "reduceRight",
  "slice",
  "some",
  "toReversed",
  "toSorted",
  "toSpliced",
  "with",
])

// What a view shows. A path of a parameter is read as it is now, and a write into
// it is a write of the parameter; a copy - what an array method returned - is a
// value of the run's own, written back only when assigned to a parameter. The
// root is `values`.
interface ViewRecord {
  readonly owner: ActionParameters

  readonly kind: "root" | "path" | "copy"

  readonly parent: ViewRecord | undefined

  readonly key: string

  // A copy's value, changed in place once it is the copy's own.
  value: unknown

  view: object

  children: Map<string, object> | undefined

  // The views of an array's items, by index.
  items: (object | undefined)[] | undefined

  // What a path showed when last read, while nothing was written since.
  shown: unknown

  shownIn: number

  // The object at a path's place that the draft owns, with the stretch it was
  // made the draft's own in - its own while that place still holds it.
  own: unknown

  ownIn: number
}

// Where a view's target keeps its record, read through the view as well, never
// listed among its keys.
const RECORD = Symbol("record")

function findRecord(value: object): ViewRecord | undefined {
  return (value as { [RECORD]?: ViewRecord })[RECORD]
}

function isObject(value: unknown): value is Container {
  return value !== null && typeof value === "object"
}

// The index a key names in an array, or -1 for any other key.
function readIndex(key: string): number {
  const length = key.length

  if (length === 0 || length > 9 || (length > 1 && key.charCodeAt(0) === 48)) {
    return -1
  }

  let index = 0

  for (let i = 0; i < length; i++) {
    const digit = key.charCodeAt(i) - 48

    if (digit < 0 || digit > 9) {
      return -1
    }

    index = index * 10 + digit
  }

  return index
}

/**
 * The parameters of one run of an action, as the object its `execute` receives: each read is the current value of the
 * property bound to the parameter, the run's own writes included, and each write - into a nested object or an array as
 * well - a write of state. What one synchronous stretch of the run writes, up to its end or its next `await`, is
 * written as one: an object along a written path is copied once, then changed in place. An object read from it is a
 * view of the same kind, so nothing a run does changes an object state holds; an array method returning items returns
 * a copy of the run's own, each item a view made once it is used.
 */
export class ActionParameters {
  public readonly values: Record<string, unknown>

  private readonly known = new Map<string, unknown>()

  // Each parameter's value as last read from state, until state tells it changed.
  private readonly bases = new Map<string, unknown>()

  private readonly watchers = new Map<string, StateChangedHandler>()

  // What this stretch of the run wrote, by parameter, not written to state yet,
  // and the objects it copied to write into, its own to change in place.
  private drafts: Map<string, Container> | undefined

  private readonly written = new Set<object>()

  // Counts the stretches of the run, each written as one.
  private stretch = 0

  // Moves on with each write, of the run or of state, so a view reads its path
  // anew only once something was written.
  private version = 0

  // The objects the run's copies copied to change, theirs until one is written.
  private readonly copied = new Set<object>()

  private snapshot: Map<string, unknown> | undefined

  private readonly handler: ProxyHandler<object> = this.createHandler()

  public constructor(
    private readonly state: IState,
    private readonly action: string,
    private readonly targets: ReadonlyMap<string, FQPropertyName>,
    private readonly writable: ReadonlySet<string>,
    private readonly isLive: () => boolean,
  ) {
    this.values = this.createView("root", undefined, "", undefined, false) as Record<string, unknown>
  }

  /**
   * The data a value read from parameters shows, as state holds it - the run's own writes included - or the value
   * itself when it is not such a view. Writes after it copy what they change rather than change what it returned,
   * and a development build freezes it.
   */
  public static getRaw(value: unknown): unknown {
    const record = isObject(value) ? findRecord(value) : undefined

    if (!record) {
      return value
    }

    const owner = record.owner
    const raw = record.kind === "root" ? owner.unwrap({ ...(value as Container) }) : owner.readPath(record)

    owner.written.clear()
    owner.copied.clear()
    owner.stretch++

    if (DEV) {
      freezeDeep(raw)
    }

    return raw
  }

  /** Writes what the current stretch of the run wrote: each parameter it wrote, once. */
  public flush(): void {
    const drafts = this.drafts

    if (!drafts) {
      return
    }

    this.drafts = undefined
    this.written.clear()
    this.stretch++
    this.version++

    if (!this.snapshot && !this.isLive()) {
      this.close()
    }

    if (this.snapshot) {
      return
    }

    for (const [name, draft] of drafts) {
      this.state.setValue(this.targets.get(name)!, draft.value)
      this.known.set(name, draft.value)
    }
  }

  /** Ends the run: what it wrote is written, reads return the values it ended with, and writes are dropped. */
  public close(): void {
    if (this.snapshot) {
      return
    }

    const isLive = this.isLive()

    if (isLive) {
      this.flush()
    } else {
      this.drafts = undefined
    }

    this.written.clear()
    this.copied.clear()
    this.stretch++
    this.version++
    this.snapshot = new Map()

    for (const [name, fqName] of this.targets) {
      this.snapshot.set(name, isLive ? this.state.getValue(fqName) : this.known.get(name))
    }

    for (const [name, watcher] of this.watchers) {
      this.state.changed.off(this.targets.get(name)!, watcher)
    }

    this.watchers.clear()
    this.bases.clear()
  }

  // Another parameter may stand for the state a written one does, so it is read
  // once what was written is.
  private readParameter(name: string): unknown {
    const fqName = this.targets.get(name)

    if (fqName === undefined) {
      return undefined
    }

    if (!this.snapshot && !this.isLive()) {
      this.close()
    }

    if (this.snapshot) {
      return this.snapshot.get(name)
    }

    const draft = this.drafts?.get(name)

    if (draft) {
      return draft.value
    }

    if (this.drafts) {
      this.flush()
    }

    if (this.bases.has(name)) {
      return this.bases.get(name)
    }

    const value = this.state.getValue(fqName)

    this.bases.set(name, value)
    this.known.set(name, value)

    if (!this.watchers.has(name)) {
      const watcher: StateChangedHandler = () => {
        this.bases.delete(name)
        this.version++
      }

      this.watchers.set(name, watcher)
      this.state.changed.on(fqName, watcher)
    }

    return value
  }

  private readPath(record: ViewRecord): unknown {
    if (record.kind === "copy") {
      return record.value
    }

    if (!this.snapshot && !this.isLive()) {
      this.close()
    }

    return this.readShown(record)
  }

  private readShown(record: ViewRecord): unknown {
    if (record.shownIn === this.version) {
      return record.shown
    }

    const parent = record.parent!
    let value: unknown

    if (parent.kind === "root") {
      value = this.readParameter(record.key)
    } else {
      const container = this.readShown(parent)

      value = isObject(container) ? container[record.key] : undefined
    }

    record.shown = value
    record.shownIn = this.version

    return value
  }

  private collectSegments(record: ViewRecord): string[] {
    const segments: string[] = []

    for (let current = record; current.kind === "path"; current = current.parent!) {
      segments.push(current.key)
    }

    return segments.reverse()
  }

  // The parameter's draft a write of this stretch of the run goes into, or none,
  // the write dropped - the write being of `key` in the record's object. Only a
  // write replacing the whole parameter needs nothing of what it held.
  private openWrite(name: string, needsValue: boolean, record: ViewRecord, key: string): Container | undefined {
    if (!this.snapshot && !this.isLive()) {
      this.close()
    }

    if (this.snapshot || !this.targets.has(name)) {
      return undefined
    }

    if (!this.writable.has(name)) {
      throw new HeleonixError(
        Errors.unwritableActionParameter,
        this.action,
        [...this.collectSegments(record), key].join("."),
      )
    }

    return this.openDraft(name, needsValue)
  }

  // The object at a path, the draft's own to change in place: each object along
  // the path copied unless it is the draft's own already, as a view remembers for
  // the stretch while its place still holds the object.
  private openOwnAt(record: ViewRecord, written: ViewRecord, key: string): Container | undefined {
    const parent = record.parent!
    const isParameter = parent.kind === "root"
    const holder = isParameter ? this.openWrite(record.key, true, written, key) : this.openOwnAt(parent, written, key)

    if (!holder) {
      return undefined
    }

    const place = isParameter ? "value" : record.key
    const current = holder[place]

    if (record.ownIn === this.stretch && record.own === current) {
      return current as Container
    }

    const own = this.ownWritten(current)

    holder[place] = own
    record.own = own
    record.ownIn = this.stretch

    return own
  }

  private openDraft(name: string, needsValue: boolean): Container {
    const existing = this.drafts?.get(name)

    if (existing) {
      return existing
    }

    const draft: Container = { value: needsValue ? this.readParameter(name) : undefined }

    if (!this.drafts) {
      this.drafts = new Map()

      void Promise.resolve().then(() => this.flush())
    }

    this.drafts.set(name, draft)

    return draft
  }

  // An object state may hold is copied before it is changed - an instance of a
  // class is changed in place, as state changes one; anything else becomes an object.
  private ownWritten(value: unknown): Container {
    if (isObject(value) && (this.written.has(value) || !isPlainContainer(value))) {
      return value
    }

    const own = isObject(value) ? copyContainer(value) : {}

    this.written.add(own)

    return own
  }

  private writeParameter(record: ViewRecord, name: string, value: unknown): void {
    const draft = this.openWrite(name, false, record, name)

    if (draft) {
      draft.value = value
    }
  }

  private removeAt(record: ViewRecord, key: string): void {
    if (record.kind === "root") {
      this.writeParameter(record, key, undefined)

      return
    }

    const container = this.readPath(record)

    if (isPlainContainer(container) && Object.hasOwn(container, key)) {
      const own = this.openOwnAt(record, record, key)

      if (own) {
        delete own[key]
      }
    }
  }

  // The data a value shows, views and copies replaced by theirs. A copy written
  // somewhere is no longer the run's own, so changing it again copies it first.
  // Only the objects on the way down are kept, to stop at a cycle.
  private unwrap(value: unknown, ancestors: object[] = []): unknown {
    if (!isObject(value)) {
      return value
    }

    const record = findRecord(value)

    if (record) {
      if (record.kind === "copy") {
        record.owner.copied.clear()
      }

      return record.kind === "root" ? record.owner.unwrap({ ...value }) : record.owner.readPath(record)
    }

    if (!isPlainContainer(value) || ancestors.includes(value)) {
      return value
    }

    ancestors.push(value)

    let copy: Container | undefined

    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index++) {
        const item: unknown = value[index]
        const raw = isObject(item) ? this.unwrap(item, ancestors) : item

        if (raw !== item) {
          copy ??= copyContainer(value)
          copy[index] = raw
        }
      }
    } else {
      for (const key in value) {
        const item = value[key]
        const raw = isObject(item) ? this.unwrap(item, ancestors) : item

        if (raw !== item) {
          copy ??= copyContainer(value)
          copy[key] = raw
        }
      }
    }

    ancestors.pop()

    return copy ?? value
  }

  // The data a value shows, to compare with.
  private readRaw(value: unknown): unknown {
    const record = isObject(value) ? findRecord(value) : undefined

    return record && record.kind !== "root" ? record.owner.readPath(record) : value
  }

  private createView(
    kind: ViewRecord["kind"],
    parent: ViewRecord | undefined,
    key: string,
    value: unknown,
    isArray: boolean,
  ): object {
    const target = isArray ? [] : {}
    const view = new Proxy(target, this.handler)
    const record: ViewRecord = {
      owner: this,
      kind,
      parent,
      key,
      value,
      view,
      children: undefined,
      items: undefined,
      shown: undefined,
      shownIn: -1,
      own: undefined,
      ownIn: -1,
    }

    ;(target as { [RECORD]?: ViewRecord })[RECORD] = record

    return view
  }

  // The same view each time for the same key, while what it shows stays an array
  // or an object.
  private presentChild(parent: ViewRecord, key: string, value: unknown): unknown {
    if (!isObject(value) || !isPlainContainer(value)) {
      return value
    }

    const isArray = Array.isArray(value)
    const existing = parent.children?.get(key)

    if (existing && Array.isArray(existing) === isArray) {
      return existing
    }

    const view = this.createChild(parent, key, value, isArray)

    ;(parent.children ??= new Map()).set(key, view)

    return view
  }

  // An array's item, as `presentChild` presents a member.
  private presentItem(parent: ViewRecord, index: number, value: unknown): unknown {
    if (!isObject(value) || !isPlainContainer(value)) {
      return value
    }

    const isArray = Array.isArray(value)
    const items = (parent.items ??= [])
    const existing = index < items.length ? items[index] : undefined

    if (existing && Array.isArray(existing) === isArray) {
      return existing
    }

    const view = this.createChild(parent, String(index), value, isArray)

    items[index] = view

    return view
  }

  private presentMember(parent: ViewRecord, container: Container, key: string): unknown {
    const index = Array.isArray(container) ? readIndex(key) : -1

    return index >= 0
      ? this.presentItem(parent, index, container[index])
      : this.presentChild(parent, key, container[key])
  }

  private createChild(parent: ViewRecord, key: string, value: unknown, isArray: boolean): object {
    const isCopy = parent.kind === "copy"

    return this.createView(isCopy ? "copy" : "path", parent, key, isCopy ? value : undefined, isArray)
  }

  private forgetChild(record: ViewRecord, key: string): void {
    record.children?.delete(key)

    if (record.items) {
      const index = readIndex(key)

      if (index >= 0 && index < record.items.length) {
        record.items[index] = undefined
      }
    }
  }

  // A copy of the run's own, nothing in it copied yet.
  private createCopy(items: unknown[]): object {
    this.copied.add(items)

    return this.createView("copy", undefined, "", items, true)
  }

  // A copy's value, its own to change in place: copied first, and put in its
  // parent's place, when it is not.
  private ownCopied(record: ViewRecord): Container {
    const value = record.value

    if (isObject(value) && (this.copied.has(value) || !isPlainContainer(value))) {
      return value
    }

    const own = isObject(value) ? copyContainer(value) : {}

    this.copied.add(own)
    record.value = own

    if (record.parent) {
      this.ownCopied(record.parent)[record.key] = own
    }

    return own
  }

  private createMutator(record: ViewRecord, method: string): (...args: unknown[]) => unknown {
    return (...args: unknown[]): unknown => {
      const apply = Array.prototype[method as keyof unknown[]] as ArrayMethod
      const items = args.map((arg) => this.unwrap(arg))
      let array: unknown[]

      if (record.kind === "copy") {
        array = this.ownCopied(record) as unknown as unknown[]
      } else {
        const current = this.readPath(record)

        if (!Array.isArray(current)) {
          return undefined
        }

        array =
          (this.openOwnAt(record, record.parent!, record.key) as unknown as unknown[] | undefined) ?? current.slice()
      }

      record.children = undefined
      record.items = undefined

      const result = apply.apply(array, items)

      this.version++

      return result === array ? record.view : result
    }
  }

  private createReader(record: ViewRecord, method: string): (...args: unknown[]) => unknown {
    return (...args: unknown[]): unknown => {
      const array = this.readPath(record) as unknown[]
      const view = record.view
      const present = (index: number): unknown => this.presentItem(record, index, array[index])
      const callback = args[0] as (...values: unknown[]) => unknown

      switch (method) {
        case "slice":
          return this.createCopy(array.slice(...(args as [number?, number?])))
        case "concat":
          return this.createCopy(array.concat(...args.map((arg) => this.unwrap(arg))))
        case "toReversed":
          return this.createCopy(array.slice().reverse())
        case "with": {
          const items = array.slice()
          const index = Number(args[0])

          items[index < 0 ? items.length + index : index] = this.unwrap(args[1])

          return this.createCopy(items)
        }
        case "toSpliced": {
          const items = array.slice()
          const added = args.slice(2).map((arg) => this.unwrap(arg))

          items.splice(Number(args[0]), args.length > 1 ? Number(args[1]) : items.length, ...added)

          return this.createCopy(items)
        }
        case "toSorted": {
          if (typeof callback !== "function") {
            return this.createCopy(array.slice().sort())
          }

          const order = array.map((_, index) => index).sort((a, b) => Number(callback(present(a), present(b))))

          return this.createCopy(order.map((index) => array[index]))
        }
        case "filter": {
          const items: unknown[] = []

          for (let index = 0; index < array.length; index++) {
            if (callback(present(index), index, view)) {
              items.push(array[index])
            }
          }

          return this.createCopy(items)
        }
        case "map": {
          const items = new Array<unknown>(array.length)

          for (let index = 0; index < array.length; index++) {
            items[index] = callback(present(index), index, view)
          }

          return items
        }
        case "forEach":
          for (let index = 0; index < array.length; index++) {
            callback(present(index), index, view)
          }

          return undefined
        case "find":
        case "findIndex":
          for (let index = 0; index < array.length; index++) {
            if (callback(present(index), index, view)) {
              return method === "find" ? present(index) : index
            }
          }

          return method === "find" ? undefined : -1
        case "findLast":
        case "findLastIndex":
          for (let index = array.length - 1; index >= 0; index--) {
            if (callback(present(index), index, view)) {
              return method === "findLast" ? present(index) : index
            }
          }

          return method === "findLast" ? undefined : -1
        case "some":
        case "every": {
          const isSome = method === "some"

          for (let index = 0; index < array.length; index++) {
            if (Boolean(callback(present(index), index, view)) === isSome) {
              return isSome
            }
          }

          return !isSome
        }
        case "reduce":
        case "reduceRight": {
          const step = method === "reduce" ? 1 : -1
          let index = step > 0 ? 0 : array.length - 1
          let accumulator: unknown

          if (args.length > 1) {
            accumulator = args[1]
          } else if (array.length === 0) {
            throw new TypeError("Reduce of empty array with no initial value")
          } else {
            accumulator = present(index)
            index += step
          }

          for (; index >= 0 && index < array.length; index += step) {
            accumulator = callback(accumulator, present(index), index, view)
          }

          return accumulator
        }
        case "includes":
          return array.includes(this.readRaw(args[0]), args[1] as number | undefined)
        case "indexOf":
          return array.indexOf(this.readRaw(args[0]), args[1] as number | undefined)
        case "lastIndexOf":
          return args.length > 1
            ? array.lastIndexOf(this.readRaw(args[0]), args[1] as number)
            : array.lastIndexOf(this.readRaw(args[0]))
        default:
          return array.join(args[0] as string | undefined)
      }
    }
  }

  private readMember(record: ViewRecord, target: object, key: string | symbol, receiver: unknown): unknown {
    if (typeof key === "symbol") {
      return Reflect.get(target, key, receiver)
    }

    if (record.kind === "root") {
      return this.targets.has(key)
        ? this.presentChild(record, key, this.readParameter(key))
        : Reflect.get(target, key, receiver)
    }

    const container = this.readPath(record)

    if (Array.isArray(container)) {
      const index = readIndex(key)

      if (index >= 0) {
        return index < container.length ? this.presentItem(record, index, container[index]) : undefined
      }

      if (key === "length") {
        return container.length
      }

      if (ARRAY_MUTATORS.has(key)) {
        return this.createMutator(record, key)
      }

      if (ARRAY_READERS.has(key)) {
        return this.createReader(record, key)
      }
    }

    if (!isObject(container) || !Object.hasOwn(container, key)) {
      return Reflect.get(target, key, receiver)
    }

    return this.presentChild(record, key, container[key])
  }

  private writeMember(record: ViewRecord, key: string, value: unknown): void {
    const raw = this.unwrap(value)

    this.forgetChild(record, key)

    if (record.kind === "copy") {
      this.ownCopied(record)[key] = raw
    } else if (record.kind === "root") {
      this.writeParameter(record, key, raw)
    } else {
      const holder = this.openOwnAt(record, record, key)

      if (holder) {
        holder[key] = raw
      }
    }

    this.version++
  }

  private deleteMember(record: ViewRecord, key: string): void {
    this.forgetChild(record, key)

    if (record.kind === "copy") {
      delete this.ownCopied(record)[key]
    } else {
      this.removeAt(record, key)
    }

    this.version++
  }

  private hasMember(record: ViewRecord, target: object, key: string | symbol): boolean {
    if (typeof key !== "string") {
      return Reflect.has(target, key)
    }

    if (record.kind === "root") {
      return this.targets.has(key) || Reflect.has(target, key)
    }

    const container = this.readPath(record)

    return (isObject(container) && Object.hasOwn(container, key)) || Reflect.has(target, key)
  }

  private readKeys(record: ViewRecord, target: object): string[] {
    if (record.kind === "root") {
      return [...this.targets.keys()]
    }

    const container = this.readPath(record)
    const keys = isObject(container) ? Object.getOwnPropertyNames(container) : []

    if (Array.isArray(target) && !keys.includes("length")) {
      keys.push("length")
    }

    return keys
  }

  private describe(record: ViewRecord, target: object, key: string | symbol): PropertyDescriptor | undefined {
    if (typeof key === "symbol") {
      return Reflect.getOwnPropertyDescriptor(target, key)
    }

    if (record.kind === "root") {
      return this.targets.has(key)
        ? {
            value: this.presentChild(record, key, this.readParameter(key)),
            writable: true,
            enumerable: true,
            configurable: true,
          }
        : undefined
    }

    const container = this.readPath(record)

    if (Array.isArray(target) && key === "length") {
      return {
        value: Array.isArray(container) ? container.length : 0,
        writable: true,
        enumerable: false,
        configurable: false,
      }
    }

    if (!isObject(container) || !Object.hasOwn(container, key)) {
      return undefined
    }

    return {
      value: this.presentMember(record, container, key),
      writable: true,
      enumerable: true,
      configurable: true,
    }
  }

  // One handler serves every view, each view's record found by its target.
  private createHandler(): ProxyHandler<object> {
    return {
      get: (target, key, receiver): unknown => this.readMember(findRecord(target)!, target, key, receiver),
      set: (target, key, value): boolean => {
        if (typeof key === "string") {
          this.writeMember(findRecord(target)!, key, value)
        }

        return true
      },
      deleteProperty: (target, key): boolean => {
        if (typeof key === "string") {
          this.deleteMember(findRecord(target)!, key)
        }

        return true
      },
      has: (target, key): boolean => this.hasMember(findRecord(target)!, target, key),
      ownKeys: (target): string[] => this.readKeys(findRecord(target)!, target),
      getOwnPropertyDescriptor: (target, key): PropertyDescriptor | undefined =>
        this.describe(findRecord(target)!, target, key),
    }
  }
}
