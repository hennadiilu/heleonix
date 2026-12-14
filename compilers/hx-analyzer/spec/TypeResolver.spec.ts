import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { TypeResolver, createNodeTypeProgramHosts } from "@heleonix/hx-analyzer"

describe("TypeResolver", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-typeresolver-"))

  beforeAll(() => {
    fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
    fs.writeFileSync(path.join(root, "shared.ts"), `export interface RowData { id: number; label: string }`)
    fs.writeFileSync(path.join(root, "globals.d.ts"), `declare type GlobalVariant = "g1" | "g2"`)
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  describe("given inline, global and import-reference type text", () => {
    let resolved: ReturnType<TypeResolver["resolve"]>["types"]

    beforeAll(() => {
      resolved = new TypeResolver(createNodeTypeProgramHosts([root])).resolve([
        {
          id: "Inline",
          dir: root,
          typeText: `{
            /** Visual emphasis. */
            variant?: "primary" | "default"
            count: number
            flag?: boolean
            onClick?: () => void
            rows?: import("./shared").RowData[]
          }`,
        },
        { id: "Global", dir: root, typeText: `{ v: GlobalVariant }` },
        { id: "Imported", dir: root, typeText: `import("./shared").RowData` },
        { id: "Missing", dir: root, typeText: `NoSuchType` },
      ]).types
    })

    describe("when the inline type is resolved", () => {
      it("then classifies each member with kind, optionality and enum values, and reports each function's path", () => {
        const members = new Map(resolved.get("Inline")!.members.map((member) => [member.name, member]))

        expect(resolved.get("Inline")!.resolved).toBeTrue()
        expect(members.get("variant")).toEqual(
          jasmine.objectContaining({
            kind: "enum",
            optional: true,
            enumValues: ["primary", "default"],
            docs: "Visual emphasis.",
          }),
        )
        expect(members.get("count")).toEqual(jasmine.objectContaining({ kind: "number", optional: false }))
        expect(members.get("flag")).toEqual(jasmine.objectContaining({ kind: "boolean", optional: true }))
        expect(resolved.get("Inline")!.functions).toEqual(["onClick"])
        expect(members.get("rows")).toEqual(jasmine.objectContaining({ kind: "array", optional: true }))
      })
    })

    describe("when a global ambient type is referenced", () => {
      it("then resolves its enum members", () => {
        const member = resolved.get("Global")!.members[0]

        expect(member).toEqual(jasmine.objectContaining({ name: "v", kind: "enum", enumValues: ["g1", "g2"] }))
      })
    })

    describe("when an imported type is referenced directly", () => {
      it("then resolves the imported interface's members", () => {
        const members = resolved
          .get("Imported")!
          .members.map((member) => member.name)
          .sort()

        expect(members).toEqual(["id", "label"])
      })
    })

    describe("when an unknown type name is referenced", () => {
      it("then reports it as unresolved", () => {
        expect(resolved.get("Missing")).toEqual({ resolved: false, members: [] })
      })
    })
  })

  describe("given resolutions repeated over unchanged project files", () => {
    it("then reuses the scanned classes and what each unchanged text resolved to, resolving only a changed one", () => {
      const resolver = new TypeResolver(createNodeTypeProgramHosts([root]))
      const first = resolver.resolve([
        { id: "a", dir: root, typeText: "{ id: number }" },
        { id: "b", dir: root, typeText: "{ label: string }" },
      ])
      const second = resolver.resolve([
        { id: "a", dir: root, typeText: "{ id: number }" },
        { id: "b", dir: root, typeText: "{ label: string; count: number }" },
      ])

      expect(second.classes).toBe(first.classes)
      expect(second.types.get("a")).toBe(first.types.get("a"))
      expect(second.types.get("b")?.members.map((member) => member.name)).toEqual(["label", "count"])
    })

    it("then resolves again what an unchanged text means once a project file it reads changes", () => {
      const file = path.join(root, "shared.ts")
      const original = fs.readFileSync(file, "utf8")
      const resolver = new TypeResolver(createNodeTypeProgramHosts([root]))
      const request = { id: "a", dir: root, typeText: `import("./shared").RowData` }
      const first = resolver.resolve([request])
      const later = new Date(Date.now() + 5000)

      fs.writeFileSync(file, `export interface RowData { id: number; label: string; done: boolean }`)
      fs.utimesSync(file, later, later)

      const second = resolver.resolve([request])

      fs.writeFileSync(file, original)

      expect(first.types.get("a")?.members.map((member) => member.name)).toEqual(["id", "label"])
      expect(second.types.get("a")?.members.map((member) => member.name)).toEqual(["id", "label", "done"])
    })
  })
})
