import { performance } from "node:perf_hooks"
import type { Component, IComponentManager, IState } from "@heleonix/hx-core"
import type { IComponentDefinition } from "@heleonix/hx-language"

// End-to-end benchmark of a whole application with everything bound: a keyed
// list rendered by the server runtime, so it times the framework's JavaScript
// alone - definitions compiled from `.hxm` text, components, bindings, state,
// scheduling and the platform's node writes - with no browser layout or paint.
// Run through `tools/bench/run.mjs`, which bundles it like a production build.
;(globalThis as { DEV?: boolean }).DEV = false

const { Application, DefinitionSource } = await import("@heleonix/hx-core")
const { WebServerApplicationRuntime } = await import("@heleonix/hx-platform-web-server")
const { ComponentCompiler } = await import("@heleonix/hx-compiler-components")
const { joinFQPropertyName } = await import("@heleonix/hx-language")

type Mode = "ops" | "memory" | "count" | "check" | "profile"
type Workload = "jfb" | "orders"

interface IRow {
  [field: string]: unknown
}

interface IListProbe {
  readonly usage: { readonly tag: string }
  readonly children: readonly IListProbe[]
  readonly rendering?: Promise<void>
}

interface ISchedulerProbe {
  readonly computeScheduled: boolean
}

// Samples only the operations themselves, not the applications set up around them.
interface IProfiler {
  start(): Promise<void>
  stop(): Promise<void>
}

interface IProfileNode {
  id: number
  callFrame: { functionName: string; url: string; lineNumber: number }
}

interface IProfile {
  nodes: IProfileNode[]
  samples: number[]
  timeDeltas: number[]
}

interface IRuntimeProbe {
  readonly eventLoop: { runFrames(): void }
  renderContent(): string
}

const args = process.argv.slice(2)
const mode = (args[0] ?? "ops") as Mode
const workloads: readonly Workload[] = args[1] ? [args[1] as Workload] : ["jfb", "orders"]
const size = Number(args[2] ?? 1000)
const filter = args[3] ?? ""

let profiler: IProfiler | undefined

const gc = (globalThis as { gc?: () => void }).gc

const ORDER_FIELDS = [
  "number",
  "status",
  "total",
  "customer.name",
  "customer.email",
  "customer.address.city",
  "createdAt",
  "updatedAt",
  "customer.address.zip",
  "note",
]

// js-framework-benchmark's keyed row, and an order row of ten bound fields.
const ROWS: Record<Workload, string> = {
  jfb: `<tr class={item.cls}>
      <td class="col-md-1">{item.id}</td>
      <td class="col-md-4"><a>{item.label}</a></td>
      <td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td>
      <td class="col-md-6"></td>
    </tr>`,
  orders: `<tr class={item.status}>${ORDER_FIELDS.map((field) => `<td class="cell">{item.${field}}</td>`).join("")}</tr>`,
}

function createPageSource(row: string): string {
  return `<Component>
  <table class="table table-hover table-striped test-data">
    <tbody>
      <List name="rows" items={rows} key="id">
        <Item:Component>${row}</Item:Component>
      </List>
    </tbody>
  </table>
</Component>`
}

async function compilePage(workload: Workload): Promise<IComponentDefinition> {
  return new ComponentCompiler().compile(createPageSource(ROWS[workload]), {}, { name: "Page" })
}

// --- data ---------------------------------------------------------------------------------------

const ADJECTIVES = ["pretty", "large", "big", "small", "tall", "short", "long", "handsome", "plain", "quaint", "clean"]
const COLOURS = ["red", "yellow", "blue", "green", "pink", "brown", "purple", "white", "black", "orange"]
const NOUNS = ["table", "chair", "house", "bbq", "desk", "car", "pony", "cookie", "sandwich", "burger", "pizza"]
const STATUSES = ["new", "paid", "packed", "shipped", "delivered", "returned"]
const CITIES = ["Kyiv", "Lviv", "Odesa", "Berlin", "Warsaw", "Prague", "Vienna", "Paris"]
const WORDS = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore".split(
  " ",
)

let nextId = 1
let seed = 7

function pickNext(max: number): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff

  return seed % max
}

function createJfbRows(count: number): IRow[] {
  return Array.from({ length: count }, () => ({
    id: nextId++,
    label: `${ADJECTIVES[pickNext(ADJECTIVES.length)]} ${COLOURS[pickNext(COLOURS.length)]} ${NOUNS[pickNext(NOUNS.length)]}`,
  }))
}

function createRandom(start: number): () => number {
  let state = Math.imul(start, 2654435761) >>> 0 || 1

  return () => {
    state ^= state << 13
    state >>>= 0
    state ^= state >>> 17
    state ^= state << 5
    state >>>= 0

    return state / 4294967296
  }
}

function createOrder(index: number, isChanged: boolean): IRow {
  const random = createRandom(index + 1)
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)]
  const words = (count: number): string => Array.from({ length: count }, () => pick(WORDS)).join(" ")
  const lines = Array.from({ length: 2 + Math.floor(random() * 3) }, (_, line) => ({
    sku: `SKU-${index}-${line}`,
    name: words(3),
    qty: 1 + Math.floor(random() * 5),
    price: Math.round(random() * 20000) / 100,
  }))
  const status = pick(STATUSES)

  return {
    id: `ord-${index}`,
    number: 100000 + index,
    status: isChanged && index % 10 === 0 ? "cancelled" : status,
    createdAt: new Date(1.7e12 + index * 61000).toISOString(),
    updatedAt: new Date(1.7e12 + index * 61000 + 3600000).toISOString(),
    total: Math.round(lines.reduce((sum, line) => sum + line.qty * line.price, 0) * 100) / 100,
    currency: "EUR",
    note: words(12),
    tags: [pick(WORDS), pick(WORDS)],
    customer: {
      id: `cus-${index % 5000}`,
      name: `Customer ${index}`,
      email: `customer${index}@example.com`,
      address: { street: words(2), city: pick(CITIES), zip: String(10000 + index), country: "UA" },
    },
    lines,
    flags: { gift: random() < 0.1, express: random() < 0.3 },
  }
}

// A backend's response, parsed as it arrives: fresh objects every time.
function formatOrders(count: number, isChanged = false): string {
  return JSON.stringify(Array.from({ length: count }, (_, index) => createOrder(index, isChanged)))
}

// --- application --------------------------------------------------------------------------------

let currentPage: IComponentDefinition | undefined

class PageSource extends DefinitionSource<IComponentDefinition> {
  public loadDefinitions(name: string): Promise<readonly IComponentDefinition[]> {
    return Promise.resolve(name === "Page" && currentPage ? [currentPage] : [])
  }
}

class BenchRuntime extends WebServerApplicationRuntime {
  public static last: BenchRuntime | undefined

  public constructor() {
    super()

    BenchRuntime.last = this
  }
}

class BenchApplication extends Application {
  public readonly server: IRuntimeProbe

  public constructor() {
    super("Page", { runtime: BenchRuntime, componentDefinition: { sources: [PageSource] } })

    this.server = BenchRuntime.last as unknown as IRuntimeProbe
  }

  public get root(): Component | undefined {
    return this.rootComponent
  }

  public get store(): IState {
    return this.state
  }

  public get isComputing(): boolean {
    return (this.scheduler as unknown as ISchedulerProbe).computeScheduled
  }

  public write(path: string, value: unknown): void {
    this.state.setValue(joinFQPropertyName("Page", path), value)
  }

  public readRows(): IRow[] {
    return (this.state.getValue(joinFQPropertyName("Page", "rows")) as IRow[]).slice()
  }
}

function findList(component: IListProbe | undefined): IListProbe | undefined {
  if (!component || component.usage.tag === "List") {
    return component
  }

  for (const child of component.children) {
    const found = findList(child)

    if (found) {
      return found
    }
  }

  return undefined
}

function findComponentManager(component: Component | undefined): IComponentManager | undefined {
  return (component as unknown as { context?: { components: IComponentManager } } | undefined)?.context?.components
}

const waitImmediate = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

// Done once the list renders nothing more and no compute is scheduled; the
// frames then commit every write to the nodes.
async function settle(app: BenchApplication): Promise<void> {
  const list = findList(app.root as unknown as IListProbe)

  for (let i = 0; i < 10000; i++) {
    await waitImmediate()

    const rendering = list?.rendering

    await rendering
    await waitImmediate()

    if (list?.rendering === rendering && !app.isComputing) {
      break
    }
  }

  app.server.eventLoop.runFrames()
}

async function startApplication(rows: readonly IRow[] = []): Promise<BenchApplication> {
  const app = new BenchApplication()

  app.write("rows", rows)

  await app.start()
  await settle(app)

  return app
}

function findMedian(values: readonly number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
}

function round(value: number, digits = 1): number {
  return Math.round(value * 10 ** digits) / 10 ** digits
}

async function timeOperation(
  prepare: (app: BenchApplication) => Promise<void> | void,
  operation: (app: BenchApplication) => void,
  runs: number,
): Promise<number> {
  const times: number[] = []

  for (let run = 0; run < runs + 2; run++) {
    const app = await startApplication()

    await prepare(app)

    gc?.()

    await profiler?.start()

    const start = performance.now()

    operation(app)

    await settle(app)

    if (run >= 2) {
      times.push(performance.now() - start)
    }

    await profiler?.stop()

    app.stop()
  }

  return round(findMedian(times))
}

function readHeap(): number {
  gc?.()
  gc?.()

  return process.memoryUsage().heapUsed
}

// --- operations ---------------------------------------------------------------------------------

type Operations = Record<string, () => Promise<number>>

function createJfbOperations(count: number): Operations {
  const runs = 7
  const created = async (app: BenchApplication): Promise<void> => {
    app.write("rows", createJfbRows(count))

    await settle(app)
  }

  return {
    [`create ${count} rows`]: () =>
      timeOperation(
        () => {},
        (app) => app.write("rows", createJfbRows(count)),
        runs,
      ),
    [`replace all ${count} rows`]: () => timeOperation(created, (app) => app.write("rows", createJfbRows(count)), runs),
    "partial update (every 10th row)": () =>
      timeOperation(
        created,
        (app) => {
          const rows = app.readRows()

          for (let i = 0; i < rows.length; i += 10) {
            rows[i] = { ...rows[i], label: `${String(rows[i].label)} !!!` }
          }

          app.write("rows", rows)
        },
        runs,
      ),
    "select row": () =>
      timeOperation(
        async (app) => {
          await created(app)

          app.write("rows.3.cls", "danger")

          await settle(app)
        },
        (app) => {
          app.write("rows.3.cls", "")
          app.write("rows.7.cls", "danger")
        },
        runs,
      ),
    "swap rows (2nd and 2nd last)": () =>
      timeOperation(
        created,
        (app) => {
          const rows = app.readRows()
          const second = rows[1]

          rows[1] = rows[rows.length - 2]
          rows[rows.length - 2] = second

          app.write("rows", rows)
        },
        runs,
      ),
    "remove row (middle)": () =>
      timeOperation(
        created,
        (app) => {
          const rows = app.readRows()

          rows.splice(Math.floor(rows.length / 2), 1)

          app.write("rows", rows)
        },
        runs,
      ),
    [`create ${count * 10} rows`]: () =>
      timeOperation(
        () => {},
        (app) => app.write("rows", createJfbRows(count * 10)),
        3,
      ),
    [`append ${count} rows`]: () =>
      timeOperation(created, (app) => app.write("rows", [...app.readRows(), ...createJfbRows(count)]), runs),
    [`clear ${count} rows`]: () => timeOperation(created, (app) => app.write("rows", []), runs),
  }
}

function createOrderOperations(count: number): Operations {
  const runs = count >= 5000 ? 3 : 5
  const json = formatOrders(count)
  const changedJson = formatOrders(count, true)
  const created = async (app: BenchApplication): Promise<void> => {
    app.write("rows", JSON.parse(json))

    await settle(app)
  }

  return {
    [`create ${count} rows`]: () =>
      timeOperation(
        () => {},
        (app) => app.write("rows", JSON.parse(json)),
        runs,
      ),
    "refresh, identical content": () => timeOperation(created, (app) => app.write("rows", JSON.parse(json)), runs),
    "refresh, 10% of rows changed": () =>
      timeOperation(created, (app) => app.write("rows", JSON.parse(changedJson)), runs),
    "edit one field of one row": () =>
      timeOperation(created, (app) => app.write(`rows.${Math.floor(count / 2)}.status`, "cancelled"), runs),
    "append 100 rows": () =>
      timeOperation(
        created,
        (app) => {
          const added = (JSON.parse(formatOrders(100)) as IRow[]).map((order) => ({
            ...order,
            id: `${String(order.id)}-new`,
          }))

          app.write("rows", [...app.readRows(), ...added])
        },
        runs,
      ),
    "remove row (middle)": () =>
      timeOperation(
        created,
        (app) => {
          const rows = app.readRows()

          rows.splice(Math.floor(count / 2), 1)

          app.write("rows", rows)
        },
        runs,
      ),
  }
}

function createRows(workload: Workload, count: number): IRow[] {
  return workload === "jfb" ? createJfbRows(count) : (JSON.parse(formatOrders(count)) as IRow[])
}

// --- modes --------------------------------------------------------------------------------------

const results: Record<string, number> = {}

function report(key: string, value: number, unit: string): void {
  results[key] = value

  console.log(`${key.padEnd(52)} ${String(value).padStart(10)} ${unit}`)
}

// Self time by function, each function located by the module the bundle took it from.
async function startProfiling(): Promise<() => void> {
  const { Session } = await import("node:inspector/promises")
  const { readFileSync } = await import("node:fs")
  const session = new Session()
  const self = new Map<string, number>()
  const markers: [number, string][] = []

  readFileSync(process.argv[1], "utf8")
    .split("\n")
    .forEach((line, index) => {
      const marker = /^\/\/ (.+\.(?:ts|js))$/.exec(line)

      if (marker) {
        markers.push([index, marker[1].split("/").pop()!])
      }
    })

  const findModule = (line: number): string => {
    let found = ""

    for (const [start, name] of markers) {
      if (start > line) {
        break
      }

      found = name
    }

    return found
  }

  session.connect()

  await session.post("Profiler.enable")
  await session.post("Profiler.setSamplingInterval", { interval: 50 })

  profiler = {
    start: () => session.post("Profiler.start"),
    stop: async () => {
      const { profile } = (await session.post("Profiler.stop")) as unknown as { profile: IProfile }
      const nodes = new Map(profile.nodes.map((node) => [node.id, node]))

      for (let i = 0; i < profile.samples.length; i++) {
        const frame = nodes.get(profile.samples[i])!.callFrame
        const where = frame.url.endsWith(".mjs") ? findModule(frame.lineNumber) : frame.url ? "node" : ""
        const name = `${frame.functionName || "(anonymous)"} ${where}`

        // The profiler's own calls and the waits between turns are no work of the application.
        if (frame.functionName === "(idle)" || (frame.functionName === "post" && where === "node")) {
          continue
        }

        self.set(name, (self.get(name) ?? 0) + (profile.timeDeltas[i] ?? 0))
      }
    },
  }

  return () => {
    const total = [...self.values()].reduce((sum, value) => sum + value, 0)

    console.log(`\nsampled ${Math.round(total / 1000)} ms`)

    for (const [name, value] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 40)) {
      console.log(`${((value / total) * 100).toFixed(1).padStart(5)}%  ${name}`)
    }
  }
}

const printProfile = mode === "profile" ? await startProfiling() : undefined

for (const workload of workloads) {
  currentPage = await compilePage(workload)

  if (mode === "ops" || mode === "profile") {
    const operations = workload === "jfb" ? createJfbOperations(size) : createOrderOperations(size)

    for (const [name, operation] of Object.entries(operations)) {
      if (name.includes(filter)) {
        report(`${workload} ${size} | ${name}`, await operation(), "ms")
      }
    }
  }

  if (mode === "memory") {
    const rows = createRows(workload, size)
    const app = await startApplication()
    const before = readHeap()

    app.write("rows", rows)

    await settle(app)

    report(`${workload} ${size} | memory per row`, Math.round((readHeap() - before) / size), "B")

    app.stop()
  }

  if (mode === "count") {
    const app = await startApplication(createRows(workload, size))
    const components = findComponentManager(app.root)!
    const counts: Record<string, number> = {}
    const count = (target: object, method: string, label: string): void => {
      const original = (target as Record<string, (...values: unknown[]) => unknown>)[method]

      ;(target as Record<string, unknown>)[method] = function (this: unknown, ...values: unknown[]): unknown {
        counts[label] = (counts[label] ?? 0) + 1

        return original.apply(this, values)
      }
    }

    count(components, "build", "component builds")
    count(components, "update", "component updates")
    count(components, "destroy", "component destroys")
    count(app.store, "setValue", "state writes")
    count(app.store, "emitAt", "notified paths")

    const rows = app.readRows()

    rows.splice(Math.floor(size / 2), 1)
    app.write("rows", rows)

    await settle(app)

    for (const [label, value] of Object.entries(counts)) {
      report(`${workload} ${size} | remove row: ${label}`, value, "")
    }

    app.stop()
  }

  // The markup after each kind of change, to compare across runtime versions.
  if (mode === "check") {
    const app = await startApplication(createRows(workload, size))
    const field = workload === "jfb" ? "label" : "status"
    const steps: [string, (rows: IRow[]) => IRow[]][] = [
      ["create", (rows) => rows],
      ["swap", (rows) => [rows[rows.length - 2], ...rows.slice(1, -2), rows[0], rows[rows.length - 1]]],
      ["remove", (rows) => rows.filter((_, index) => index !== 1)],
      [
        "insert",
        (rows) => [
          ...rows.slice(0, 2),
          ...createRows(workload, 2).map((row) => ({ ...row, id: `new-${String(row.id)}` })),
          ...rows.slice(2),
        ],
      ],
      [
        "update",
        (rows) => rows.map((row, index) => (index % 3 === 0 ? { ...row, [field]: `${String(row[field])}!` } : row)),
      ],
      ["reverse", (rows) => [...rows].reverse()],
      ["clear", () => []],
      ["refill", () => createRows(workload, size)],
    ]

    for (const [name, step] of steps) {
      app.write("rows", step(app.readRows()))

      await settle(app)

      console.log(`${name}: ${app.server.renderContent()}`)
    }

    app.write("rows.1.cls", "danger")

    await settle(app)

    console.log(`select: ${app.server.renderContent()}`)

    app.stop()
  }
}

printProfile?.()

if (process.env.HX_BENCH_RESULTS) {
  const { writeFileSync } = await import("node:fs")

  writeFileSync(process.env.HX_BENCH_RESULTS, JSON.stringify(results))
}
