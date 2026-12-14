import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { TypeResolver, createNodeTypeProgramHosts } from "@heleonix/hx-analyzer"
import type { IDiscoveredComponent } from "@heleonix/hx-analyzer"

describe("TypeResolver.discover", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-discover-"))

  beforeAll(() => {
    fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
    // Minimal stand-ins for the hx-core bases (matched by name up the chain).
    fs.writeFileSync(
      path.join(root, "bases.ts"),
      `export abstract class Converter<TValue = unknown, TReturn = unknown, TParams = object> {
         abstract format(value: TValue, params: TParams): Promise<TReturn>
       }
       export abstract class Action<TParams = object> {
         abstract execute(params: TParams): Promise<void>
       }`,
    )
    fs.writeFileSync(
      path.join(root, "TruncateConverter.ts"),
      `import { Converter } from "./bases"
       interface TruncateParams {
         /** Max length. */
         length: number
         ellipsis?: 'dots' | 'none'
       }
       export class TruncateConverter extends Converter<string, string, TruncateParams> {
         static readonly hxName = "Truncate"
         async format(value: string, params: TruncateParams) { return value.slice(0, params.length) }
       }`,
    )
    fs.writeFileSync(
      path.join(root, "SubmitAction.ts"),
      `import { Action } from "./bases"
       export class SubmitAction extends Action<{ id: number }> {
         static readonly hxName = "Submit"
         async execute(params: { id: number }) { void params }
       }`,
    )
    fs.writeFileSync(
      path.join(root, "BadConverter.ts"),
      `import { Converter } from "./bases"
       // Declares no static hxName.
       export class Weird extends Converter<string, string, { n: number }> {
         async format(value: string) { return value }
       }`,
    )
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  describe("when the project is scanned", () => {
    it("then finds converter and action classes with declared names and resolved params", () => {
      const found = new Map(
        new TypeResolver(createNodeTypeProgramHosts([root])).resolve().classes.map((c) => [c.className, c]),
      )

      const truncate = found.get("TruncateConverter")!
      expect(truncate.base).toBe("Converter")
      expect(truncate.name).toBe("Truncate")
      expect(truncate.hasHxName).toBeTrue()
      const params = new Map(truncate.params.map((p) => [p.name, p]))
      expect(params.get("length")).toEqual(
        jasmine.objectContaining({ kind: "number", optional: false, docs: "Max length." }),
      )
      expect(params.get("ellipsis")).toEqual(
        jasmine.objectContaining({ kind: "enum", optional: true, enumValues: ["dots", "none"] }),
      )

      const submit = found.get("SubmitAction")!
      expect(submit.base).toBe("Action")
      expect(submit.name).toBe("Submit")
      expect(submit.params.map((p) => p.name)).toEqual(["id"])
    })

    it("then flags a class declaring no static hxName", () => {
      const found = new Map(
        new TypeResolver(createNodeTypeProgramHosts([root])).resolve().classes.map((c) => [c.className, c]),
      )

      expect(found.get("Weird")!.hasHxName).toBeFalse()
      expect(found.get("Weird")!.name).toBe("Weird")
    })
  })
})

describe("TypeResolver.discover, given programmatic components with part contracts and nested types", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-discover-parts-"))

  beforeAll(() => {
    fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
    fs.writeFileSync(
      path.join(root, "bases.ts"),
      `export abstract class Component<TProps = object, TEvents = object, TParts = undefined> {
         declare protected readonly __props?: TProps
         declare protected readonly __events?: TEvents
         declare protected readonly __parts?: TParts
       }
       export abstract class Handler<TProps = object> extends Component<TProps, object, Record<string, never>> {}`,
    )
    fs.writeFileSync(
      path.join(root, "components.ts"),
      `import { Component, Handler } from "./bases"
       export class Lister<T = unknown> extends Component<
         { items: readonly T[] },
         object,
         {
           Row: {
             /** The row's item. */
             item: T
             index: number
           }
         }
       > {
         static readonly hxName = "Lister"
       }
       export class OnTick extends Handler<{ interval: number }> {
         static readonly hxName = "OnTick"
       }
       export class Plain extends Component<{ text: string }> {
         static readonly hxName = "Plain"
       }
       export class Profile extends Component<{
         user: { name: string; tags: string[]; address?: { city: string }; born: Date }
         settings: { draw: () => void }
         handlers: (() => void)[]
       }> {
         static readonly hxName = "Profile"
       }`,
    )
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  function discover(): Map<string, IDiscoveredComponent> {
    const resolver = new TypeResolver(createNodeTypeProgramHosts([root]))

    return new Map(resolver.resolve().components.map((component) => [component.name, component]))
  }

  it("then reads what each part is given, the component's type parameters left open", () => {
    const lister = discover().get("Lister")!

    expect(lister.typeParameters).toEqual(["T"])
    expect(lister.props[0]).toEqual(
      jasmine.objectContaining({ name: "items", kind: "array", element: { kind: "unknown", parameter: "T" } }),
    )
    expect(lister.parts).toEqual([
      {
        tag: "Row",
        props: [
          jasmine.objectContaining({ name: "item", kind: "unknown", parameter: "T", docs: "The row's item." }),
          jasmine.objectContaining({ name: "index", kind: "number" }),
        ],
      },
    ])
  })

  it("then reads a base's part contracts declaring none as building nothing", () => {
    expect(discover().get("OnTick")!.parts).toEqual([])
  })

  it("then leaves the parts unknown when no part contracts are given", () => {
    expect(discover().get("Plain")!.parts).toBeUndefined()
  })

  it("then resolves object members and array elements, leaving library types opaque", () => {
    const user = discover()
      .get("Profile")!
      .props.find((member) => member.name === "user")!
    const members = new Map(user.members!.map((member) => [member.name, member]))

    expect(members.get("name")).toEqual(jasmine.objectContaining({ kind: "string" }))
    expect(members.get("tags")).toEqual(jasmine.objectContaining({ kind: "array", element: { kind: "string" } }))
    expect(members.get("address")).toEqual(
      jasmine.objectContaining({
        kind: "object",
        optional: true,
        members: [jasmine.objectContaining({ name: "city", kind: "string" })],
      }),
    )
    expect(members.get("born")?.kind).toBe("object")
    expect(members.get("born")?.members).toBeUndefined()
  })

  it("then marks a function nested in a prop's type", () => {
    const settings = discover()
      .get("Profile")!
      .props.find((member) => member.name === "settings")!

    expect(settings.members).toEqual([jasmine.objectContaining({ name: "draw" })])
  })

  it("then locates each function in a prop's type where TypeScript declares it, an array's element by its member", () => {
    const source = fs.readFileSync(path.join(root, "components.ts"), "utf8").split("\n")
    const locate = (text: string): { line: number; character: number } => {
      const line = source.findIndex((candidate) => candidate.includes(text))

      return { line, character: source[line].indexOf(text) }
    }

    expect(discover().get("Profile")!.functionProps).toEqual([
      {
        path: "settings.draw",
        name: "draw",
        file: jasmine.stringContaining("components.ts") as unknown as string,
        ...locate("draw:"),
      },
      {
        path: "handlers[]",
        name: "handlers",
        file: jasmine.stringContaining("components.ts") as unknown as string,
        ...locate("handlers:"),
      },
    ])
  })
})
